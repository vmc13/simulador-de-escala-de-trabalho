"""API do simulador (FastAPI). Rodar: .venv/Scripts/uvicorn api:app --port 8000

Monta a escala de uma unidade num mês juntando cadastro, previsão de movimento e o motor.
Cenários (contratações, remanejamentos, mínimos, edições) só existem na simulação: o cadastro não muda.
"""
import datetime as dt
import math
from collections import Counter
from functools import lru_cache
from statistics import median

from fastapi import FastAPI, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

import acesso
import cadastro
import escala
import previsao
import rotina

app = FastAPI(title="Quadraturno")
app.middleware("http")(acesso.checar)   # toda rota /api exige login; papéis em acesso.py
app.include_router(acesso.router)
rotina.iniciar()   # só liga com ROTINA_DIARIA=1 (no servidor)
FERIADO_LEGAL = ("feriado_nacional", "feriado_estadual", "feriado_municipal")


# ------------------------------------------------------------------ dados (cache invalida quando o banco muda)
def _versao():
    import os
    return os.path.getmtime(cadastro.DB)


@lru_cache(maxsize=4)
def _base(versao):
    cal = previsao.calendario()
    return previsao.diario(cadastro.movimento(), cal), cal


@lru_cache(maxsize=8)
def _prev(versao, ano):
    dia, cal = _base(versao)
    return previsao.prever(dia, cal, ano)


def base():
    return _base(_versao())


def prev(ano):
    return _prev(_versao(), ano)


def achar_unidade(nome):
    u = next((x for x in cadastro.unidades() if x["nome"] == nome), None)
    if not u:
        raise HTTPException(404, f"Unidade {nome} não encontrada")
    return u


def loja_da_demanda(u):
    """(unidade que dá o movimento, fator, aviso). Sem movimento próprio, usa a unidade de referência."""
    if u["tipo"] != "loja":
        return None, 1.0, None
    if u["tem_movimento"]:
        return u["nome"], 1.0, None
    ref = next((x for x in cadastro.unidades() if x["nome"] == u["referencia"]), None)
    if ref and ref["tem_movimento"]:
        return ref["nome"], u["fator_referencia"] or 1.0, (
            f"{u['nome']} ainda não tem movimento próprio: estimado pela unidade {ref['nome']}"
            f" × {u['fator_referencia'] or 1.0:g}.")
    return None, 1.0, None  # sem movimento importado: escala só pelos mínimos


def fechamentos(u, dias):
    """Dias em que a unidade não tem expediente: o marcado no simulador ou, sem marcação, o calendário."""
    _, cal = base()
    fecha = set(cal.loc[cal.loja_fecha == 1, "data"].dt.date)
    marcado = cadastro.config("expediente", {})
    return {d for d in dias if (u["nome"] in marcado[d.isoformat()] if d.isoformat() in marcado else d in fecha and u["tipo"] == "loja")}


def demanda(u, dias):
    """Previsão diária da unidade nos dias pedidos (pode atravessar o ano)."""
    loja, fator, aviso = loja_da_demanda(u)
    if not loja:
        return None, aviso
    anos = sorted({d.year for d in dias})
    import pandas as pd
    f = pd.concat([prev(a) for a in anos])
    f = f[f.loja == loja].set_index(f[f.loja == loja].data.dt.date)
    f["pedidos"] = (f.pedidos * fator).round()
    fechados = fechamentos(u, dias)
    for d in dias:
        if d not in f.index:
            continue
        if d in fechados:
            f.loc[d, "pedidos"] = 0.0
            f.loc[d, ["nivel", "obs"]] = ["Fechado", "sem expediente"]
        elif f.loc[d, "nivel"] == "Fechado":  # o calendário fecha, mas a unidade vai abrir: prevê como dia comum
            comuns = f[(f.mes == d.month) & (f.dsem == d.weekday()) & (f.nivel != "Fechado") & f.nome.isna()]
            f.loc[d, "pedidos"] = round(comuns.pedidos.median())
            f.loc[d, ["nivel", "obs"]] = ["Normal", "costuma fechar: previsto como dia comum"]
    return f, aviso


def produtividade(unidade=None):
    """Movimento que uma pessoa atende por dia em cada setor: (o que vale, a sugestão geral, a sugestão de cada unidade).
    Vale o número da unidade ou, sem ele, o padrão. Setor sem número segue só o mínimo: nem todo setor depende do movimento.
    A sugestão usa os últimos 90 dias e o quadro atual, com 5 de 7 pessoas por dia (5x2)."""
    conf = {**cadastro.config("produtividade", {}), **(cadastro.config(f"produtividade:{unidade}", {}) if unidade else {})}
    dia, _ = base()
    media = dia[dia.data > dia.data.max() - dt.timedelta(days=90)].groupby("loja").pedidos.mean() if len(dia) else {}
    por_setor, por_loja = {}, {}
    for u in cadastro.unidades():
        if not u["ativa"] or u["nome"] not in media:
            continue
        quadro = Counter(c["setor"] for c in cadastro.colaboradores(u["nome"]) if c["setor"])
        por_loja[u["nome"]] = {s: round(float(media[u["nome"]]) / (n * 5 / 7), 1) for s, n in quadro.items()}
        for s, v in por_loja[u["nome"]].items():
            por_setor.setdefault(s, []).append(v)
    return {k: v for k, v in conf.items() if v}, {s: round(median(v), 1) for s, v in por_setor.items()}, por_loja


# ------------------------------------------------------------------ montagem da escala
class Escala12x36(BaseModel):
    pessoas: list[str] = []            # ids; loja ou departamento inteiro = todos os ids
    entrada: str = Field("11:30", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # a saída é sempre 12h depois
    intervalo_min: int = Field(60, ge=0, le=180)


class Cenario(BaseModel):
    contratacoes: list[dict] = []      # [{setor, quantidade, sexo?}]
    remanejamentos: list[dict] = []    # [{colaborador, destino, inicio, fim}]
    minimos: dict[str, int] = {}
    indisponiveis: list[dict] = []     # [{colaborador, inicio, fim, tipo?}]
    travados: dict[str, dict[str, str]] = {}  # {pid: {data: estado}} edições feitas na grade
    escala_12x36: Escala12x36 | None = None
    origem: dict | None = None         # réplica: {unidade, nome, ano, mes} do cenário salvo de onde veio
    jornada_40: bool = False           # montar já com 40h/8h, antes de 16/12/2027
    jornada_42: bool = False           # montar este mês em 42h numa loja configurada em 40h (Preferências)


class Pedido(BaseModel):
    unidade: str
    ano: int
    mes: int
    cenario: Cenario = Cenario()
    celulas: dict[str, dict[str, str]] | None = None  # para validar uma escala editada
    registrar: bool = False  # o usuário mandou gerar: entra na auditoria (abrir a tela também gera, e não entra)


def _dias_entre(ini, fim):
    ini, fim = dt.date.fromisoformat(ini[:10]), dt.date.fromisoformat(fim[:10])
    return {ini + dt.timedelta(days=k) for k in range((fim - ini).days + 1)}


def montar(ped: Pedido):
    u = achar_unidade(ped.unidade)
    cen = ped.cenario
    dias = escala.horizonte(ped.ano, ped.mes)
    mes_dias = [d for d in dias if d.month == ped.mes]
    tur = cadastro.turnos()
    avisos = []

    # Demanda e calendário
    f, aviso = demanda(u, dias)
    if aviso:
        avisos.append(aviso)
    _, cal = base()
    cal = cal.set_index(cal.data.dt.date)
    info = {}
    val = lambda x: None if x is None or x != x else float(x)  # NaN (dia sem previsão) vira None
    fechados = fechamentos(u, dias)
    maior = max([val(f.pedidos.get(d)) or 0 for d in dias], default=0) if f is not None else 0
    for d in dias:
        c = cal.loc[d] if d in cal.index else None
        r = f.loc[d] if f is not None and d in f.index else None
        info[d] = {"dsem": d.weekday(), "pedidos": val(r.pedidos) if r is not None else None,
                   "real": None if r is None or r.real != r.real else float(r.real),
                   "nivel": r.nivel if r is not None else None, "pico": bool(r is not None and r.nivel == "Pico"),
                   "peso": ((val(r.pedidos) or 0) / maior) if r is not None and maior else 0.0,
                   "data_especial": None if c is None else c.nome, "tipo": None if c is None else c.tipo,
                   "feriado": bool(c is not None and c.tipo in FERIADO_LEGAL),
                   "fechado": d in fechados}

    # Pessoas: cadastro real + cenário
    folga_fixa = cadastro.config(f"folga_fixa:{u['nome']}", [])
    modelo = cadastro.modelo_folga(u["nome"])

    def pessoa(c, origem):
        t = tur[c["turno"]]
        t = cadastro.aplicar_folga_fixa({"dias": t["dias"], "ciclico": bool(t["ciclico"])}, folga_fixa) | {"nome": t["nome"], "intervalo_min": t["intervalo_min"]}
        return {"id": c["id"], "nome": c["nome"], "setor": c["setor"], "sexo": c.get("sexo"), "cargo": c.get("cargo"),
                "turno": t, "origem": origem, "fora": {}, "sem_folga": cadastro.sem_folga(modelo, c.get("sexo"))}

    equipe = cadastro.colaboradores(u["nome"])
    pessoas = [pessoa(c, "cadastro") for c in equipe if c["turno"] in tur]
    if len(pessoas) < len(equipe):
        avisos.append(f"{len(equipe) - len(pessoas)} pessoa(s) sem turno no cadastro ficaram fora da escala.")
    todos = {c["id"]: c for c in cadastro.colaboradores() if c["turno"] in tur}
    for r in cen.remanejamentos:
        periodo = _dias_entre(r["inicio"], r["fim"])
        c = todos.get(r["colaborador"])
        if not c:
            continue
        if c["unidade"] == u["nome"] and r["destino"] != u["nome"]:
            p = next(p for p in pessoas if p["id"] == c["id"])
            p["fora"].update({d: "O" for d in dias if d in periodo})
            p["origem"] = f"remanejado para {r['destino']}"
        elif r["destino"] == u["nome"] and c["unidade"] != u["nome"]:
            p = pessoa(c, f"remanejado de {c['unidade']}")
            p["fora"] = {d: "O" for d in dias if d not in periodo}
            pessoas.append(p)
    turno_padrao = max(tur.values(), key=lambda t: sum(p["turno"]["nome"] == t["nome"] for p in pessoas))["nome"] if tur else None
    numero = {}  # numera por setor: o nome não pode repetir (os avisos da grade são ligados pelo nome)
    for k, ct in enumerate(cen.contratacoes if tur else []):
        for j in range(int(ct.get("quantidade", 1))):
            numero[ct["setor"]] = numero.get(ct["setor"], 0) + 1
            pessoas.append(pessoa({"id": f"nova-{k}-{j}", "nome": f"Nova contratação {ct['setor']} {numero[ct['setor']]}",
                                   "setor": ct["setor"], "sexo": ct.get("sexo"), "cargo": "simulação",
                                   "turno": ct.get("turno", turno_padrao)}, "contratação simulada"))
    for x in cadastro.indisponibilidades(dias[0], dias[-1]) + [dict(i, fonte="simulação") for i in cen.indisponiveis]:
        p = next((p for p in pessoas if p["id"] == x["colaborador"]), None)
        if p:
            p["fora"].update({d: "X" for d in dias if d in _dias_entre(x["inicio"], x["fim"])})
    for x in cadastro.pedidos_folga(dias[0], dias[-1]):
        p = next((p for p in pessoas if p["id"] == x["colaborador"]), None)
        if p:
            p.setdefault("pedidos", set()).update(d for d in dias if d in _dias_entre(x["inicio"], x["fim"]))
    sem_sexo = sum(not p["sexo"] for p in pessoas)
    if sem_sexo:
        avisos.append(f"{sem_sexo} pessoa(s) sem sexo no cadastro: recebem a regra de domingo das mulheres (a cada 2 semanas).")

    # Mínimo e necessidade
    minimo = {**cadastro.minimos(u["nome"]), **cen.minimos}
    minimo = {s: n for s, n in minimo.items() if any(p["setor"] == s for p in pessoas) or any(cadastro._semana(n))}
    prod, _, _ = produtividade(u["nome"])
    regras = cadastro.regras(u["nome"])
    margem = 1 + regras["margem_demanda"] / 100
    necessidade = {}
    if f is not None:
        for setor, por_pessoa in prod.items():
            necessidade[setor] = {d: math.ceil(round((info[d]["pedidos"] or 0) * margem / por_pessoa, 6)) for d in dias}

    sem_meta = sorted({p["setor"] for p in pessoas if not any(cadastro._semana(minimo.get(p["setor"], 0))) and not any(necessidade.get(p["setor"], {}).values())})
    if sem_meta:
        avisos.append(f"Sem mínimo de pessoas: {', '.join(sem_meta)}. A escala cumpre a lei e espalha as folgas, mas não sabe quanta gente é preciso. Defina em Configurações → Mínimo de pessoas.")

    # Continuidade com a escala base do mês anterior
    ant = (ped.ano, ped.mes - 1) if ped.mes > 1 else (ped.ano - 1, 12)
    b = cadastro.escala_base(u["nome"], *ant)
    historico, fixos = {}, {}
    if b:
        for pid, cel in b["dados"]["celulas"].items():
            for iso, e in cel.items():
                d = dt.date.fromisoformat(iso)
                if d.month != ant[1]:
                    continue
                if d < dias[0]:
                    historico.setdefault(pid, {})[d] = e
                elif d in info:
                    fixos[pid, d] = e
    else:
        avisos.append("Sem escala base do mês anterior: a emenda entre os meses (dias seguidos e domingos) não foi conferida.")
    # 12x36 do cenário: troca o turno dessas pessoas (o cadastro real não muda)
    x = cen.escala_12x36
    base_12x36 = set((((b["dados"].get("cenario") or {}).get("escala_12x36") or {}).get("pessoas") or []) if b else [])
    no_regime = [p for p in pessoas if x and p["id"] in x.pessoas]
    for p in no_regime:
        saida = f"{(int(x.entrada[:2]) + 12) % 24:02d}{x.entrada[2:]}"
        p["turno"] = {"nome": f"12x36 {x.entrada}–{saida}", "dias": {str(d): [x.entrada, saida] for d in range(7)},
                      "intervalo_min": x.intervalo_min, "ciclico": False, "regime": "12x36"}
        p["sem_folga"] = set()
        plantoes = [iso for iso, e in b["dados"]["celulas"].get(p["id"], {}).items() if e == "T" and int(iso[5:7]) == ant[1]] if p["id"] in base_12x36 else []
        if plantoes:
            p["ancora_12x36"] = dt.date.fromisoformat(max(plantoes))
    if no_regime and modelo:
        avisos.append(f"{len(no_regime)} pessoa(s) em 12x36 folgam dia sim, dia não: o modelo de dias sem folga não vale para elas.")
    largaram = [p["nome"] for p in pessoas if p["id"] in base_12x36 and p not in no_regime]
    if largaram:
        avisos.append(f"{len(largaram)} pessoa(s) estavam em 12x36 na escala aprovada do mês anterior e aqui estão em 5x2. Para continuar, marque de novo em Cenário → 12x36.")
    for pid, cel in cen.travados.items():
        for iso, e in cel.items():
            fixos[pid, dt.date.fromisoformat(iso)] = e
    if cen.jornada_40 or (regras["jornada_40"] and not cen.jornada_42) or mes_dias[0] >= cadastro.JORNADA_FINAL_DESDE:
        # mês todo na regra final; o mês da virada (dez/2027) troca o limite semanal semana a semana
        regras.update(jornada_final=True, horas_semana_max=regras["horas_semana_max_final"],
                      horas_dia_max=regras["horas_dia_max_final"])
    return dict(u=u, dias=dias, mes_dias=mes_dias, info=info, pessoas=pessoas, minimo=minimo, necessidade=necessidade,
                historico=historico, fixos=fixos, regras=regras, avisos=avisos, modelo_folga=modelo)


def resposta(m, celulas, status="editada", mensagem=""):
    v = escala.validar(m["pessoas"], m["dias"], m["mes_dias"], celulas, m["info"], m["necessidade"], m["minimo"],
                       m["regras"], m["historico"])
    iso = lambda d: d.isoformat()
    return {
        "unidade": m["u"], "status": status, "mensagem": mensagem, "avisos": m["avisos"], "regras": m["regras"],
        "dias": [{"data": iso(d), "no_mes": d in set(m["mes_dias"]), **m["info"][d]} for d in m["dias"]],
        "pessoas": [{k: v for k, v in p.items() if k not in ("fora", "pedidos", "sem_folga", "ancora_12x36")} for p in m["pessoas"]],
        "celulas": {pid: {iso(d): e for d, e in c.items()} for pid, c in celulas.items()},
        "travados": sorted({pid for pid, _ in m["fixos"]}),
        "minimo": m["minimo"], **v, "deficit": escala.deficit(v),
        "custos": escala.custos(m["pessoas"], m["mes_dias"], celulas, m["info"]),
        "modelo_folga": m["modelo_folga"],
    }


@app.post("/api/escala/gerar")
def gerar(ped: Pedido, request: Request):
    m = montar(ped)
    r = escala.gerar(m["pessoas"], m["dias"], m["info"], m["necessidade"], m["minimo"], m["regras"],
                     m["historico"], m["fixos"])
    if r["status"] == "inviavel":
        sem_trava = escala.gerar(m["pessoas"], m["dias"], m["info"], m["necessidade"], m["minimo"], m["regras"], m["historico"])
        if sem_trava["status"] == "inviavel":
            raise HTTPException(422, r["mensagem"])
        r = {**sem_trava, "status": "sem_travas", "mensagem": r["mensagem"] + " A escala abaixo foi gerada sem as travas."}
    if ped.registrar:
        cadastro.registrar_geracao(acesso.usuario(request), m["u"]["nome"], ped.ano, ped.mes)
    return resposta(m, r["celulas"], r["status"], r["mensagem"])


def desatualizada(m, cel):
    """A escala guardada não bate mais com o cadastro: entrou ou saiu gente, ou mudaram férias, remanejamento ou expediente."""
    if {p["id"] for p in m["pessoas"]} != set(cel):
        return True
    for p in m["pessoas"]:
        for d in m["mes_dias"]:
            tem = cel[p["id"]].get(d)
            deve = "L" if m["info"][d]["fechado"] else p["fora"].get(d)
            if tem != deve and (deve or tem in ("X", "O", "L")) and not (deve == "L" and tem == "F"):
                return True
    return False


@app.post("/api/escala/validar")
def validar(ped: Pedido):
    m = montar(ped)
    cel = {pid: {dt.date.fromisoformat(k): v for k, v in c.items()} for pid, c in (ped.celulas or {}).items()}
    mudou = desatualizada(m, cel)
    for p in m["pessoas"]:  # quem entrou no cenário depois da geração começa como trabalhando
        cel.setdefault(p["id"], {})
        for d in m["dias"]:
            cel[p["id"]].setdefault(d, p["fora"].get(d) or ("L" if m["info"][d]["fechado"] else "T"))
    return {**resposta(m, {p["id"]: cel[p["id"]] for p in m["pessoas"]}), "desatualizada": mudou}


# ------------------------------------------------------------------ previsão e histórico
def pessoas_previstas(u, ano, mes):
    """Por dia e setor: quantas pessoas o dia precisa (maior entre demanda e mínimo), o mínimo
    e quantos estão na escala base do mês (se houver).
    Não roda o motor: só a montagem da escala."""
    m = montar(Pedido(unidade=u["nome"], ano=ano, mes=mes))
    setor_de = {p["id"]: p["setor"] for p in m["pessoas"]}
    b = cadastro.escala_base(u["nome"], ano, mes)
    escaladas = {}
    if b:
        contrat = b["dados"].get("cenario", {}).get("contratacoes", [])
        for pid, cel in b["dados"].get("celulas", {}).items():
            setor = setor_de.get(pid)
            if not setor and pid.startswith("nova-"):  # contratação simulada: nova-<k>-<j>
                k = int(pid.split("-")[1])
                setor = contrat[k]["setor"] if k < len(contrat) else None
            for iso, e in cel.items():
                if setor and e in escala.TRABALHO:
                    escaladas.setdefault(iso, {}).setdefault(setor, 0)
                    escaladas[iso][setor] += 1
    setores = sorted({s for s in setor_de.values() if s} | {s for s, v in m["minimo"].items() if any(cadastro._semana(v))})
    out = {}
    for d in m["mes_dias"]:
        iso = d.isoformat()
        out[iso] = {s: {"precisa": max(m["necessidade"].get(s, {}).get(d, 0), escala.minimo_dia(m["minimo"], s, d)),
                        "minimo": escala.minimo_dia(m["minimo"], s, d),
                        "demanda": m["necessidade"].get(s, {}).get(d),
                        "escaladas": escaladas.get(iso, {}).get(s, 0) if b else None}
                    for s in setores}
        if m["info"][d].get("fechado"):
            out[iso] = {s: {**v, "precisa": 0, "minimo": 0} for s, v in out[iso].items()}
    quadro = {s: sum(1 for x in setor_de.values() if x == s) for s in setores}
    return {"dias": out, "quadro": quadro, "setores": setores}, (b["nome"] if b else None)


@app.get("/api/previsao")
def previsao_mes(unidade: str, ano: int, mes: int):
    u = achar_unidade(unidade)
    d0 = dt.date(ano, mes, 1)
    dias = [d for d in escala.horizonte(ano, mes) if d.month == mes]
    f, aviso = demanda(u, dias)
    pessoas, base_nome = pessoas_previstas(u, ano, mes)
    if f is None:
        return {"unidade": u, "aviso": aviso, "dias": [], "escala_base": base_nome, "pessoas": pessoas}
    g = f.loc[[d for d in dias if d in f.index]]
    return {"unidade": u, "aviso": aviso, "inicio": d0.isoformat(), "escala_base": base_nome, "pessoas": pessoas, "dias": [
        {"data": d.isoformat(), "dsem": d.weekday(), "pedidos": r.pedidos, "real": None if r.real != r.real else r.real, "nivel": r.nivel,
         "data_especial": r.nome if r.nome == r.nome else None, "tipo": r.tipo if r.tipo == r.tipo else None,
         "obs": r.obs, "ajuste": round(r.ajuste, 3)} for d, r in g.iterrows()]}


@app.get("/api/historico")
def historico(unidade: str, ano: int, mes: int):
    u = achar_unidade(unidade)
    dia, cal = base()
    h = dia[(dia.loja == u["nome"]) & (dia.data.dt.year == ano) & (dia.data.dt.month == mes)].merge(cal, on="data", how="left")
    nan = lambda x: None if x != x else x
    return {"unidade": u, "dias": [{"data": r.data.date().isoformat(), "dsem": r.data.dayofweek, "pedidos": nan(r.pedidos),
                                    "faturamento": nan(r.faturamento), "data_especial": nan(r.nome)} for r in h.itertuples()]}


@app.get("/api/status")
def status():
    dia, _ = base()
    return {"movimento_ate": dia.data.max().date().isoformat() if len(dia) else None, "cadastro": cadastro.situacao_cadastro(),
            "pendencias": sum(len(p["pessoas"]) for p in cadastro.pendencias())}


@app.get("/api/pendencias")
def pendencias():
    return [p for p in cadastro.pendencias() if p["pessoas"]]


@app.get("/api/unidades")
def unidades(request: Request):
    u = acesso.usuario(request)
    return [x for x in cadastro.unidades() if u["papel"] != "gestora" or x["nome"] in u["unidades"]]


class Unidade(BaseModel):
    tipo: str | None = None
    referencia: str | None = None
    fator_referencia: float | None = None
    ativa: bool | None = None
    folga_fixa: list[int] | None = None   # dias da semana de folga para todos (0 = segunda)


@app.put("/api/unidades/{nome}")
def editar_unidade(nome: str, u: Unidade):
    try:
        cadastro.atualizar_unidade(nome, **u.model_dump(exclude_unset=True))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return cadastro.unidades()


@app.get("/api/colaboradores")
def colaboradores(request: Request, unidade: str | None = None):
    u = acesso.usuario(request)
    return [c for c in cadastro.colaboradores(unidade) if u["papel"] != "gestora" or c["unidade"] in u["unidades"]]


class Indisponibilidade(BaseModel):
    colaborador: str
    inicio: str
    fim: str
    tipo: str


@app.get("/api/indisponibilidades")
def indisponibilidades(unidade: str | None = None):
    """Férias e afastamentos que ainda não terminaram."""
    return {"itens": cadastro.listar_indisponibilidades(unidade, dt.date.today() - dt.timedelta(days=31)),
            "tipos": cadastro.TIPOS_MANUAIS}


@app.post("/api/indisponibilidades")
def nova_indisponibilidade(i: Indisponibilidade, request: Request):
    """Gestora só lança pedido de folga da equipe dela."""
    u = acesso.usuario(request)
    if u["papel"] == "gestora":
        c = next((c for c in cadastro.colaboradores() if c["id"] == i.colaborador), None)
        if i.tipo != cadastro.PEDIDO or not c or c["unidade"] not in u["unidades"]:
            raise HTTPException(403, "Gestora lança só pedidos de folga da própria equipe.")
    try:
        return {"id": cadastro.adicionar_indisponibilidade(i.colaborador, i.inicio, i.fim, i.tipo, por=u["email"])}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.delete("/api/indisponibilidades/{ident}")
def remover_indisponibilidade(ident: int, request: Request):
    u = acesso.usuario(request)
    if u["papel"] == "gestora":
        x = next((x for x in cadastro.listar_indisponibilidades() if x["id"] == ident), None)
        if not x or x["fonte"] != "pedido" or x["unidade"] not in u["unidades"]:
            raise HTTPException(403, "Gestora remove só pedidos de folga da própria equipe.")
    if not cadastro.remover_indisponibilidade(ident):
        raise HTTPException(404, "Lançamento não encontrado.")
    return {"ok": True}


@app.post("/api/importar-pessoas")
async def importar_pessoas(arquivo: UploadFile):
    try:
        return {"importados": cadastro.importar_pessoas(await arquivo.read(), arquivo.filename or "")}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/importar-movimento")
async def importar_movimento(arquivo: UploadFile):
    try:
        return {"importados": cadastro.importar_movimento(await arquivo.read(), arquivo.filename or "")}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/importar-escala")
async def importar_escala(arquivo: UploadFile, request: Request):
    """Escala montada pelo DP numa planilha: vira a escala base do mês (referência, não regra)."""
    import io, zipfile
    try:
        return cadastro.importar_escala_xlsx(io.BytesIO(await arquivo.read()), arquivo.filename.rsplit(".", 1)[0], acesso.usuario(request))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except zipfile.BadZipFile:
        raise HTTPException(400, "O arquivo não é uma planilha .xlsx válida.")


@app.get("/api/config")
def ler_config():
    prod, calc, calc_loja = produtividade()
    setores = sorted({c["setor"] for c in cadastro.colaboradores() if c["setor"]})
    nomes = [u["nome"] for u in cadastro.unidades()]
    return {"setores": setores, "regras": cadastro.regras(), "regras_padrao": cadastro.REGRAS, "produtividade": prod,
            "regras_loja": {n: r for n in nomes if (r := cadastro.regras_loja(n))},
            "produtividade_loja": {n: p for n in nomes if (p := cadastro.config(f"produtividade:{n}", {}))},
            "produtividade_calculada_loja": calc_loja, "produtividade_geral": cadastro.config("produtividade", {}),
            "produtividade_calculada": calc, "minimos_geral": cadastro.minimos_geral(),
            "minimos_loja": {u["nome"]: cadastro.minimos_loja(u["nome"]) for u in cadastro.unidades()},
            "modelos_folga": cadastro.modelos_folga()}


class Config(BaseModel):
    # Regras e produtividade: o geral e, por unidade, só o que ela tem de diferente ({} = volta ao padrão).
    regras: dict | None = None
    regras_loja: dict[str, dict] | None = None
    produtividade: dict[str, float | None] | None = None
    produtividade_loja: dict[str, dict[str, float | None]] | None = None
    minimos_geral: dict[str, list[int]] | None = None                    # {setor: [seg..dom]}
    minimos_loja: dict[str, dict[str, list[int | None]]] | None = None   # {unidade: {setor: [seg..dom, None = geral]}}
    modelos_folga: list[dict] | None = None                              # dias sem folga: [{nome, todos, M, F, unidades}]


@app.put("/api/config")
def salvar_config(c: Config):
    try:
        if c.modelos_folga is not None:
            cadastro.salvar_modelos_folga(c.modelos_folga)
        if c.regras is not None:
            cadastro.salvar_regras(c.regras)
        for un, r in (c.regras_loja or {}).items():
            cadastro.salvar_regras(r, un)
        if c.produtividade is not None:
            cadastro.salvar_produtividade(c.produtividade)
        for un, p in (c.produtividade_loja or {}).items():
            cadastro.salvar_produtividade(p, un)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if c.minimos_geral is not None:
        cadastro.salvar_config("minimo_geral", c.minimos_geral)
    for un, m in (c.minimos_loja or {}).items():
        # setor sem nenhum dia próprio volta a usar só o geral
        cadastro.salvar_config(f"minimo:{un}", {s: v for s, v in m.items() if any(x is not None for x in v)})
    return ler_config()


@app.get("/api/expediente")
def ler_expediente(ano: int, mes: int):
    """Feriados e pontos facultativos do mês, mais as datas marcadas, com as unidades sem expediente em cada uma."""
    _, cal = base()
    doc = cal[(cal.data.dt.year == ano) & (cal.data.dt.month == mes)]
    no_cal = {r.data.date(): r for r in doc.itertuples() if r.tipo in (*FERIADO_LEGAL, "ponto_facultativo") or r.loja_fecha == 1}
    marcados = {dt.date.fromisoformat(x) for x in cadastro.config("expediente", {})}
    dias = sorted(set(no_cal) | {d for d in marcados if (d.year, d.month) == (ano, mes)})
    return [{"data": d.isoformat(), "nome": no_cal[d].nome if d in no_cal else None,
             "feriado": d in no_cal and no_cal[d].tipo in FERIADO_LEGAL,
             "unidades": sorted(cadastro.sem_expediente(d, d in no_cal and no_cal[d].loja_fecha == 1))} for d in dias]


@app.put("/api/expediente")
def salvar_expediente(dias: dict[str, list[str] | None]):
    try:
        cadastro.salvar_expediente(dias)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


class Simulacao(BaseModel):
    nome: str
    unidade: str
    ano: int
    mes: int
    cenario: Cenario
    celulas: dict[str, dict[str, str]]
    resumo: dict = {}


@app.get("/api/simulacoes")
def listar_simulacoes(request: Request, unidade: str | None = None):
    u = acesso.usuario(request)
    return [s for s in cadastro.simulacoes(unidade) if u["papel"] != "gestora" or s["unidade"] in u["unidades"]]


@app.post("/api/simulacoes")
def salvar_simulacao(s: Simulacao, request: Request):
    return {"id": cadastro.salvar_simulacao(s.nome, s.unidade, s.ano, s.mes, s.model_dump(), acesso.usuario(request))}


@app.get("/api/auditoria")
def auditoria(unidade: str, ano: int, mes: int):
    """Quem gerou, salvou, aprovou ou excluiu cada escala do mês. Só leitura: não há rota para apagar."""
    return cadastro.auditoria(unidade, ano, mes)


@app.get("/api/simulacoes/{ident}")
def ler_simulacao(ident: int, request: Request):
    s, u = cadastro.simulacao(ident), acesso.usuario(request)
    if not s or (u["papel"] == "gestora" and s["unidade"] not in u["unidades"]):
        raise HTTPException(404, "Simulação não encontrada")
    return s


@app.delete("/api/simulacoes/{ident}")
def excluir_simulacao(ident: int, request: Request):
    if not cadastro.simulacao(ident):
        raise HTTPException(404, "Este cenário já foi excluído.")
    cadastro.excluir_simulacao(ident, acesso.usuario(request))
    return {"ok": True}


@app.get("/api/escala/aprovada")
def escala_aprovada(unidade: str, ano: int, mes: int):
    """Escala aprovada do mês (a simulação marcada como base), sem as células."""
    b = cadastro.escala_base(achar_unidade(unidade)["nome"], ano, mes)
    return {"id": b["id"], "nome": b["nome"], "criada_em": b.get("aprovada_em") or b["criada_em"], "por": b.get("aprovada_por")} if b else None


class Planilha(BaseModel):
    titulo: str
    linhas: list[list[str]]   # 1ª linha = cabeçalho; colunas 0-1 = nome e setor


@app.post("/api/exportar-xlsx")
def exportar_xlsx(p: Planilha):
    """Grade da escala em xlsx, para o DP abrir no Excel ou imprimir. Só gera o arquivo: nada é gravado."""
    import io
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill
    cores = {"FOLGA": "C6EFCE", "CONVOCADO": "FFEB9C", "FÉRIAS/AFAST.": "DDEBF7", "OUTRA UNIDADE": "EDEDED", "SEM EXPEDIENTE": "FFC7CE"}
    curto = {"FOLGA": "F", "CONVOCADO": "C", "FÉRIAS/AFAST.": "FER", "OUTRA UNIDADE": "OU", "SEM EXPEDIENTE": "FEC"}
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Escala"
    ws.append([p.titulo])
    ws["A1"].font = Font(bold=True, size=13)
    for i, linha in enumerate(p.linhas):
        ws.append([curto.get(c, c) if 1 < j < len(linha) - 2 else c for j, c in enumerate(linha)] if i else linha)
        for j, c in enumerate(linha):
            cel = ws.cell(row=i + 2, column=j + 1)
            if i == 0:
                cel.font, cel.alignment = Font(bold=True), Alignment(horizontal="center", wrap_text=True)
            elif c in cores and j > 1:
                cel.fill = PatternFill("solid", fgColor=cores[c])
            if j > 1:
                cel.alignment = Alignment(horizontal="center", wrap_text=i == 0)
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 34, 14
    for j in range(3, len(p.linhas[0]) + 1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(j)].width = 6
    ws.freeze_panes = "C3"
    ws.append([])
    ws.append(["Legenda: F = folga, C = convocado, FER = férias/afastamento, OU = outra unidade, FEC = sem expediente; vazio = trabalha."])
    ws.page_setup.orientation, ws.page_setup.fitToWidth = "landscape", 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    buf = io.BytesIO()
    wb.save(buf)
    return Response(buf.getvalue(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@app.post("/api/simulacoes/{ident}/base")
def marcar_base(ident: int, request: Request):
    if not cadastro.simulacao(ident):
        raise HTTPException(404, "Este cenário foi excluído.")
    cadastro.marcar_base(ident, acesso.usuario(request))
    return {"ok": True}


