"""Motor de escalas (OR-Tools CP-SAT) e validação das regras trabalhistas.

Estados de cada pessoa em cada dia:
  T = trabalha · F = folga (repouso semanal) · C = convocada em dia que era folga (exceção, validar com o DP)
  X = férias, afastamento ou indisponível · O = em outra unidade (remanejamento) · L = sem expediente
Os horários vêm do turno e nunca são alterados: o motor só escolhe os dias de folga de quem tem
turno cíclico. Turnos de dias fixos são apenas validados.
No 12x36 (turno["regime"] == "12x36") a pessoa trabalha dia sim, dia não: o motor só escolhe em qual dos dois grupos ela fica.
"""
import datetime as dt
from collections import defaultdict
from itertools import groupby

from ortools.sat.python import cp_model

import cadastro
from cadastro import horas, horas_computadas

TRABALHO = {"T", "C"}
DESCANSO = {"F", "L"}
PESO_FALTA_MINIMO = 10000   # por pessoa-dia abaixo do mínimo do setor
PESO_FALTA_NECESSARIO = 300 # por pessoa-dia abaixo da necessidade calculada pela demanda
# Folga além das obrigatórias da semana: acima de pedido normal (220), que troca o dia em vez de somar outro, e abaixo da
# dívida de domingo (250), que pode precisar de uma folga a mais.
PESO_FOLGA_EXTRA = 240
# Setor sem necessidade pelo movimento: folgas no mesmo dia, crescente por pessoa. Com mínimo definido, fica abaixo das
# preferências (pico, fim de semana, feriado); sem mínimo, passa delas, senão o setor inteiro folga no mesmo domingo.
PESO_ESPALHAR = {True: 5, False: 30}
PESO_EQUILIBRIO = 30        # diferença de folgas em fim de semana entre pessoas do mesmo setor
# Trabalhar num dia em que a pessoa pediu folga, pela preferência `pedido_folga`:
#   0 = 100, só se sobrar gente; 1 = 220, acima da folga em dia forte (até 205) e abaixo da falta pela demanda (300);
#   2 = 3.000, acima da demanda e abaixo dos dias sem folga e do mínimo do setor
PESO_PEDIDO = (100, 220, 3000)
PESO_SEM_FOLGA = 5000       # folga em "dia sem folga" do modelo da loja: acima da falta pela demanda (300 × k na k-ésima
                            # pessoa), abaixo do mínimo do setor (10.000): só sai quando a lei ou o mínimo obriga

PESO_FOLGAS_SEGUIDAS = 50000 # passar do máximo de folgas seguidas: acima até do mínimo do setor. Não é restrição dura para a
                            # escala não ficar sem solução quando a lei ou dias já travados obrigam (a validação avisa)


def horizonte(ano, mes):
    """Semanas inteiras (seg a dom) que cobrem o mês."""
    primeiro = dt.date(ano, mes, 1)
    ultimo = (primeiro.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1)
    ini, fim = primeiro - dt.timedelta(days=primeiro.weekday()), ultimo + dt.timedelta(days=6 - ultimo.weekday())
    return [ini + dt.timedelta(days=k) for k in range((fim - ini).days + 1)]


def horas_no_dia(turno, d):
    h = turno["dias"].get(str(d.weekday()))
    return horas_computadas(h[0], h[1], turno["intervalo_min"]) if h else 0.0


# Abaixo da demanda (300 por pessoa faltando): um domingo de movimento não fica vazio para quitar a dívida
# de domingos do mês anterior; ela é quitada nos domingos em que sobra gente, e a validação aponta o resto.
PESO_DOMINGO_EMENDA = 250


def minimo_dia(minimo, setor, d):
    """minimo[setor] é um número (todos os dias) ou uma lista seg..dom."""
    v = minimo.get(setor, 0)
    return (v[d.weekday()] or 0) if isinstance(v, list) else v


def domingo_a_cada(p, regras):
    # Sexo vazio recebe a regra das mulheres (CLT art. 386), a mais rígida.
    return regras["domingo_a_cada"] if p.get("sexo") == "M" else regras["domingo_mulher_a_cada"]


def eh_12x36(p):
    return p["turno"].get("regime") == "12x36"


def fechado_vale_folga(i):
    """Dia sem expediente conta como folga da semana, menos no feriado: feriado e repouso semanal são direitos separados."""
    return bool(i.get("fechado")) and not i.get("feriado")


def custo_folga(i, regras):
    """Quanto custa dar folga no dia: mais pedidos, pico, feriado e fim de semana custam mais (preferências `evitar_*`: 0 a 2)."""
    return (int(i["peso"] * 100) + 40 * regras["evitar_pico"] * bool(i.get("pico")) + 40 * regras["evitar_feriado"] * bool(i.get("feriado"))
            + 25 * regras["evitar_fds"] * (i["dsem"] >= 5))


def limite_semana(regras, semana):
    """42h na transição; 40h na semana que chega a 16/12/2027 em diante (ou sempre, com a opção de 40h)."""
    final = regras.get("jornada_final") or semana[-1] >= cadastro.JORNADA_FINAL_DESDE
    return regras["horas_semana_max_final"] if final else regras["horas_semana_max"]


def gerar(pessoas, dias, info, necessidade, minimo, regras, historico=None, fixos=None, segundos=10):
    """Escolhe as folgas. Regras trabalhistas são restrições obrigatórias; cobertura e preferências viram custo.

    pessoas: [{id, nome, setor, sexo, turno: {dias, intervalo_min, ciclico}, fora: {date: 'X'|'O'}}]
             No 12x36, ancora_12x36 (opcional) = um dia trabalhado no mês anterior, para o dia sim, dia não continuar.
             e, opcional, sem_folga: {dias da semana, 0 = segunda} em que a loja não quer folga (preferência forte)
    info: {date: {pedidos, peso (0-1), pico, feriado, fechado, dsem}}
    necessidade / minimo: {setor: {date: n}} / {setor: n ou [seg..dom]}
    historico: {pid: {date: estado}} dos dias antes do horizonte (continuidade com o mês anterior)
    fixos: {(pid, date): estado} dias que não podem mudar (escala do mês anterior, edições travadas)
    Devolve {status, mensagem, celulas: {pid: {date: estado}}}.
    """
    historico, fixos = historico or {}, fixos or {}
    m = cp_model.CpModel()
    w, estado_fixo = {}, {}
    grupo = {}  # 12x36: 1 = trabalha nos dias pares do horizonte, 0 = nos ímpares
    for p in pessoas:
        t, ancora = p["turno"], p.get("ancora_12x36")
        if eh_12x36(p):
            grupo[p["id"]] = int((ancora - dias[0]).days % 2 == 0) if ancora else m.NewBoolVar("")
        for d in dias:
            if info[d].get("fechado"):
                # turno de dias fixos: se já era a folga da pessoa, continua folga
                ja_folga = not t["ciclico"] and not eh_12x36(p) and str(d.weekday()) not in t["dias"]
                estado_fixo[p["id"], d] = "F" if ja_folga else "L"
            elif d in p.get("fora", {}):
                estado_fixo[p["id"], d] = p["fora"][d]
            elif (p["id"], d) in fixos:
                estado_fixo[p["id"], d] = fixos[p["id"], d]
            elif eh_12x36(p):
                par, g = (d - dias[0]).days % 2 == 0, grupo[p["id"]]
                if ancora:
                    estado_fixo[p["id"], d] = "T" if bool(g) == par else "F"
                else:
                    w[p["id"], d] = g if par else 1 - g
            elif not t["ciclico"]:
                estado_fixo[p["id"], d] = "T" if str(d.weekday()) in t["dias"] else "F"
            else:
                w[p["id"], d] = m.NewBoolVar("")
    trab = lambda pid, d: w[pid, d] if (pid, d) in w else int(estado_fixo[pid, d] in TRABALHO)
    folga = lambda pid, d: (1 - w[pid, d]) if (pid, d) in w else int(estado_fixo[pid, d] == "F")
    semanas = [dias[k:k + 7] for k in range(0, len(dias), 7)]

    custo, peso_pedido = [], PESO_PEDIDO[regras["pedido_folga"]]
    for p in pessoas:
        pid = p["id"]
        hist = historico.get(pid, {})
        if eh_12x36(p):
            custo += [w[pid, d] * peso_pedido for d in p.get("pedidos", ()) if (pid, d) in w]
            # Edição na grade puxa a pessoa para o grupo que combina com ela.
            custo += [(1 - v if fixos[pid, d] == "T" else v) * PESO_SEM_FOLGA for d in dias
                      if d.month == dias[len(dias) // 2].month and fixos.get((pid, d)) in ("T", "F") and not p.get("ancora_12x36")
                      for v in [grupo[pid] if (d - dias[0]).days % 2 == 0 else 1 - grupo[pid]]]
            # Quem vem devendo domingo do mês anterior folga no primeiro, se der.
            ant = [dias[0] - dt.timedelta(days=1 + 7 * k) for k in range(domingo_a_cada(p, regras) - 1)]
            if ant and all(hist.get(d) in TRABALHO for d in ant) and (pid, dias[6]) in w:
                custo.append(w[pid, dias[6]] * PESO_DOMINGO_EMENDA)
            continue
        if not p["turno"]["ciclico"]:
            continue
        for s in semanas:
            if not any((pid, d) in w for d in s):
                continue
            fora = sum(estado_fixo.get((pid, d)) in ("X", "O") or fechado_vale_folga(info[d]) for d in s)
            possiveis = sum((pid, d) in w or estado_fixo[pid, d] == "F" for d in s)
            folgas = sum(folga(pid, d) for d in s)
            # "pelo menos": folga a mais só sai quando uma regra obriga (o custo evita o resto),
            # ex.: semana que emenda com dias já fixados do mês anterior e precisa de folga no domingo.
            devidas = min(possiveis, max(0, regras["folgas_semana"] - fora))
            m.Add(folgas >= devidas)
            extras = m.NewIntVar(0, 7, "")
            m.Add(extras >= folgas - devidas)
            custo.append(extras * PESO_FOLGA_EXTRA)
            # As folgas têm de cair nos dias escolhidos na regra. Dia já travado em trabalho ou loja fechada não
            # conta como possível: assim a regra nunca deixa a escala sem solução (a validação avisa).
            na_regra = [d for d in s if d.weekday() in regras["folgas_dias"]
                        and ((pid, d) in w or estado_fixo[pid, d] == "F")]
            m.Add(sum(folga(pid, d) for d in na_regra) >= min(len(na_regra), max(0, regras["folgas_semana"] - fora)))
            m.Add(sum(trab(pid, d) * round(horas_no_dia(p["turno"], d) * 60) for d in s)
                  <= round(limite_semana(regras, s) * 60))
        # Dias seguidos, emendando com o fim do mês anterior.
        antes = [dias[0] - dt.timedelta(days=k) for k in range(regras["max_dias_seguidos"], 0, -1)]
        linha = [int(hist.get(d) in TRABALHO) for d in antes] + [trab(pid, d) for d in dias]
        n = regras["max_dias_seguidos"] + 1
        for k in range(len(linha) - n + 1):
            janela = linha[k:k + n]
            if not all(isinstance(x, int) for x in janela):
                m.Add(sum(janela) <= regras["max_dias_seguidos"])
        # Folgas seguidas, também emendando com o mês anterior. Dia sem expediente conta: a pessoa está em casa.
        n = regras["max_folgas_seguidas"]
        antes = [dias[0] - dt.timedelta(days=k) for k in range(n, 0, -1)]
        linha = [int(hist.get(d) in DESCANSO) for d in antes]
        linha += [folga(pid, d) if (pid, d) in w else int(estado_fixo[pid, d] in DESCANSO) for d in dias]
        for k in range(len(linha) - n):
            janela = linha[k:k + n + 1]
            if not all(isinstance(x, int) for x in janela):
                passou = m.NewBoolVar("")
                m.Add(sum(janela) <= n + passou)
                custo.append(passou * PESO_FOLGAS_SEGUIDAS)
        # Domingo de folga a cada N semanas, contando os domingos do mês anterior.
        a_cada = domingo_a_cada(p, regras)
        # o horizonte começa numa segunda: o domingo anterior é a véspera
        doms_ant = [dias[0] - dt.timedelta(days=1 + 7 * k) for k in range(a_cada - 2, -1, -1)]
        # Domingo sem histórico ou em outra unidade não é cobrado aqui (a validação avisa).
        doms = [int(hist.get(d, "F") not in TRABALHO) for d in doms_ant]
        doms += [1 if estado_fixo.get((pid, d)) == "O" else 1 - trab(pid, d) for d in dias if d.weekday() == 6]
        n_ant = len(doms_ant)
        for k in range(len(doms) - a_cada + 1):
            janela = doms[k:k + a_cada]
            if all(isinstance(x, int) for x in janela):
                continue
            if k < n_ant:
                # Janela que emenda com o mês anterior: a "dívida" de domingos de lá (ex.: dezembro de 2026, sem
                # nenhum domingo de folga) não pode tirar o setor inteiro no 1º domingo. Custo alto, abaixo só
                # do mínimo do setor; a validação aponta quem ficou devendo.
                devendo = m.NewBoolVar("")
                m.Add(sum(janela) + devendo >= 1)
                custo.append(devendo * PESO_DOMINGO_EMENDA)
            else:
                m.Add(sum(janela) >= 1)
        custo += [folga(pid, d) * custo_folga(info[d], regras) for d in dias if (pid, d) in w]
        custo += [folga(pid, d) * PESO_SEM_FOLGA for d in dias if (pid, d) in w and d.weekday() in p.get("sem_folga", ())]
        custo += [w[pid, d] * peso_pedido for d in p.get("pedidos", ()) if (pid, d) in w]

    # Cobertura por setor: mínimo (quase obrigatório) e necessidade pela demanda (desejável).
    faltas = {}
    por_setor = defaultdict(list)
    for p in pessoas:
        por_setor[p["setor"]].append(p)
    for setor, ps in por_setor.items():
        ciclicos = [p for p in ps if p["turno"]["ciclico"] and not eh_12x36(p)]
        sem_demanda = not any(necessidade.get(setor, {}).values())
        tem_minimo = any(minimo_dia(minimo, setor, d) for d in dias[:7])
        for d in dias:
            if info[d].get("fechado"):
                continue
            if sem_demanda:
                # Sem movimento que diga quais dias são fortes, ninguém deve folgar junto à toa.
                passo = max(1, -(-len(ciclicos) // 8))  # até 8 degraus por dia: equipe grande não trava o motor
                for k in range(1, len(ciclicos), passo):
                    juntos = m.NewIntVar(0, 99, "")
                    m.Add(juntos >= sum(folga(p["id"], d) for p in ciclicos) - k)
                    custo.append(juntos * PESO_ESPALHAR[tem_minimo] * passo)
            escalados = sum(trab(p["id"], d) for p in ps)
            fm = m.NewIntVar(0, 99, "")
            fn = m.NewIntVar(0, 99, "")
            m.Add(escalados + fm >= minimo_dia(minimo, setor, d))
            m.Add(escalados + fn >= necessidade.get(setor, {}).get(d, 0))
            faltas[setor, d] = fm
            custo += [PESO_FALTA_MINIMO * fm, PESO_FALTA_NECESSARIO * fn]
            # Custo crescente: faltar 3 num dia pesa mais que faltar 1 em três dias (espalha as folgas de domingo).
            for k in range(1, 16):
                extra = m.NewIntVar(0, 99, "")
                m.Add(extra >= fn - k)
                custo.append(PESO_FALTA_NECESSARIO * extra)
        # 12x36: os dois grupos do setor com tamanho parecido.
        gs = [grupo[p["id"]] for p in ps if eh_12x36(p)]
        if len(gs) > 1:
            dif = m.NewIntVar(0, len(gs), "")
            m.Add(dif >= 2 * sum(gs) - len(gs))
            m.Add(dif >= len(gs) - 2 * sum(gs))
            custo.append(PESO_EQUILIBRIO * dif)
        # Equilíbrio: folgas em sábado/domingo distribuídas por igual dentro do setor.
        fds = [sum(folga(p["id"], d) for d in dias if d.weekday() >= 5) for p in ps if p["turno"]["ciclico"]]
        if len(fds) > 1 and regras["equilibrar_fds"]:
            hi, lo = m.NewIntVar(0, len(dias), ""), m.NewIntVar(0, len(dias), "")
            for x in fds:
                m.Add(hi >= x)
                m.Add(lo <= x)
            custo.append(PESO_EQUILIBRIO * (hi - lo))
    m.Minimize(sum(custo))

    sol = cp_model.CpSolver()
    sol.parameters.max_time_in_seconds = segundos
    sol.parameters.num_workers = 8
    st = sol.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {"status": "inviavel", "celulas": {},
                "mensagem": "Não existe escala que cumpra as regras com os dias travados (escala do mês anterior, "
                            "férias ou edições). Destrave dias ou revise a escala do mês anterior."}
    celulas = {}
    for p in pessoas:
        c = celulas[p["id"]] = {}
        for d in dias:
            c[d] = estado_fixo[p["id"], d] if (p["id"], d) in estado_fixo else ("T" if sol.Value(w[p["id"], d]) else "F")
    return {"status": "otima" if st == cp_model.OPTIMAL else "boa", "mensagem": "", "celulas": celulas}


def validar(pessoas, dias, mes_dias, celulas, info, necessidade, minimo, regras, historico=None):
    """Confere a escala (gerada ou editada) contra as regras. Não muda nada.

    Devolve problemas [{nivel: erro|aviso, pessoa, data, regra, mensagem}], resumo por pessoa e cobertura.
    """
    historico = historico or {}
    probs, resumo, mes = [], {}, set(mes_dias)
    br = lambda d: d.strftime("%d/%m")

    def p_(nivel, pessoa, d, regra, msg):
        probs.append({"nivel": nivel, "pessoa": pessoa, "data": d.isoformat() if d else None, "regra": regra, "mensagem": msg})

    turnos_usados = {}
    for p in pessoas:
        pid, nome, t, c = p["id"], p["nome"], p["turno"], celulas[p["id"]]
        hist = historico.get(pid, {})
        turnos_usados.setdefault(t["nome"], (t, []))[1].append(nome)
        # Semanas: folgas e horas (o 12x36 tem regras próprias, abaixo)
        for k in range(0, 0 if eh_12x36(p) else len(dias), 7):
            s = dias[k:k + 7]
            if not mes & set(s):
                continue
            est = [c[d] for d in s]
            if "X" in est or "O" in est:
                if "O" in est:
                    p_("aviso", nome, s[0], "remanejamento", f"Semana de {br(s[0])}: folgas na outra unidade precisam ser conferidas lá.")
                continue
            folgas = est.count("F") + sum(c[d] == "L" and fechado_vale_folga(info[d]) for d in s)
            if folgas < regras["folgas_semana"]:
                extra = " Convocação sem folga compensatória na mesma semana." if "C" in est else ""
                p_("erro", nome, s[0], "repouso semanal",
                   f"Semana de {br(s[0])}: {folgas} folga(s); mínimo {regras['folgas_semana']}.{extra}")
            elif t["ciclico"]:  # turno de dias fixos não escolhe o dia da folga
                na_regra = sum(c[d] == "F" and d.weekday() in regras["folgas_dias"] or c[d] == "L" and fechado_vale_folga(info[d]) for d in s)
                if na_regra < regras["folgas_semana"]:
                    p_("aviso", nome, s[0], "dias da folga",
                       f"Semana de {br(s[0])}: {na_regra} folga(s) nos dias da regra ({cadastro.faixa_dias(regras['folgas_dias'])});"
                       f" o combinado são {regras['folgas_semana']}.")
            h = sum(horas_no_dia(t, d) for d in s if c[d] in TRABALHO)
            if h > limite_semana(regras, s) + 1e-6:
                p_("erro", nome, s[0], "jornada semanal", f"Semana de {br(s[0])}: {h:.1f}h; limite {limite_semana(regras, s)}h.")
        # Dias seguidos
        seq, ini = 0, None
        linha = sorted(hist.items()) + [(d, c[d]) for d in dias]
        for d, e in linha:
            if e in TRABALHO:
                seq, ini = seq + 1, ini or d
                if seq == regras["max_dias_seguidos"] + 1 and d in mes and not eh_12x36(p):
                    p_("erro", nome, d, "dias seguidos", f"{seq} dias seguidos de trabalho desde {br(ini)}; máximo {regras['max_dias_seguidos']}.")
            elif e != "O":
                seq, ini = 0, None
        # Folgas seguidas (turno de dias fixos e 12x36 não escolhem a folga)
        if t["ciclico"] and not eh_12x36(p):
            for descanso, seguidos in groupby(linha, key=lambda x: x[1] in DESCANSO):
                seguidos = list(seguidos)
                passou = seguidos[regras["max_folgas_seguidas"]:]
                # só dias sem expediente em sequência (ex.: Carnaval fechado) não é problema da escala
                if descanso and any(d in mes for d, _ in passou) and any(e == "F" for _, e in seguidos):
                    p_("aviso", nome, next(d for d, _ in passou if d in mes), "folgas seguidas",
                       f"{len(seguidos)} dias seguidos de folga ({br(seguidos[0][0])} a {br(seguidos[-1][0])}); máximo {regras['max_folgas_seguidas']}.")
        if eh_12x36(p):
            for (d0, e0), (d1, e1) in zip(linha, linha[1:]):
                # o último dia do mês anterior só conta se ele também foi 12x36
                if e0 in TRABALHO and e1 in TRABALHO and d1 in mes and (d0 in mes or p.get("ancora_12x36")):
                    p_("erro", nome, d1, "descanso 36h", f"Trabalha em {br(d0)} e {br(d1)}: no 12x36 são 36h de descanso depois de cada plantão.")
            presentes = [d for d in mes_dias if c[d] not in ("X", "O")]
            h = sum(horas_no_dia(t, d) for d in presentes if c[d] in TRABALHO)
            media, limite = h * 7 / len(presentes) if presentes else 0, limite_semana(regras, mes_dias)
            if media > limite + 1e-6:
                p_("aviso", nome, None, "média 12x36", f"Média de {media:.1f}h por semana no mês; limite {limite}h. O que passar é compensado ou pago como hora extra, conforme a convenção.")
        for d in sorted(p.get("pedidos", ())):
            if d in mes and c[d] in TRABALHO:
                p_("aviso", nome, d, "pedido de folga", f"Pediu folga em {br(d)} e ficou trabalhando.")
        # Domingos
        a_cada = domingo_a_cada(p, regras)
        doms = [(d, e) for d, e in linha if d.weekday() == 6]
        for k in range(len(doms) - a_cada + 1):
            jan = doms[k:k + a_cada]
            if jan[-1][0] in mes and all(e in TRABALHO for _, e in jan):
                p_("erro", nome, jan[-1][0], "domingo",
                   f"Sem domingo de folga em {a_cada} semanas seguidas (até {br(jan[-1][0])})"
                   + (" — CLT art. 386." if a_cada == regras["domingo_mulher_a_cada"] else "."))
        for d in mes_dias:
            if info[d].get("fechado") and c[d] in TRABALHO:
                p_("aviso", nome, d, "sem expediente", f"Escalada em {br(d)}, dia sem expediente na unidade.")
            if c[d] == "C":
                p_("aviso", nome, d, "convocação", f"Convocada em {br(d)}, dia de folga: pagar em dobro ou dar folga na mesma semana. Validar com o DP.")
        resumo[pid] = {
            "folgas": sum(c[d] == "F" for d in mes_dias),
            "domingos_folga": sum(c[d] in ("F", "X", "L") for d in mes_dias if d.weekday() == 6),
            "domingos": sum(d.weekday() == 6 for d in mes_dias),
            "feriados_trabalhados": sum(c[d] in TRABALHO and info[d].get("feriado", False) for d in mes_dias),
            "convocacoes": sum(c[d] == "C" for d in mes_dias),
            "horas_mes": round(sum(horas_no_dia(t, d) for d in mes_dias if c[d] in TRABALHO), 1),
        }

    # Dias sem folga (modelo da loja): um aviso por dia, com quem folgou.
    for d in mes_dias:
        quem = [p["nome"] for p in pessoas
                if p["turno"]["ciclico"] and d.weekday() in p.get("sem_folga", ()) and celulas[p["id"]][d] == "F"]
        if quem:
            p_("aviso", None, d, "dia sem folga", f"Dia sem folga nesta unidade, com {len(quem)} de folga: {', '.join(quem)}.")

    # Turno: o horário vem do cadastro e aqui só se confere, uma vez por turno.
    for nome_t, (t, quem) in turnos_usados.items():
        rot = f"Turno {nome_t} ({len(quem)} pessoa(s))"
        for e, s in sorted({tuple(x) for x in t["dias"].values()}):
            h = horas_computadas(e, s, t["intervalo_min"])
            if t.get("regime") != "12x36" and h > regras["horas_dia_max"] + 1e-6:
                p_("erro", None, None, "jornada diária", f"{rot}: {e}–{s} dá {h:.1f}h por dia; limite {regras['horas_dia_max']}h.")
            if 24 - horas(e, s) < regras["interjornada_h"]:
                p_("erro", None, None, "interjornada", f"{rot}: {e}–{s} deixa menos de {regras['interjornada_h']}h entre jornadas.")
        if any(horas(e, s, t["intervalo_min"]) > 6 for e, s in t["dias"].values()) and t["intervalo_min"] < regras["intervalo_min_acima_6h"]:
            p_("aviso", None, None, "intervalo", f"{rot}: intervalo de {t['intervalo_min']} min só vale com norma coletiva (CCT/ACT).")

    cobertura = defaultdict(dict)
    for setor in {p["setor"] for p in pessoas}:
        ps = [p for p in pessoas if p["setor"] == setor]
        abaixo = []
        for d in mes_dias:
            esc = sum(celulas[p["id"]][d] in TRABALHO for p in ps)
            mi = 0 if info[d].get("fechado") else minimo_dia(minimo, setor, d)
            ne = 0 if info[d].get("fechado") else max(mi, necessidade.get(setor, {}).get(d, 0))
            cobertura[setor][d.isoformat()] = {"escalados": esc, "minimo": mi, "necessario": ne}
            if esc < mi:
                p_("erro", None, d, "cobertura mínima", f"{setor} em {br(d)}: {esc} de {mi} (faltam {mi - esc}).")
            elif esc < ne:
                abaixo.append((ne - esc, d))
        if abaixo:  # um aviso por setor, para não poluir a lista
            pior, dpior = max(abaixo)
            p_("aviso", None, dpior, "demanda", f"{setor}: abaixo do necessário pela demanda em {len(abaixo)} dia(s); "
               f"pior em {br(dpior)}, faltando {pior}.")
    return {"problemas": probs, "resumo": resumo, "cobertura": dict(cobertura)}


def custos(pessoas, mes_dias, celulas, info):
    """O que encarece a escala no mês: convocações e feriados trabalhados (pagos em dobro, salvo folga
    compensatória) e horas noturnas (adicional). Em quantidades: o valor em R$ depende da folha."""
    conv = feri = 0
    noturnas = 0.0
    for p in pessoas:
        c = celulas[p["id"]]
        for d in mes_dias:
            if c[d] not in TRABALHO:
                continue
            conv += c[d] == "C"
            # No 12x36 o salário do mês já cobre o feriado trabalhado (CLT art. 59-A, parágrafo único).
            feri += bool(info[d].get("feriado")) and not eh_12x36(p)
            h = p["turno"]["dias"].get(str(d.weekday()))
            noturnas += cadastro.horas_noturnas(*h) if h else 0
    return {"convocacoes": conv, "feriados_trabalhados": feri, "horas_noturnas": round(noturnas)}


def deficit(validacao):
    """Pessoas a mais que fariam falta, por setor: o pior dia abaixo do mínimo e da necessidade."""
    out = {}
    for setor, dias in validacao["cobertura"].items():
        fm = max([v["minimo"] - v["escalados"] for v in dias.values()] + [0])
        fn = max([v["necessario"] - v["escalados"] for v in dias.values()] + [0])
        if fm or fn:
            out[setor] = {"abaixo_do_minimo": fm, "abaixo_da_demanda": fn,
                          "dias_abaixo_do_minimo": sum(v["escalados"] < v["minimo"] for v in dias.values())}
    return out
