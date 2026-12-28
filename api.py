"""API do simulador (FastAPI). Rodar: .venv/Scripts/uvicorn api:app --port 8000

Monta a escala de uma unidade num mês juntando cadastro, previsão de movimento e o motor.
Cenários (contratações, remanejamentos, mínimos, edições) só existem na simulação: o cadastro não muda.
"""
import datetime as dt
import json
import math
import uuid
from collections import Counter
from functools import lru_cache
from statistics import median
from typing import Annotated, Literal

from fastapi import FastAPI, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

import acesso
import cadastro
import demo
import erros
import escala
import previsao
import rotina

app = FastAPI(title="Quadraturno")
app.middleware("http")(acesso.checar)   # toda rota /api exige login; papéis em acesso.py
erros.instalar(app)
app.include_router(acesso.router)
rotina.iniciar()   # só liga com ROTINA_DIARIA=1 (no servidor)
Ano, Mes = Annotated[int, Field(ge=2000, le=2100)], Annotated[int, Field(ge=1, le=12)]
LIMITE_ARQUIVO = 10 * 1024 * 1024
FERIADO_LEGAL = ("feriado_nacional", "feriado_estadual", "feriado_municipal")


# ------------------------------------------------------------------ dados (cache invalida quando o banco muda)
def _versao():
    import os
    return os.path.getmtime(cadastro.DB)


@lru_cache(maxsize=32)
def _calendario(datas):
    cal = previsao.calendario(json.loads(datas))
    return cal, dict(zip(cal.data.dt.date, cal.loja_fecha))


def calendario(unidade=None):
    """(calendário, {dia: fecha}) da unidade. Feriado municipal vale só nas marcadas; as que têm as mesmas datas usam o mesmo."""
    return _calendario(json.dumps([d for d in cadastro.datas() if not unidade or not d["unidades"] or unidade in d["unidades"]]))


@lru_cache(maxsize=32)
def _base(versao, unidade):
    cal, _ = calendario(unidade)
    return previsao.diario([x for x in cadastro.movimento() if unidade in (None, x[1])], cal), cal


@lru_cache(maxsize=32)
def _prev(versao, ano, unidade):
    dia, cal = _base(versao, unidade)
    return previsao.prever(dia, cal, ano)


def base(unidade=None):
    """(movimento por dia, calendário) da unidade ou, sem ela, de todas."""
    return _base(_versao(), unidade)


def prev(ano, unidade):
    return _prev(_versao(), ano, unidade)


def achar_unidade(nome):
    u = next((x for x in cadastro.unidades() if x["nome"] == nome), None)
    if not u:
        raise HTTPException(404, f"Unidade {nome} não encontrada")
    return u


def loja_da_demanda(u):
    """(unidade que dá o movimento, fator, aviso). Sem movimento próprio, usa a unidade de referência."""
    if u["tipo"] != "loja" or not cadastro.aparencia()["usa_movimento"]:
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
    _, fecha = calendario(u["nome"])
    marcado = cadastro.config("expediente", {})
    return {d for d in dias if (u["nome"] in marcado[d.isoformat()] if d.isoformat() in marcado else fecha.get(d) == 2 or fecha.get(d) == 1 and u["tipo"] == "loja")}


def demanda(u, dias):
    """Previsão diária da unidade nos dias pedidos (pode atravessar o ano)."""
    loja, fator, aviso = loja_da_demanda(u)
    if not loja:
        return None, aviso
    anos = sorted({d.year for d in dias})
    import pandas as pd
    f = pd.concat([prev(a, loja) for a in anos])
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
    antes: dict[str, dict[str, dict[str, str]]] = {}  # {pid: {data: {de, em}}} o que havia antes de cada edição, para desfazer
    escala_12x36: Escala12x36 | None = None
    origem: dict | None = None         # réplica: {unidade, nome, ano, mes} do cenário salvo de onde veio
    jornada_40: bool = False           # montar já com 40h/8h, antes de 16/12/2027
    jornada_42: bool = False           # montar este mês em 42h numa loja configurada em 40h (Preferências)


class Pedido(BaseModel):
    unidade: str
    ano: Ano
    mes: Mes
    cenario: Cenario = Cenario()
    celulas: dict[str, dict[str, str]] | None = None  # para validar uma escala editada
    registrar: bool = False  # o usuário mandou gerar: entra na auditoria (abrir a tela também gera, e não entra)


def _dias_entre(ini, fim):
    ini, fim = cadastro.dia(ini), cadastro.dia(fim)
    return {ini + dt.timedelta(days=k) for k in range((fim - ini).days + 1)}


def montar(ped: Pedido):
    u = achar_unidade(ped.unidade)
    cen = ped.cenario
    dias = escala.horizonte(ped.ano, ped.mes)
    mes_dias = [d for d in dias if d.month == ped.mes]
    tur = cadastro.turnos()
    avisos = []  # `tipo` liga ao botão que resolve (SOLUCAO, em web/src/lib/regras.ts)
    avisar = lambda tipo, texto: avisos.append({"tipo": tipo, "texto": texto})

    # Demanda e calendário
    f, aviso = demanda(u, dias)
    if aviso:
        avisar("sem movimento", aviso)
    _, cal = base(u["nome"])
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

    regras = cadastro.regras(u["nome"])

    def pessoa(c, origem):
        t = {**{k: tur[c["turno"]][k] for k in ("nome", "dias", "intervalo_min", "regime", "rodizio")}, "ciclico": bool(tur[c["turno"]]["ciclico"])}
        t = cadastro.aplicar_folga_fixa(t, folga_fixa, cadastro.folgas_da_semana(t, regras))
        return {"id": c["id"], "nome": c["nome"], "setor": c["setor"], "sexo": c.get("sexo"), "cargo": c.get("cargo"),
                "turno": t, "origem": origem, "fora": {}, "sem_folga": cadastro.sem_folga(modelo, c.get("sexo"))}

    equipe = cadastro.colaboradores(u["nome"])
    pessoas = [pessoa(c, "cadastro") for c in equipe if c["turno"] in tur]
    if len(pessoas) < len(equipe):
        avisar("sem turno", f"{len(equipe) - len(pessoas)} pessoa(s) sem turno no cadastro ficaram fora da escala.")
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
        avisar("sem sexo", f"{sem_sexo} pessoa(s) sem sexo no cadastro: recebem a regra de domingo das mulheres (a cada 2 semanas).")

    # Mínimo e necessidade
    minimo = {**cadastro.minimos(u["nome"]), **cen.minimos}
    minimo = {s: n for s, n in minimo.items() if any(p["setor"] == s for p in pessoas) or any(cadastro._semana(n))}
    partes = [{**t, "minimo": cadastro.minimos(u["nome"], t["id"])} for t in cadastro.turnos_dia(u["nome"])]
    prod, _, _ = produtividade(u["nome"])
    margem = 1 + regras["margem_demanda"] / 100
    necessidade = {}
    if f is not None:
        for setor, por_pessoa in prod.items():
            necessidade[setor] = {d: math.ceil(round((info[d]["pedidos"] or 0) * margem / por_pessoa, 6)) for d in dias}

    sem_meta = sorted({p["setor"] for p in pessoas if not any(any(cadastro._semana(x.get(p["setor"], 0))) for x in (minimo, *(t["minimo"] for t in partes))) and not any(necessidade.get(p["setor"], {}).values())})
    if sem_meta:
        avisar("sem mínimo", f"Sem mínimo de pessoas: {', '.join(sem_meta)}. A escala cumpre a lei e espalha as folgas, mas não sabe quanta gente é preciso.")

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
        comeco = "Falta a escala do mês anterior: os dias seguidos e os domingos contam só a partir deste mês. Para contar desde antes, "
        if dt.date(*ant, 1) > dt.date.today():  # mês que ainda se monta aqui
            avisar("aprovar mês anterior", comeco + "aprove primeiro a escala do mês anterior.")
        else:
            avisar("mês anterior", comeco + "envie a escala que você usou nele.")
    # 12x36 do cenário: troca o turno dessas pessoas (o cadastro real não muda)
    x = cen.escala_12x36
    base_12x36 = set((((b["dados"].get("cenario") or {}).get("escala_12x36") or {}).get("pessoas") or []) if b else [])
    no_regime = [p for p in pessoas if x and p["id"] in x.pessoas]
    for p in no_regime:
        saida = f"{(int(x.entrada[:2]) + 12) % 24:02d}{x.entrada[2:]}"
        p["turno"] = {"nome": f"12x36 {x.entrada}–{saida}", "dias": {str(d): [x.entrada, saida] for d in range(7)},
                      "intervalo_min": x.intervalo_min, "ciclico": False, "regime": "12x36"}
        p["sem_folga"] = set()
    em_ciclo = [p for p in pessoas if escala.ciclo(p)]
    for p in em_ciclo:
        antes = {dt.date.fromisoformat(iso): e for iso, e in (b["dados"]["celulas"].get(p["id"], {}) if b else {}).items() if int(iso[5:7]) == ant[1]}
        p["ancora"] = escala.continuar_ciclo(p, antes, p["id"] in base_12x36)
    if em_ciclo and modelo:
        avisar("modelo de folga", f"{len(em_ciclo)} pessoa(s) em plantão ou rodízio folgam pelo ciclo: o modelo de dias sem folga não vale para elas.")
    largaram = [p["nome"] for p in pessoas if p["id"] in base_12x36 and p not in em_ciclo]
    if largaram:
        avisar("saiu do 12x36", f"{len(largaram)} pessoa(s) estavam em 12x36 na escala aprovada do mês anterior e aqui não estão. Para continuar, marque de novo em Ajustes do mês → 12x36 ou deixe fixo em Tipos de escala.")
    for pid, cel in cen.travados.items():
        for iso, e in cel.items():
            fixos[pid, cadastro.dia(iso)] = e
    if cen.jornada_40 or (regras["jornada_40"] and not cen.jornada_42) or mes_dias[0] >= cadastro.JORNADA_FINAL_DESDE:
        # mês todo na regra final; o mês da virada (dez/2027) troca o limite semanal semana a semana
        regras.update(jornada_final=True, horas_semana_max=regras["horas_semana_max_final"],
                      horas_dia_max=regras["horas_dia_max_final"])
    return dict(u=u, dias=dias, mes_dias=mes_dias, info=info, pessoas=pessoas, minimo=minimo, necessidade=necessidade,
                historico=historico, fixos=fixos, regras=regras, partes=partes, avisos=avisos, modelo_folga=modelo)


def resposta(m, celulas, status="editada", mensagem=""):
    v = escala.validar(m["pessoas"], m["dias"], m["mes_dias"], celulas, m["info"], m["necessidade"], m["minimo"],
                       m["regras"], m["historico"], m["partes"])
    iso = lambda d: d.isoformat()
    return {
        "unidade": m["u"], "status": status, "mensagem": mensagem, "avisos": m["avisos"], "regras": m["regras"],
        "dias": [{"data": iso(d), "no_mes": d in set(m["mes_dias"]), **m["info"][d]} for d in m["dias"]],
        "pessoas": [{k: v for k, v in p.items() if k not in ("fora", "pedidos", "sem_folga", "ancora")}
                    | ({"horarios": {iso(d): h for d in m["dias"] if (h := cadastro.horario(p["turno"], d))}} if p["turno"].get("rodizio") else {}) for p in m["pessoas"]],
        "turnos_dia": m["partes"],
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
                     m["historico"], m["fixos"], m["partes"])
    if r["status"] == "inviavel":
        sem_trava = escala.gerar(m["pessoas"], m["dias"], m["info"], m["necessidade"], m["minimo"], m["regras"], m["historico"], partes=m["partes"])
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
    cel = {pid: {cadastro.dia(k): v for k, v in c.items()} for pid, c in (ped.celulas or {}).items()}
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
def previsao_mes(unidade: str, ano: Ano, mes: Mes):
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
def historico(unidade: str, ano: Ano, mes: Mes):
    u = achar_unidade(unidade)
    dia, cal = base(u["nome"])
    h = dia[(dia.loja == u["nome"]) & (dia.data.dt.year == ano) & (dia.data.dt.month == mes)].merge(cal, on="data", how="left")
    nan = lambda x: None if x != x else x
    return {"unidade": u, "dias": [{"data": r.data.date().isoformat(), "dsem": r.data.dayofweek, "pedidos": nan(r.pedidos),
                                    "faturamento": nan(r.faturamento), "data_especial": nan(r.nome)} for r in h.itertuples()]}


@app.get("/api/status")
def status():
    dia, _ = base()
    return {"movimento_ate": dia.data.max().date().isoformat() if len(dia) else None, "cadastro": cadastro.situacao_cadastro(),
            "pendencias": sum(len(p["pessoas"]) for p in cadastro.pendencias()), "exemplo": bool(cadastro.config("exemplo")),
            "aparencia": cadastro.aparencia()}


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
    codigo: str | None = None
    razao_social: str | None = None
    cnpj: str | None = None
    cidade: str | None = None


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
    tur = cadastro.turnos()
    com_turno = lambda c: {k: (tur.get(c["turno"]) or {}).get(k) for k in ("dias", "ciclico", "intervalo_min", "regime", "rodizio")}
    return [c | com_turno(c) for c in cadastro.colaboradores(unidade) if u["papel"] != "gestora" or c["unidade"] in u["unidades"]]


class Indisponibilidade(BaseModel):
    colaborador: str
    inicio: str
    fim: str
    tipo: str


@app.get("/api/indisponibilidades")
def indisponibilidades(request: Request, unidade: str | None = None):
    """Férias e afastamentos que ainda não terminaram. Gestor vê só os da equipe dele: atestado é dado de saúde."""
    u = acesso.usuario(request)
    itens = cadastro.listar_indisponibilidades(unidade, dt.date.today() - dt.timedelta(days=31))
    return {"itens": [x for x in itens if u["papel"] != "gestora" or x["unidade"] in u["unidades"]],
            "tipos": cadastro.tipos_ausencia()}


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


async def conteudo_de(arquivo: UploadFile):
    lido = await arquivo.read(LIMITE_ARQUIVO + 1)
    if len(lido) > LIMITE_ARQUIVO:
        raise HTTPException(413, "O arquivo passa de 10 MB. Divida em partes menores ou apague as abas que não são usadas.")
    if not lido:
        raise HTTPException(400, "O arquivo está vazio.")
    return lido


def _mapa(texto):
    """O que a pessoa escolheu na tela: {campo: coluna}. Vazio = reconhecer pelo nome."""
    try:
        m = json.loads(texto) if texto else None
    except ValueError:
        m = 0
    if m is not None and not isinstance(m, dict):
        raise HTTPException(400, "Escolha de colunas inválida.")
    return m


@app.post("/api/importar-pessoas")
async def importar_pessoas(arquivo: UploadFile, mapa: str = Form(""), modo: Literal["substituir", "atualizar"] = Form("substituir"), conferir: bool = Form(False)):
    """`conferir`: devolve o que aconteceria, sem gravar."""
    try:
        r = cadastro.importar_pessoas(await conteudo_de(arquivo), arquivo.filename or "", _mapa(mapa), modo, conferir)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return r if conferir else {"importados": r}


@app.post("/api/importar-movimento")
async def importar_movimento(arquivo: UploadFile, mapa: str = Form(""), conferir: bool = Form(False)):
    try:
        r = cadastro.importar_movimento(await conteudo_de(arquivo), arquivo.filename or "", _mapa(mapa), conferir)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return r if conferir else {"importados": r}


@app.post("/api/importar-unidades")
async def importar_unidades(arquivo: UploadFile, mapa: str = Form(""), conferir: bool = Form(False)):
    try:
        r = cadastro.importar_unidades(await conteudo_de(arquivo), arquivo.filename or "", _mapa(mapa), conferir)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return r if conferir else {"importados": r}


# ------------------------------------------------------------------ equipe na tela
class CamposPessoa(BaseModel):
    nome: str | None = None
    unidade: str | None = None
    setor: str | None = None
    turno: str | None = None       # mesmo texto da planilha: "Seg-sex 08:00-17:00"
    intervalo: int | None = Field(None, ge=0, le=180)
    cargo: str | None = None
    sexo: str | None = None
    matricula: str | None = None
    admissao: str | None = None


class Lote(BaseModel):
    ids: list[str] = Field(min_length=1)
    campos: CamposPessoa = CamposPessoa()
    dividir: bool = False   # rodízio de horário: separa cada setor em turmas


class NomeSetor(BaseModel):
    de: str
    para: str


def tentar(f, *args):
    try:
        return f(*args)
    except ValueError as e:
        raise HTTPException(400, str(e)[:1].upper() + str(e)[1:])


@app.post("/api/pessoas")
def adicionar_pessoa(p: CamposPessoa):
    return {"id": tentar(cadastro.adicionar_pessoa, p.model_dump())}


@app.put("/api/pessoas")
def alterar_pessoas(l: Lote):
    tentar(cadastro.alterar_pessoas, l.ids, l.campos.model_dump(exclude_unset=True), l.dividir)
    return {"ok": True}


@app.post("/api/pessoas/remover")
def remover_pessoas(l: Lote):
    cadastro.remover_pessoas(l.ids)
    return {"ok": True}


@app.put("/api/setores")
def renomear_setor(n: NomeSetor):
    tentar(cadastro.renomear_setor, n.de, n.para)
    return {"ok": True}


# ------------------------------------------------------------------ empresa de exemplo e personalização
@app.post("/api/exemplo")
def carregar_exemplo():
    if cadastro.colaboradores() or cadastro.movimento():
        raise HTTPException(400, "Já existem dados: o exemplo só entra com o sistema vazio.")
    demo.dados()
    return {"ok": True}


@app.delete("/api/exemplo")
def apagar_exemplo():
    tentar(cadastro.limpar_exemplo)
    return {"ok": True}


@app.put("/api/aparencia")
def salvar_aparencia(novos: dict):
    tentar(cadastro.salvar_aparencia, novos)
    return cadastro.aparencia()


@app.get("/api/inicio")
@cadastro.configs_de_uma_vez()
def inicio(request: Request, ano: Ano, mes: Mes):
    """O que a tela Início precisa: os primeiros passos, a situação de cada unidade no mês e as ausências."""
    quem = acesso.usuario(request)
    us = [u for u in cadastro.unidades() if u["ativa"] and (quem["papel"] != "gestora" or u["nome"] in quem["unidades"])]
    salvas = cadastro.simulacoes()
    situacao = []
    for u in us:
        b = cadastro.escala_base(u["nome"], ano, mes)
        resumo = (b["dados"].get("resumo") or {}) if b else {}
        situacao.append({"nome": u["nome"], "pessoas": u["colaboradores"], "erros": resumo.get("erros") or 0,
                         "faltam": sum(d["dias_abaixo_do_minimo"] for d in (resumo.get("deficit") or {}).values()),
                         "situacao": "aprovada" if b else "salva" if any((s["unidade"], s["ano"], s["mes"]) == (u["nome"], ano, mes) for s in salvas) else "falta"})
    dias = [d for d in escala.horizonte(ano, mes) if d.month == mes]
    nomes = {u["nome"] for u in us}
    unidade_de = {c["id"]: c["unidade"] for c in cadastro.colaboradores()}
    contar = lambda xs: len({x["colaborador"] for x in xs if unidade_de.get(x["colaborador"]) in nomes})
    minimos = any(any(cadastro._semana(v)) for u in us for t in (None, *(x["id"] for x in cadastro.turnos_dia(u["nome"]))) for v in cadastro.minimos(u["nome"], t).values())
    return {"unidades": situacao, "ausentes": contar(cadastro.indisponibilidades(dias[0], dias[-1])), "pedidos": contar(cadastro.pedidos_folga(dias[0], dias[-1])),
            "passos": {"pessoas": bool(unidade_de), "minimos": minimos or bool(cadastro.config("produtividade", {})), "escala": bool(salvas),
                       "aprovada": any(s["base"] for s in salvas)}}


@app.post("/api/importar-escala")
async def importar_escala(arquivo: UploadFile, request: Request):
    """Escala montada pelo DP numa planilha: vira a escala base do mês (referência, não regra)."""
    import io
    try:
        return cadastro.importar_escala_xlsx(io.BytesIO(await conteudo_de(arquivo)), (arquivo.filename or "Escala").rsplit(".", 1)[0], acesso.usuario(request))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/config")
@cadastro.configs_de_uma_vez()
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
            "turnos_dia_geral": cadastro.turnos_dia(), "turnos_dia_loja": (proprios := {n: t for n in nomes if (t := cadastro.config(f"turnos_dia:{n}"))}),
            "minimos_turno": {t["id"]: {"geral": cadastro.minimos_geral(t["id"]), "loja": {n: cadastro.minimos_loja(n, t["id"]) for n in nomes}}
                              for lista in (cadastro.turnos_dia(), *proprios.values()) for t in lista},
            "modelos_folga": cadastro.modelos_folga()}


class MinimosTurno(BaseModel):
    geral: dict[str, list[int]] | None = None
    loja: dict[str, dict[str, list[int | None]]] | None = None


class Config(BaseModel):
    # Regras e produtividade: o geral e, por unidade, só o que ela tem de diferente ({} = volta ao padrão).
    regras: dict | None = None
    regras_loja: dict[str, dict] | None = None
    produtividade: dict[str, float | None] | None = None
    produtividade_loja: dict[str, dict[str, float | None]] | None = None
    minimos_geral: dict[str, list[int]] | None = None                    # {setor: [seg..dom]}
    minimos_loja: dict[str, dict[str, list[int | None]]] | None = None   # {unidade: {setor: [seg..dom, None = geral]}}
    minimos_turno: dict[str, MinimosTurno] | None = None                         # {id do turno: {geral: {setor: [...]}, loja: {unidade: {...}}}}
    turnos_dia_geral: list[dict] | None = None                           # [{id, nome, inicio, fim}]
    turnos_dia_loja: dict[str, list[dict]] | None = None                 # {unidade: [...]}, vazio = volta ao padrão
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
        if c.turnos_dia_geral is not None:
            cadastro.salvar_turnos_dia(c.turnos_dia_geral)
        for un, t in (c.turnos_dia_loja or {}).items():
            cadastro.salvar_turnos_dia(t, un)
    except ValueError as e:
        raise HTTPException(400, str(e))
    for turno, m in ((None, {"geral": c.minimos_geral, "loja": c.minimos_loja}), *((t, m.model_dump()) for t, m in (c.minimos_turno or {}).items())):
        if m.get("geral") is not None:
            cadastro.salvar_minimos(m["geral"], turno=turno)
        for un, v in (m.get("loja") or {}).items():
            cadastro.salvar_minimos(v, un, turno)
    return ler_config()


@app.get("/api/expediente")
@cadastro.configs_de_uma_vez()
def ler_expediente(ano: Ano, mes: Mes | None = None):
    """Datas do calendário no ano (ou mês), mais as marcadas, com as unidades sem expediente em cada uma."""
    no_periodo = lambda d: d.year == ano and mes in (None, d.month)
    cal, _ = calendario()
    no_cal = {r.data.date(): r for r in cal[cal.data.dt.year == ano].itertuples() if no_periodo(r.data)}
    marcados = {dt.date.fromisoformat(x) for x in cadastro.config("expediente", {})}
    dias = sorted(set(no_cal) | {d for d in marcados if no_periodo(d)})
    fechadas = {u["nome"]: fechamentos(u, dias) for u in cadastro.unidades()}
    return [{"data": d.isoformat(), "nome": no_cal[d].nome if d in no_cal else None, "tipo": no_cal[d].tipo if d in no_cal else None,
             "feriado": d in no_cal and no_cal[d].tipo in FERIADO_LEGAL,
             "unidades": sorted(n for n, f in fechadas.items() if d in f)} for d in dias]


@app.get("/api/datas")
def ler_datas():
    return cadastro.datas()


@app.put("/api/datas")
def salvar_datas(lista: list[dict]):
    tentar(cadastro.salvar_datas, lista)
    return cadastro.datas()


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
    ano: Ano
    mes: Mes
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
def auditoria(unidade: str, ano: Ano, mes: Mes):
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
        raise HTTPException(404, "Esta escala já foi excluída.")
    cadastro.excluir_simulacao(ident, acesso.usuario(request))
    return {"ok": True}


@app.get("/api/escala/aprovada")
def escala_aprovada(unidade: str, ano: Ano, mes: Mes):
    """Escala aprovada do mês (a simulação marcada como base), sem as células."""
    b = cadastro.escala_base(achar_unidade(unidade)["nome"], ano, mes)
    return {"id": b["id"], "nome": b["nome"], "criada_em": b.get("aprovada_em") or b["criada_em"], "por": b.get("aprovada_por")} if b else None


class ErroTela(BaseModel):
    mensagem: str = Field(max_length=2000)
    pagina: str = Field(max_length=200)


@app.post("/api/erro-tela")
def erro_tela(e: ErroTela, request: Request):
    """A tela quebrou no navegador: registra aqui, senão ninguém fica sabendo."""
    codigo = uuid.uuid4().hex[:6].upper()
    erros.registrar(codigo, f"TELA {e.pagina!r}", acesso.usuario(request)["id"], texto=repr(e.mensagem))
    return {"codigo": codigo}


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
        raise HTTPException(404, "Esta escala foi excluída.")
    cadastro.marcar_base(ident, acesso.usuario(request))
    return {"ok": True}


