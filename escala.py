"""Motor de escalas (OR-Tools CP-SAT) e validação das regras trabalhistas.

Estados de cada pessoa em cada dia:
  T = trabalha · F = folga (repouso semanal) · C = convocada em dia que era folga (exceção, validar com o DP)
  X = férias, afastamento ou indisponível · O = em outra unidade (remanejamento) · L = sem expediente
Os horários vêm do turno e nunca são alterados: o motor só escolhe os dias de folga de quem tem
turno cíclico. Turnos de dias fixos são apenas validados.
Tipos de escala em ciclo (turno["regime"]: 12x36, 24x72, 4x2...; ver cadastro.tipo_escala): a pessoa trabalha A dias e folga B, sem
olhar a semana. O motor só escolhe em que ponto do ciclo ela começa, para as pessoas do setor se revezarem.
"""
import datetime as dt
from collections import defaultdict
from itertools import groupby

from ortools.sat.python import cp_model

import cadastro
from cadastro import horario, horarios_do_turno, horas, horas_computadas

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


def descanso_entre(turno, d):
    """Horas livres entre a saída do dia `d` e a entrada do dia seguinte; None se o horário não muda (o turno é conferido uma vez só)."""
    a, b = horario(turno, d), horario(turno, d + dt.timedelta(days=1))
    if not a or not b or a == b:
        return None
    return 24 + (_min(b[0]) - _min(a[0])) / 60 - horas(*a)


_min = lambda h: int(h[:2]) * 60 + int(h[3:])


def cobre(turno, d, parte):
    """Em que dias quem começa a trabalhar em `d` cobre a parte do dia (turnos_dia): 0 = no próprio dia, 1 = no seguinte
    (22h às 6h cobre a madrugada de amanhã), -1 = no anterior. Vale se a pessoa está lá por pelo menos metade do tempo."""
    h = horario(turno, d)
    if not h:
        return []
    e, dur, ini = _min(h[0]), horas(*h) * 60, _min(parte["inicio"])
    tam = (_min(parte["fim"]) - ini) % 1440
    return [k for k in (-1, 0, 1) if min(e + dur, ini + tam + 1440 * k) - max(e, ini + 1440 * k) >= tam / 2]


def presentes_na_parte(ps, d, parte, trabalha):
    """Quantas de `ps` cobrem a parte do dia em `d`. `trabalha(p, dia)` devolve 1/0 (ou uma variável do motor); None = não se
    sabe (véspera sem histórico), e a pessoa conta como presente para não apontar falta que talvez não exista."""
    total = 0
    for p in ps:
        for k in (-1, 0, 1):
            dia = d - dt.timedelta(days=k)
            if k in cobre(p["turno"], dia, parte):
                t = trabalha(p, dia)
                total += 1 if t is None else t
    return total


def horas_no_dia(turno, d):
    h = horario(turno, d)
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


def ciclo(p):
    """(dias de trabalho, dias do ciclo) de quem faz plantão ou rodízio; None nas escalas por semana e de dias fixos."""
    t = cadastro.tipo_escala(p["turno"]["regime"]) if p["turno"].get("regime") else None
    return (t["trabalha"], t["trabalha"] + t["folga"]) if t and t["familia"] != "semana" else None


def eh_plantao(p):
    """12x36, 24x72...: 12h ou 24h de trabalho. Valem o descanso entre plantões e a média de horas, não as folgas da semana."""
    return bool(p["turno"].get("regime")) and cadastro.tipo_escala(p["turno"]["regime"])["familia"] == "plantao"


def continuar_ciclo(p, antes, ja_fazia=False):
    """Primeiro dia de trabalho de uma volta do ciclo, visto na escala do mês anterior ({date: estado}), ou None.
    Só continua se aquela escala combina com o ciclo (ou se sabemos que a pessoa já fazia): quem acabou de mudar de tipo começa livre."""
    a, n = ciclo(p)
    vistos = [(d, e == "T") for d, e in sorted(antes.items()) if e in ("T", "F")][-max(2 * n, 7):]
    if not any(t for _, t in vistos):
        return None
    ultimo = vistos[-1][0]
    acertos = lambda ini: sum(((d - ini).days % n < a) == t for d, t in vistos)
    ini = max((ultimo - dt.timedelta(days=k) for k in range(n)), key=acertos)
    if not ja_fazia and acertos(ini) < 0.8 * len(vistos):
        return None
    # No plantão, quem manda é o último: o descanso conta a partir dele, mesmo se ele foi trocado de dia.
    return max(d for d, t in vistos if t) if a == 1 else ini


def media_do_plantao(t):
    """Horas por semana que o tipo de plantão dá em média, ao longo de muitas voltas. No 12x36 de 11h: 38,5h."""
    e, s = next(iter(t["dias"].values()))
    return horas_computadas(e, s, t["intervalo_min"]) * len(t["dias"]) / ciclo({"turno": t})[1]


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


def gerar(pessoas, dias, info, necessidade, minimo, regras, historico=None, fixos=None, partes=(), segundos=10):
    """Escolhe as folgas. Regras trabalhistas são restrições obrigatórias; cobertura e preferências viram custo.

    pessoas: [{id, nome, setor, sexo, turno: {dias, intervalo_min, ciclico}, fora: {date: 'X'|'O'}}]
             Em ciclo, ancora (opcional) = primeiro dia de trabalho de uma volta do mês anterior, para o ciclo continuar.
             e, opcional, sem_folga: {dias da semana, 0 = segunda} em que a loja não quer folga (preferência forte)
    info: {date: {pedidos, peso (0-1), pico, feriado, fechado, dsem}}
    necessidade / minimo: {setor: {date: n}} / {setor: n ou [seg..dom]}
    historico: {pid: {date: estado}} dos dias antes do horizonte (continuidade com o mês anterior)
    partes: turnos do dia com mínimo próprio, [{id, nome, inicio, fim, minimo: {setor: n ou [seg..dom]}}]
    fixos: {(pid, date): estado} dias que não podem mudar (escala do mês anterior, edições travadas)
    Devolve {status, mensagem, celulas: {pid: {date: estado}}}.
    """
    historico, fixos = historico or {}, fixos or {}
    # 1 se o ciclo da pessoa cai em trabalho no dia: número (ciclo já definido) ou soma das fases que trabalham nele.
    no_ciclo = lambda p, d: sum(x for f, x in enumerate(fases[p["id"]]) if ((d - dias[0]).days + f) % ciclo(p)[1] < ciclo(p)[0])
    m = cp_model.CpModel()
    w, estado_fixo = {}, {}
    fases = {}  # em ciclo: uma variável por ponto do ciclo em que a pessoa pode estar no 1º dia do horizonte
    for p in pessoas:
        t, c = p["turno"], ciclo(p)
        if c:
            livre = not p.get("ancora")
            fases[p["id"]] = [m.NewBoolVar("") if livre else int((dias[0] - p["ancora"]).days % c[1] == f) for f in range(c[1])]
            if livre:
                m.AddExactlyOne(fases[p["id"]])
        for d in dias:
            if info[d].get("fechado"):
                # turno de dias fixos: se já era a folga da pessoa, continua folga
                ja_folga = not t["ciclico"] and not c and str(d.weekday()) not in t["dias"]
                estado_fixo[p["id"], d] = "F" if ja_folga else "L"
            elif d in p.get("fora", {}):
                estado_fixo[p["id"], d] = p["fora"][d]
            elif (p["id"], d) in fixos:
                estado_fixo[p["id"], d] = fixos[p["id"], d]
            elif str(d.weekday()) not in t["dias"]:  # dia em que a unidade não abre ou fora do turno
                estado_fixo[p["id"], d] = "F"
            elif c:
                no_dia = no_ciclo(p, d)
                if isinstance(no_dia, int):
                    estado_fixo[p["id"], d] = "T" if no_dia else "F"
                else:
                    w[p["id"], d] = no_dia
            elif not t["ciclico"]:
                estado_fixo[p["id"], d] = "T"
            else:
                w[p["id"], d] = m.NewBoolVar("")
    trab = lambda pid, d: w[pid, d] if (pid, d) in w else int(estado_fixo[pid, d] in TRABALHO)
    folga = lambda pid, d: (1 - w[pid, d]) if (pid, d) in w else int(estado_fixo[pid, d] == "F")
    semanas = [dias[k:k + 7] for k in range(0, len(dias), 7)]

    custo, peso_pedido = [], PESO_PEDIDO[regras["pedido_folga"]]
    for p in pessoas:
        pid = p["id"]
        hist = historico.get(pid, {})
        if ciclo(p):
            custo += [w[pid, d] * peso_pedido for d in p.get("pedidos", ()) if (pid, d) in w]
            # Edição na grade puxa a pessoa para o ponto do ciclo que combina com ela.
            custo += [(1 - no_ciclo(p, d) if fixos[pid, d] == "T" else no_ciclo(p, d)) * PESO_SEM_FOLGA for d in dias
                      if d.month == dias[len(dias) // 2].month and fixos.get((pid, d)) in ("T", "F") and not p.get("ancora")]
            # Quem vem devendo domingo do mês anterior folga no primeiro, se der.
            ant = [dias[0] - dt.timedelta(days=1 + 7 * k) for k in range(domingo_a_cada(p, regras) - 1)]
            if ant and all(hist.get(d) in TRABALHO for d in ant) and (pid, dias[6]) in w:
                custo.append(w[pid, dias[6]] * PESO_DOMINGO_EMENDA)
            continue
        if not p["turno"]["ciclico"]:
            continue
        folgas_semana = cadastro.folgas_da_semana(p["turno"], regras)
        for s in semanas:
            if not any((pid, d) in w for d in s):
                continue
            fora = sum(estado_fixo.get((pid, d)) in ("X", "O") or fechado_vale_folga(info[d]) for d in s)
            possiveis = sum((pid, d) in w or estado_fixo[pid, d] == "F" for d in s)
            folgas = sum(folga(pid, d) for d in s)
            # "pelo menos": folga a mais só sai quando uma regra obriga (o custo evita o resto),
            # ex.: semana que emenda com dias já fixados do mês anterior e precisa de folga no domingo.
            devidas = min(possiveis, max(0, folgas_semana - fora))
            m.Add(folgas >= devidas)
            extras = m.NewIntVar(0, 7, "")
            m.Add(extras >= folgas - devidas)
            custo.append(extras * PESO_FOLGA_EXTRA)
            # As folgas têm de cair nos dias escolhidos na regra. Dia já travado em trabalho ou loja fechada não
            # conta como possível: assim a regra nunca deixa a escala sem solução (a validação avisa).
            na_regra = [d for d in s if d.weekday() in regras["folgas_dias"]
                        and ((pid, d) in w or estado_fixo[pid, d] == "F")]
            m.Add(sum(folga(pid, d) for d in na_regra) >= min(len(na_regra), max(0, folgas_semana - fora)))
            m.Add(sum(trab(pid, d) * round(horas_no_dia(p["turno"], d) * 60) for d in s)
                  <= round(limite_semana(regras, s) * 60))
        # Troca de horário (rodízio): sem o descanso mínimo entre um e outro, um dos dois dias é folga.
        for d in [dias[0] - dt.timedelta(days=1), *dias[:-1]]:
            descanso, amanha = descanso_entre(p["turno"], d), d + dt.timedelta(days=1)
            if descanso is not None and descanso < regras["interjornada_h"]:
                par = [trab(pid, d) if d in info else int(hist.get(d) in TRABALHO), trab(pid, amanha)]
                if not all(isinstance(x, int) for x in par):
                    m.Add(sum(par) <= 1)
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
    trab_ou_historico = lambda p, d: trab(p["id"], d) if d in info else (int(e in TRABALHO) if (e := historico.get(p["id"], {}).get(d)) else None)
    por_setor = defaultdict(list)
    for p in pessoas:
        por_setor[p["setor"]].append(p)
    for setor, ps in por_setor.items():
        ciclicos = [p for p in ps if p["turno"]["ciclico"]]
        sem_demanda = not any(necessidade.get(setor, {}).values())
        tem_minimo = any(minimo_dia(x, setor, d) for x in (minimo, *(p["minimo"] for p in partes)) for d in dias[:7])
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
            for parte in partes:
                if precisa := minimo_dia(parte["minimo"], setor, d):
                    fp = m.NewIntVar(0, 99, "")
                    m.Add(presentes_na_parte(ps, d, parte, trab_ou_historico) + fp >= precisa)
                    custo.append(PESO_FALTA_MINIMO * fp)
            custo += [PESO_FALTA_MINIMO * fm, PESO_FALTA_NECESSARIO * fn]
            # Custo crescente: faltar 3 num dia pesa mais que faltar 1 em três dias (espalha as folgas de domingo).
            for k in range(1, 16):
                extra = m.NewIntVar(0, 99, "")
                m.Add(extra >= fn - k)
                custo.append(PESO_FALTA_NECESSARIO * extra)
        # Em ciclo: quem faz o mesmo tipo se reveza, com a mesma quantidade de gente em cada dia da volta.
        for c in {ciclo(p) for p in ps if ciclo(p)}:
            gs = [p for p in ps if ciclo(p) == c]
            if len(gs) > 1:
                hi, lo = m.NewIntVar(0, len(gs), ""), m.NewIntVar(0, len(gs), "")
                for d in dias[:c[1]]:
                    juntos = sum(no_ciclo(p, d) for p in gs)
                    m.Add(hi >= juntos)
                    m.Add(lo <= juntos)
                custo.append(PESO_EQUILIBRIO * (hi - lo))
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
            if c[d] == "L" and ciclo(p) and not sol.Value(no_ciclo(p, d)):  # já era a folga do ciclo: continua folga
                c[d] = "F"
    return {"status": "otima" if st == cp_model.OPTIMAL else "boa", "mensagem": "", "celulas": celulas}


def validar(pessoas, dias, mes_dias, celulas, info, necessidade, minimo, regras, historico=None, partes=()):
    """Confere a escala (gerada ou editada) contra as regras. Não muda nada.

    Devolve problemas [{nivel: erro|aviso, pessoa, id, data, regra, mensagem}], resumo por pessoa e cobertura.
    """
    historico = historico or {}
    probs, resumo, mes = [], {}, set(mes_dias)
    br = lambda d: d.strftime("%d/%m")

    def p_(nivel, p, d, regra, msg):
        # o id é que identifica: duas pessoas podem ter o mesmo nome
        probs.append({"nivel": nivel, "pessoa": p and p["nome"], "id": p and p["id"], "data": d.isoformat() if d else None, "regra": regra, "mensagem": msg})

    turnos_usados = {}
    for p in pessoas:
        pid, nome, t, c = p["id"], p["nome"], p["turno"], celulas[p["id"]]
        hist = historico.get(pid, {})
        turnos_usados.setdefault(t["nome"], (t, []))[1].append(nome)
        # Semanas: folgas e horas (o plantão tem regras próprias, abaixo)
        devidas = cadastro.folgas_da_semana(t, regras)
        for k in range(0, 0 if eh_plantao(p) else len(dias), 7):
            s = dias[k:k + 7]
            if not mes & set(s):
                continue
            est = [c[d] for d in s]
            if "X" in est or "O" in est:
                if "O" in est:
                    p_("aviso", p, s[0], "remanejamento", f"Semana de {br(s[0])}: folgas na outra unidade precisam ser conferidas lá.")
                continue
            folgas = est.count("F") + sum(c[d] == "L" and fechado_vale_folga(info[d]) for d in s)
            if folgas < devidas:
                extra = " Convocação sem folga compensatória na mesma semana." if "C" in est else ""
                p_("erro", p, s[0], "repouso semanal",
                   f"Semana de {br(s[0])}: {folgas} folga(s); mínimo {devidas}.{extra}")
            elif t["ciclico"]:  # turno de dias fixos não escolhe o dia da folga
                na_regra = sum(c[d] == "F" and d.weekday() in regras["folgas_dias"] or c[d] == "L" and fechado_vale_folga(info[d]) for d in s)
                if na_regra < devidas:
                    p_("aviso", p, s[0], "dias da folga",
                       f"Semana de {br(s[0])}: {na_regra} folga(s) nos dias da regra ({cadastro.faixa_dias(regras['folgas_dias'])});"
                       f" o combinado são {devidas}.")
            h = sum(horas_no_dia(t, d) for d in s if c[d] in TRABALHO)
            if h > limite_semana(regras, s) + 1e-6:
                p_("erro", p, s[0], "jornada semanal", f"Semana de {br(s[0])}: {h:.1f}h; limite {limite_semana(regras, s)}h.")
        for d in [mes_dias[0] - dt.timedelta(days=1), *mes_dias]:
            amanha = d + dt.timedelta(days=1)
            if amanha not in mes or c[amanha] not in TRABALHO or c.get(d, hist.get(d)) not in TRABALHO:
                continue
            descanso = descanso_entre(t, d)
            if descanso is not None and descanso < regras["interjornada_h"]:
                p_("erro", p, amanha, "interjornada", f"Sai às {horario(t, d)[1]} em {br(d)} e entra às {horario(t, amanha)[0]} em {br(amanha)}:"
                   f" {max(0, descanso):.0f}h de descanso; mínimo {regras['interjornada_h']}h.")
        # Dias seguidos
        seq, ini = 0, None
        linha = sorted(hist.items()) + [(d, c[d]) for d in dias]
        for d, e in linha:
            if e in TRABALHO:
                seq, ini = seq + 1, ini or d
                if seq == regras["max_dias_seguidos"] + 1 and d in mes and not eh_plantao(p):
                    p_("erro", p, d, "dias seguidos", f"{seq} dias seguidos de trabalho desde {br(ini)}; máximo {regras['max_dias_seguidos']}.")
            elif e != "O":
                seq, ini = 0, None
        # Folgas seguidas (turno de dias fixos e ciclos não escolhem a folga)
        if t["ciclico"]:
            for descanso, seguidos in groupby(linha, key=lambda x: x[1] in DESCANSO):
                seguidos = list(seguidos)
                passou = seguidos[regras["max_folgas_seguidas"]:]
                # só dias sem expediente em sequência (ex.: Carnaval fechado) não é problema da escala
                if descanso and any(d in mes for d, _ in passou) and any(e == "F" for _, e in seguidos):
                    p_("aviso", p, next(d for d, _ in passou if d in mes), "folgas seguidas",
                       f"{len(seguidos)} dias seguidos de folga ({br(seguidos[0][0])} a {br(seguidos[-1][0])}); máximo {regras['max_folgas_seguidas']}.")
        if eh_plantao(p):
            plantoes, volta = [d for d, e in linha if e in TRABALHO], ciclo(p)[1]
            for d0, d1 in zip(plantoes, plantoes[1:]):
                # os plantões do mês anterior só contam se ela já fazia esta escala
                if (d1 - d0).days < volta and d1 in mes and (d0 in mes or p.get("ancora")):
                    p_("erro", p, d1, "descanso entre plantões",
                       f"Trabalha em {br(d0)} e {br(d1)}: no {t['regime']} são {t['regime'].split('x')[1]}h de descanso depois de cada plantão.")
            presentes = [d for d in mes_dias if c[d] not in ("X", "O")]
            h = sum(horas_no_dia(t, d) for d in presentes if c[d] in TRABALHO)
            media, limite = h * 7 / len(presentes) if presentes else 0, limite_semana(regras, mes_dias)
            if media > limite + 1e-6 and media_do_plantao(t) <= limite + 1e-6:  # se o tipo já passa do limite, o turno é que avisa
                p_("aviso", p, None, "média de horas", f"Média de {media:.1f}h por semana no mês; limite {limite}h. O que passar é compensado ou pago como hora extra, conforme a convenção.")
        for d in sorted(p.get("pedidos", ())):
            if d in mes and c[d] in TRABALHO:
                p_("aviso", p, d, "pedido de folga", f"Pediu folga em {br(d)} e ficou trabalhando.")
        # Domingos
        a_cada = domingo_a_cada(p, regras)
        doms = [(d, e) for d, e in linha if d.weekday() == 6]
        for k in range(len(doms) - a_cada + 1):
            jan = doms[k:k + a_cada]
            if jan[-1][0] in mes and all(e in TRABALHO for _, e in jan):
                p_("erro", p, jan[-1][0], "domingo",
                   f"Sem domingo de folga em {a_cada} semanas seguidas (até {br(jan[-1][0])})"
                   + (" — CLT art. 386." if a_cada == regras["domingo_mulher_a_cada"] else "."))
        for d in mes_dias:
            if info[d].get("fechado") and c[d] in TRABALHO:
                p_("aviso", p, d, "sem expediente", f"Escalada em {br(d)}, dia sem expediente na unidade.")
            if c[d] == "C":
                p_("aviso", p, d, "convocação", f"Convocada em {br(d)}, dia de folga: pagar em dobro ou dar folga na mesma semana. Validar com o DP.")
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
        for e, s in sorted({tuple(x) for x in horarios_do_turno(t)}):
            h = horas_computadas(e, s, t["intervalo_min"])
            if not eh_plantao({"turno": t}) and h > regras["horas_dia_max"] + 1e-6:
                p_("erro", None, None, "jornada diária", f"{rot}: {e}–{s} dá {h:.1f}h por dia; limite {regras['horas_dia_max']}h.")
            volta = ciclo({"turno": t})
            if 24 * (volta[1] if volta and volta[0] == 1 else 1) - horas(e, s) < regras["interjornada_h"]:
                p_("erro", None, None, "interjornada", f"{rot}: {e}–{s} deixa menos de {regras['interjornada_h']}h entre jornadas.")
        if eh_plantao({"turno": t}):
            media, limite = media_do_plantao(t), limite_semana(regras, mes_dias)
            if media > limite + 1e-6:
                p_("erro", None, None, "média de horas", f"{rot}: dá {media:.1f}h por semana em média; limite {limite}h.")
            if cadastro.tipo_escala(t["regime"])["horas"] == 24:
                p_("aviso", None, None, "plantão de 24h", f"{rot}: plantão de 24h precisa de convenção ou acordo coletivo.")
        if any(horas(e, s, t["intervalo_min"]) > 6 for e, s in horarios_do_turno(t)) and t["intervalo_min"] < regras["intervalo_min_acima_6h"]:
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
            for parte in [] if info[d].get("fechado") else partes:
                n = presentes_na_parte(ps, d, parte, lambda p, dia: int(e in TRABALHO) if (e := celulas[p["id"]].get(dia) or historico.get(p["id"], {}).get(dia)) else None)
                precisa = minimo_dia(parte["minimo"], setor, d)
                cobertura[setor][d.isoformat()].setdefault("turnos", {})[parte["id"]] = {"escalados": n, "minimo": precisa}
                if n < precisa:
                    p_("erro", None, d, "mínimo do turno", f"{setor} em {br(d)}, {parte['nome']}: {n} de {precisa} (faltam {precisa - n}).")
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
            feri += bool(info[d].get("feriado")) and p["turno"].get("regime") != "12x36"
            h = horario(p["turno"], d)
            noturnas += cadastro.horas_noturnas(*h) if h else 0
    return {"convocacoes": conv, "feriados_trabalhados": feri, "horas_noturnas": round(noturnas)}


def deficit(validacao):
    """Pessoas a mais que fariam falta, por setor: o pior dia abaixo do mínimo e da necessidade."""
    out = {}
    falta = lambda v: max(x["minimo"] - x["escalados"] for x in [v, *v.get("turnos", {}).values()])  # no dia ou em algum turno dele
    for setor, dias in validacao["cobertura"].items():
        fm = max([falta(v) for v in dias.values()] + [0])
        fn = max([v["necessario"] - v["escalados"] for v in dias.values()] + [0])
        if fm or fn:
            out[setor] = {"abaixo_do_minimo": fm, "abaixo_da_demanda": fn,
                          "dias_abaixo_do_minimo": sum(falta(v) > 0 for v in dias.values())}
    return out
