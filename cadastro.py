"""Cadastro (unidades, turnos, colaboradores, indisponibilidades), configurações e simulações salvas.

As pessoas vêm da planilha importada em Configurações → Dados. Simulações ficam numa tabela à parte e nunca alteram o cadastro.
"""
import csv
import datetime as dt
import io
import json
import os
import re
import sqlite3
import unicodedata

PASTA = os.path.dirname(os.path.abspath(__file__))
# No servidor o banco fica num volume (DB_PATH); localmente, na pasta do projeto.
DB = os.environ.get("DB_PATH") or os.path.join(PASTA, "dados.db")
DIAS_CURTOS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"]

ESQUEMA = """
create table if not exists unidade (
  nome text primary key,
  tipo text default 'loja',       -- loja (escala pelo movimento) ou outro (só pelos mínimos, ex.: depósito, escritório)
  referencia text,                -- unidade cuja demanda é usada enquanto esta não tem histórico
  fator_referencia real default 1.0,
  ativa integer default 1         -- 0 = fechada ou ainda não aberta: some das telas, mas os dados ficam
);
create table if not exists turno (
  nome text primary key, descricao text,
  dias text,                      -- json {"0": ["15:40", "23:30"], ...}; 0 = segunda
  intervalo_min integer,
  ciclico integer                 -- 1 = o simulador escolhe as folgas; 0 = dias fixos do turno
);
create table if not exists colaborador (
  id text primary key, nome text, unidade text, equipe text, cargo text, setor text,
  sexo text, turno text, admissao text, demissao text, fonte text, atualizado_em text
);
create table if not exists indisponibilidade (
  id integer primary key, colaborador text, inicio text, fim text, tipo text, fonte text
);
create table if not exists config (chave text primary key, valor text);
-- Movimento por dia (opcional, vem de planilha): pedidos, atendimentos, clientes... a empresa escolhe o que contar.
create table if not exists movimento (
  data text, unidade text, quantidade real, valor real, primary key (data, unidade)
);
create table if not exists simulacao (
  id integer primary key, nome text, unidade text, ano integer, mes integer,
  criada_em text, base integer default 0, dados text
);
-- Quem fez o quê em cada escala. Só recebe linhas novas: excluir o cenário não apaga o registro.
create table if not exists auditoria (
  id integer primary key, quando text, quem text, email text, acao text,
  unidade text, ano integer, mes integer, cenario text, detalhe text
);
"""

# Regras trabalhistas (EC 141/2026, Portaria MTE 2.041/2026, CLT). Parâmetros: o DP valida e ajusta.
REGRAS = {
    "folgas_semana": 2,            # repousos de 24h por semana (seg a dom)
    "folgas_dias": [0, 1, 2, 3, 4, 5, 6],  # dias em que essas folgas têm de cair (0 = segunda)
    "max_dias_seguidos": 6,
    "max_folgas_seguidas": 2,      # regra da casa (24/12/2026), não da lei
    "domingo_a_cada": 3,           # folga no domingo ao menos 1 vez a cada N semanas (Lei 10.101, art. 6º)
    "domingo_mulher_a_cada": 2,    # CLT art. 386 (sexo vazio = regra das mulheres, a mais rígida)
    "horas_semana_max": 42,        # transição, até 15/12/2027
    "horas_semana_max_final": 40,  # a partir de 16/12/2027 (ou antes, com a opção "montar em 40h")
    "horas_dia_max": 8.4,          # 8h24 autorizadas pela liminar do STF até 15/12/2027
    "horas_dia_max_final": 8,
    "interjornada_h": 11,          # CLT art. 66
    "intervalo_min_acima_6h": 60,  # CLT art. 71; menos que isso só com norma coletiva
    # Preferências (Configurações → Preferências): como o motor monta, sem relação com a lei.
    "margem_demanda": 0,           # % somado ao movimento previsto antes de calcular as pessoas
    "evitar_pico": 1,              # folga nesses dias: 0 = não evita, 1 = evita, 2 = evita muito
    "evitar_feriado": 1,
    "evitar_fds": 1,
    "equilibrar_fds": True,        # dividir por igual as folgas de fim de semana no setor
    "pedido_folga": 1,             # 0 = só se sobrar gente, 1 = normal, 2 = quase sempre
    "jornada_40": False,           # montar em 40h/8h antes de 16/12/2027
    "entrada_12x36": "11:30",      # sugestão ao marcar 12x36 no Cenário
    "intervalo_12x36": 60,
}
# Faixa aceita em cada número; o que não está aqui é sim/não, hora ou lista de dias.
FAIXAS = {
    "folgas_semana": (0, 6), "max_dias_seguidos": (1, 14), "max_folgas_seguidas": (1, 14), "domingo_a_cada": (1, 8),
    "domingo_mulher_a_cada": (1, 8), "horas_semana_max": (1, 60), "horas_semana_max_final": (1, 60), "horas_dia_max": (1, 12),
    "horas_dia_max_final": (1, 12), "interjornada_h": (0, 24), "intervalo_min_acima_6h": (0, 180), "margem_demanda": (-50, 100),
    "evitar_pico": (0, 2), "evitar_feriado": (0, 2), "evitar_fds": (0, 2), "pedido_folga": (0, 2), "intervalo_12x36": (0, 180),
}
DECIMAIS = {"horas_semana_max", "horas_semana_max_final", "horas_dia_max", "horas_dia_max_final", "interjornada_h"}
JORNADA_FINAL_DESDE = dt.date(2027, 12, 16)  # EC 141/2026: fim da transição de 42h para 40h


def conectar():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.executescript(ESQUEMA)
    # Colunas acrescentadas depois (autoria): bancos antigos ganham a coluna na primeira conexão.
    for tabela, coluna in (("simulacao", "criada_por"), ("simulacao", "aprovada_por"), ("simulacao", "aprovada_em"), ("indisponibilidade", "lancado_por")):
        if coluna not in {r[1] for r in con.execute(f"pragma table_info({tabela})")}:
            con.execute(f"alter table {tabela} add column {coluna} text")
    if "ativa" not in {r[1] for r in con.execute("pragma table_info(unidade)")}:
        con.execute("alter table unidade add column ativa integer default 1")
    return con


def normaliza(txt):
    return unicodedata.normalize("NFKD", str(txt)).encode("ascii", "ignore").decode().lower().strip()


# ------------------------------------------------------------------ configuração
def config(chave, padrao=None):
    with conectar() as con:
        r = con.execute("select valor from config where chave=?", (chave,)).fetchone()
    return json.loads(r["valor"]) if r else padrao


def salvar_config(chave, valor):
    with conectar() as con:
        con.execute("insert or replace into config values (?, ?)", (chave, json.dumps(valor, ensure_ascii=False)))


def regras(unidade=None):
    """Regras e preferências: o padrão de todas as lojas e, por cima, só o que a unidade tem de diferente."""
    return {**REGRAS, **config("regras", {}), **(regras_loja(unidade) if unidade else {})}


def regras_loja(unidade):
    return config(f"regras:{unidade}", {})


def faixa_dias(dias):
    """[0, 1, 2, 3] → "seg a qui"; [0, 2] → "seg e qua"."""
    dias = sorted(dias)
    if len(dias) > 2 and dias[-1] - dias[0] == len(dias) - 1:
        return f"{DIAS_CURTOS[dias[0]]} a {DIAS_CURTOS[dias[-1]]}"
    nomes = [DIAS_CURTOS[d] for d in dias]
    return " e ".join([", ".join(nomes[:-1]), nomes[-1]] if len(nomes) > 1 else nomes)


def _conferir_dias_de_folga(regras, modelos):
    """Os dias em que a folga pode cair têm de comportar as folgas da semana, também nas lojas com dias sem folga."""
    n, dias = regras["folgas_semana"], set(regras["folgas_dias"])
    if len(dias) < n:
        raise ValueError(f"Marque pelo menos {n} dias para as {n} folgas da semana.")
    for m in modelos:
        livres = min(len(dias - set(m["todos"]) - set(m[s])) for s in ("M", "F"))
        if livres < n:
            raise ValueError(f"No modelo {m['nome']} (Dias sem folga), sobram só {livres} dia(s) para folgar entre os dias da regra"
                             f" ({faixa_dias(dias)}); cada pessoa precisa de {n} folgas por semana.")


def _limpar_regras(novas):
    """Só chaves conhecidas, com o tipo certo e dentro da faixa."""
    out = {}
    for k, v in novas.items():
        if k not in REGRAS:
            continue
        if k == "folgas_dias":
            v = sorted({int(d) for d in v or [] if 0 <= int(d) <= 6})
        elif k == "entrada_12x36":
            if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(v)):
                raise ValueError("Horário de entrada do 12x36 inválido.")
        elif k in FAIXAS:
            lo, hi = FAIXAS[k]
            try:
                v = float(v) if k in DECIMAIS else int(v)
            except (TypeError, ValueError):
                raise ValueError("Preencha todos os números da configuração.")
            if not lo <= v <= hi:
                raise ValueError(f"Valor fora do permitido: {v:g} (aceita de {lo} a {hi}).")
        else:
            v = bool(v)
        out[k] = v
    return out


def salvar_regras(novas, unidade=None):
    """Substitui as regras gerais ou, com `unidade`, as próprias dela. Guarda só o que difere do nível de cima:
    assim uma mudança no padrão (ex.: lei nova) chega a todas as lojas que não têm valor próprio."""
    novas = _limpar_regras(novas)
    if unidade:
        if unidade not in {u["nome"] for u in unidades()}:
            raise ValueError(f"Unidade desconhecida: {unidade}.")
        acima = regras()
        _conferir_dias_de_folga({**acima, **novas}, [m for m in modelos_folga() if unidade in m["unidades"]])
    else:
        acima = REGRAS
        _conferir_dias_de_folga({**acima, **novas}, [m for m in modelos_folga() if not m["unidades"]])
        for u in unidades():  # cada loja com a própria regra por cima da nova
            _conferir_dias_de_folga({**acima, **novas, **regras_loja(u["nome"])}, [m for m in modelos_folga() if u["nome"] in m["unidades"]])
    salvar_config(f"regras:{unidade}" if unidade else "regras", {k: v for k, v in novas.items() if v != acima[k]})


def salvar_produtividade(valores, unidade=None):
    """Movimento por pessoa por dia em cada setor. Vazio = segue o padrão (na unidade) ou só o mínimo (no geral)."""
    limpos = {}
    for s, v in valores.items():
        if v in (None, ""):
            continue
        if not 0 < float(v) <= 1000:
            raise ValueError(f"Produtividade de {s}: use um número acima de zero, até 1000.")
        limpos[s] = float(v)
    if unidade and unidade not in {u["nome"] for u in unidades()}:
        raise ValueError(f"Unidade desconhecida: {unidade}.")
    salvar_config(f"produtividade:{unidade}" if unidade else "produtividade", limpos)


def _semana(v):
    """Mínimo de um setor como lista de 7 (seg a dom). Aceita o formato antigo (um número para todos os dias)."""
    return list(v) if isinstance(v, list) else [v] * 7


def minimos_geral():
    """Mínimo de pessoas por setor e dia da semana que vale para todas as unidades."""
    return {s: _semana(v) for s, v in config("minimo_geral", {}).items()}


def minimos_loja(unidade):
    """Só o que a unidade sobrescreve: {setor: [7 valores ou None = usa o geral]}."""
    return {s: _semana(v) for s, v in config(f"minimo:{unidade}", {}).items()}


def minimos(unidade):
    """Mínimo efetivo da unidade: {setor: [seg..dom]}; a unidade sobrescreve o geral dia a dia."""
    out = minimos_geral()
    for s, v in minimos_loja(unidade).items():
        g = out.get(s, [0] * 7)
        out[s] = [g[k] if x is None else x for k, x in enumerate(v)]
    return out


# ------------------------------------------------------------------ turnos
def ler_turno(texto):
    """'Seg-qui 08:00-18:00, sex 08:00-17:00, folga domingo' → {0: (08:00, 18:00), ..., 4: (08:00, 17:00)}."""
    dias = {}
    for parte in texto.split(","):
        m = re.search(r"([a-zá]{3})(?:\s*-\s*([a-zá]{3}))?\s+(\d\d:\d\d)\s*-\s*(\d\d:\d\d)", normaliza(parte))
        if not m:
            continue
        i = DIAS_CURTOS.index(m[1])
        f = DIAS_CURTOS.index(m[2]) if m[2] else i
        for d in range(i, f + 1):
            dias[str(d)] = [m[3], m[4]]
    return dias


def horas(entrada, saida, intervalo_min=0):
    """Horas trabalhadas num dia (turno que passa da meia-noite conta inteiro)."""
    h = lambda t: int(t[:2]) + int(t[3:]) / 60
    dur = (h(saida) - h(entrada)) % 24
    return dur - intervalo_min / 60


def horas_computadas(entrada, saida, intervalo_min=0):
    """Horas para a jornada legal: a hora noturna (22h–5h) vale 52min30s, ou seja, conta × 8/7 (CLT art. 73 §1º).
    Ex.: 15:40–00:14 com 30 min = 8h04 de relógio e 8h23 computadas (41h56 em 5 dias, como no cálculo do DP)."""
    return horas(entrada, saida, intervalo_min) + horas_noturnas(entrada, saida) * (8 / 7 - 1)


def horas_noturnas(entrada, saida):
    """Horas de relógio entre 22h e 5h (base do adicional noturno)."""
    h = lambda t: int(t[:2]) * 60 + int(t[3:])
    ini, fim = h(entrada), h(saida)
    fim += 1440 if fim <= ini else 0
    return sum(max(0, min(fim, b) - max(ini, a)) for a, b in [(-120, 300), (1320, 1740), (2760, 3180)]) / 60


def turnos():
    with conectar() as con:
        return {r["nome"]: {**dict(r), "dias": json.loads(r["dias"])} for r in con.execute("select * from turno")}


ATIVO = "(demissao is null or demissao='')"


# ------------------------------------------------------------------ unidades
def unidades():
    with conectar() as con:
        us = [dict(r) for r in con.execute("select * from unidade order by ativa desc, tipo, nome")]
        n = dict(con.execute(f"select unidade, count(*) from colaborador where {ATIVO} group by unidade").fetchall())
        com_movimento = {r[0] for r in con.execute("select distinct unidade from movimento")}
    for u in us:
        u["colaboradores"] = n.get(u["nome"], 0)
        u["tem_movimento"] = u["nome"] in com_movimento
        u["folga_fixa"] = config(f"folga_fixa:{u['nome']}", [])
    return us


def pendencias():
    """O que falta no cadastro e muda a escala. Corrige-se na planilha de pessoas e importa-se de novo."""
    regras = [("sem unidade", "Fica fora de todas as escalas.", "coalesce(unidade,'')=''"),
              ("sem setor", "Não entra nos mínimos nem na cobertura.", "coalesce(unidade,'')<>'' and coalesce(setor,'')=''"),
              ("sem sexo", "Recebe a regra de domingo das mulheres (folga a cada 2 semanas).", "coalesce(sexo,'')=''"),
              ("sem turno", "Fica fora da escala até ter um turno.", "coalesce(turno,'')='' or turno not in (select nome from turno)")]
    with conectar() as con:
        return [{"problema": p, "efeito": e, "pessoas": [dict(r) for r in con.execute(
            f"select id, nome, unidade, setor from colaborador where {ATIVO} and ({cond}) order by unidade, nome")]}
            for p, e, cond in regras]


def sem_expediente(d, calendario_fecha):
    """Unidades sem expediente na data. O que foi marcado no simulador (`config expediente`, {data: [unidades]})
    substitui o padrão do calendário, em que `loja_fecha` fecha as unidades do tipo loja."""
    marcado = config("expediente", {}).get(d.isoformat())
    if marcado is not None:
        return set(marcado)
    return {u["nome"] for u in unidades() if u["tipo"] == "loja"} if calendario_fecha else set()


def salvar_expediente(dias):
    """{data: [unidades sem expediente]} ou {data: None} para voltar ao padrão do calendário. As outras datas não mudam."""
    existentes, atual = {u["nome"] for u in unidades()}, config("expediente", {})
    for iso, us in dias.items():
        iso = dt.date.fromisoformat(iso).isoformat()  # ValueError se a data for inválida
        if us is None:
            atual.pop(iso, None)
        else:
            if set(us) - existentes:
                raise ValueError(f"Unidade desconhecida: {', '.join(sorted(set(us) - existentes))}.")
            atual[iso] = sorted(set(us))
    salvar_config("expediente", dict(sorted(atual.items())))


def aplicar_folga_fixa(turno, folga_fixa):
    """Folga fixa da unidade (ex.: escritório folga sábado e domingo; 0 = segunda): tira esses dias do turno e o
    torna de dias fixos. Vale por cima do turno."""
    if not folga_fixa:
        return turno
    return {**turno, "ciclico": False, "dias": {k: v for k, v in turno["dias"].items() if int(k) not in folga_fixa}}


def modelos_folga():
    """Modelos de "dias sem folga": [{nome, todos, M, F, unidades}], dias 0 = segunda. Cada loja usa no máximo um."""
    return config("modelos_folga", [])


def modelo_folga(unidade):
    return next((m for m in modelos_folga() if unidade in m["unidades"]), None)


def sem_folga(modelo, sexo):
    """Dias da semana em que a pessoa não deve folgar. Sexo vazio segue as mulheres, como na regra do domingo."""
    return set(modelo["todos"]) | set(modelo["M" if sexo == "M" else "F"]) if modelo else set()


def salvar_modelos_folga(modelos):
    nomes, usadas, existentes, limpos = set(), set(), {u["nome"] for u in unidades()}, []
    for m in modelos:
        nome = (m.get("nome") or "").strip()
        if not nome:
            raise ValueError("Dê um nome ao modelo.")
        if nome.lower() in nomes:
            raise ValueError(f"Já existe um modelo chamado {nome}.")
        nomes.add(nome.lower())
        dias = {k: sorted({int(d) for d in m.get(k) or [] if 0 <= int(d) <= 6}) for k in ("todos", "M", "F")}
        if not any(dias.values()):
            raise ValueError("Marque pelo menos um dia sem folga.")
        lojas = [u for u in dict.fromkeys(m.get("unidades") or []) if u in existentes]
        for u in lojas or [None]:
            _conferir_dias_de_folga(regras(u), [{"nome": nome, **dias}])
        if usadas & set(lojas):
            raise ValueError(f"{', '.join(sorted(usadas & set(lojas)))} já usa outro modelo.")
        usadas |= set(lojas)
        limpos.append({"nome": nome, **dias, "unidades": lojas})
    salvar_config("modelos_folga", limpos)


def atualizar_unidade(nome, **campos):
    if "folga_fixa" in campos:
        salvar_config(f"folga_fixa:{nome}", sorted({int(d) for d in campos.pop("folga_fixa") or [] if 0 <= int(d) <= 6}))
    permitidos = {"tipo", "referencia", "fator_referencia", "ativa"}
    campos = {k: v for k, v in campos.items() if k in permitidos}
    if not campos:
        return
    if "ativa" in campos:
        campos["ativa"] = int(bool(campos["ativa"]))
        if not campos["ativa"] and not any(u["ativa"] and u["nome"] != nome for u in unidades()):
            raise ValueError("É preciso manter pelo menos uma unidade ativa.")
    with conectar() as con:
        con.execute(f"update unidade set {', '.join(f'{k}=?' for k in campos)} where nome=?", [*campos.values(), nome])


# ------------------------------------------------------------------ planilhas (.xlsx ou .csv)
def ler_planilha(conteudo, arquivo, obrigatorias):
    """Linhas da planilha como [{coluna: valor}], com o nome das colunas sem acento e em minúsculas."""
    if arquivo.lower().endswith(".xlsx"):
        import openpyxl
        try:
            brutas = list(openpyxl.load_workbook(io.BytesIO(conteudo), data_only=True, read_only=True).worksheets[0].iter_rows(values_only=True))
        except Exception:
            raise ValueError("O arquivo não é uma planilha .xlsx válida.")
    else:
        try:
            texto = conteudo.decode("utf-8-sig")
        except UnicodeDecodeError:
            texto = conteudo.decode("cp1252", "replace")  # CSV salvo pelo Excel no Windows
        cabecalho = texto.split("\n", 1)[0]
        brutas = list(csv.reader(io.StringIO(texto), delimiter=";" if ";" in cabecalho else ","))
    colunas = [normaliza(c or "") for c in brutas[0]] if brutas else []
    if faltam := [c for c in obrigatorias if c not in colunas]:
        raise ValueError(f"Faltam as colunas: {', '.join(faltam)}.")
    linhas = [(n, dict(zip(colunas, r))) for n, r in enumerate(brutas[1:], 2) if any(v not in (None, "") for v in r)]
    if not linhas:
        raise ValueError("A planilha não tem nenhuma linha preenchida.")
    return linhas


def _texto(v):
    if isinstance(v, float) and v.is_integer():
        v = int(v)  # o Excel guarda a matrícula 101 como 101.0
    return " ".join(str("" if v is None else v).split())


def _data(v):
    """Data ISO a partir de célula de data, 31/12/2026 ou 2026-12-31. Vazio = None."""
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    v = _texto(v)
    if not v:
        return None
    for formato in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return dt.datetime.strptime(v, formato).date().isoformat()
        except ValueError:
            pass
    raise ValueError(f"data inválida: {v} (use dia/mês/ano)")


def _numero(v):
    """Aceita 1234.5, 1.234,50 e 1234,5. Vazio = None."""
    if v is None or isinstance(v, (int, float)):
        n = v
    else:
        v = v.replace("R$", "").strip()
        try:
            n = float(v.replace(".", "").replace(",", ".") if "," in v else v) if v else None
        except ValueError:
            raise ValueError(f"número inválido: {v}")
    if n is not None and not 0 <= n < 1e12:  # recusa também NaN
        raise ValueError(f"número inválido: {v}")
    return n


def _registrar_unidades(con, nomes):
    con.executemany("insert or ignore into unidade (nome) values (?)", [(n,) for n in sorted(nomes)])


def importar_pessoas(conteudo, arquivo):
    """Substitui o cadastro pela planilha: quem não está nela sai das escalas novas.

    Colunas: nome, unidade, setor, turno; opcionais: matricula, cargo, sexo (F/M), admissao, intervalo (minutos, padrão 60).
    turno: dias e horário, ex.: "Seg-sex 08:00-17:00, sáb 08:00-12:00". Com os 7 dias, o sistema escolhe as folgas.
    Tudo é conferido antes de gravar: com erro, o cadastro anterior fica como estava.
    """
    pessoas, turnos_novos, erros = {}, {}, []
    for n, r in ler_planilha(conteudo, arquivo, ("nome", "unidade", "setor", "turno")):
        try:
            nome, unidade, setor, turno = (_texto(r[c]) for c in ("nome", "unidade", "setor", "turno"))
            if not nome or not unidade:
                raise ValueError("preencha nome e unidade")
            admissao, sexo = _data(r.get("admissao")), _texto(r.get("sexo")).upper()[:1]
            if sexo not in ("", "F", "M"):
                raise ValueError("sexo deve ser F, M ou vazio")
            intervalo = _numero(r.get("intervalo"))
            intervalo = 60 if intervalo is None else int(intervalo)
            if turno:
                dias = ler_turno(turno)
                if not dias:
                    raise ValueError(f"turno não reconhecido: {turno} (exemplo: Seg-sex 08:00-17:00)")
                turno = turno if intervalo == 60 else f"{turno} ({intervalo} min)"
                turnos_novos[turno] = (turno, turno, json.dumps(dias), intervalo, int(len(dias) == 7))
            ident = _texto(r.get("matricula")) or f"{normaliza(nome)}|{admissao or ''}"
            if ident in pessoas:
                raise ValueError(f"{nome} está repetido: use a coluna matricula para diferenciar")
            pessoas[ident] = (ident, nome, unidade, None, _texto(r.get("cargo")) or None, setor or None, sexo or None, turno or None,
                              admissao, None, "planilha", dt.datetime.now().isoformat(timespec="seconds"))
        except ValueError as e:
            erros.append(f"linha {n}: {e}")
    if erros:
        raise ValueError("Nada foi importado. " + "; ".join(erros[:5]) + (f"; e mais {len(erros) - 5}" if len(erros) > 5 else "") + ".")
    with conectar() as con:
        con.execute("delete from colaborador")
        con.executemany("insert or replace into turno values (?,?,?,?,?)", turnos_novos.values())
        con.executemany("insert into colaborador values (?,?,?,?,?,?,?,?,?,?,?,?)", pessoas.values())
        _registrar_unidades(con, {p[2] for p in pessoas.values()})
    return len(pessoas)


def importar_movimento(conteudo, arquivo):
    """Movimento por dia: data, unidade, quantidade e, opcional, valor (R$). Datas já importadas são substituídas."""
    dias, erros = {}, []
    for n, r in ler_planilha(conteudo, arquivo, ("data", "unidade", "quantidade")):
        try:
            data, unidade, qtd = _data(r["data"]), _texto(r["unidade"]), _numero(r["quantidade"])
            if not data or not unidade or qtd is None:
                raise ValueError("preencha data, unidade e quantidade")
            antes = dias.get((data, unidade), (0, None))  # várias linhas no mesmo dia (ex.: por canal) são somadas
            valor = _numero(r.get("valor"))
            dias[data, unidade] = (antes[0] + qtd, antes[1] if valor is None else (antes[1] or 0) + valor)
        except ValueError as e:
            erros.append(f"linha {n}: {e}")
    existentes = {u["nome"] for u in unidades()}
    if fora := sorted({u for _, u in dias} - existentes):
        erros.append(f"unidade fora do cadastro: {', '.join(fora[:5])} (importe as pessoas primeiro)")
    if erros:
        raise ValueError("Nada foi importado. " + "; ".join(erros[:5]) + (f"; e mais {len(erros) - 5}" if len(erros) > 5 else "") + ".")
    with conectar() as con:
        con.executemany("insert or replace into movimento values (?,?,?,?)", [(d, u, q, v) for (d, u), (q, v) in dias.items()])
    return len(dias)


def movimento():
    with conectar() as con:
        return [tuple(r) for r in con.execute("select data, unidade, quantidade, valor from movimento order by data, unidade")]


# ------------------------------------------------------------------ colaboradores
def colaboradores(unidade=None):
    sql, args = f"select * from colaborador where {ATIVO}", []
    if unidade:
        sql, args = sql + " and unidade=?", [unidade]
    with conectar() as con:
        return [dict(r) for r in con.execute(sql + " order by setor, nome", args)]


def indisponibilidades(inicio, fim):
    with conectar() as con:
        return [dict(r) for r in con.execute(
            "select * from indisponibilidade where inicio<=? and fim>=? and fonte<>'pedido'", (str(fim), str(inicio)))]


def pedidos_folga(inicio, fim):
    with conectar() as con:
        return [dict(r) for r in con.execute(
            "select * from indisponibilidade where inicio<=? and fim>=? and fonte='pedido'", (str(fim), str(inicio)))]


# Pedido de folga: preferência, não ausência. O motor tenta dar a folga (custo), mas cede se o setor ficar descoberto.
PEDIDO = "Pedido de folga"

# Férias e afastamentos lançados na tela da escala.
TIPOS_MANUAIS = ["Férias", "Atestado", "Afastamento", "Licença", "Folga combinada", "Outro", PEDIDO]


def listar_indisponibilidades(unidade=None, desde=None):
    sql = ("select i.id, i.colaborador, c.nome, c.unidade, c.setor, i.inicio, i.fim, i.tipo, i.fonte, i.lancado_por "
           "from indisponibilidade i join colaborador c on c.id=i.colaborador where i.fim>=?")
    args = [str(desde or "0000-00-00")]
    if unidade:
        sql, args = sql + " and c.unidade=?", args + [unidade]
    with conectar() as con:
        return [dict(r) for r in con.execute(sql + " order by i.inicio, c.nome", args)]


def adicionar_indisponibilidade(colaborador, inicio, fim, tipo, por=None):
    inicio, fim = str(dt.date.fromisoformat(str(inicio))), str(dt.date.fromisoformat(str(fim)))
    if fim < inicio:
        raise ValueError("O fim vem antes do início.")
    if tipo not in TIPOS_MANUAIS:
        raise ValueError(f"Tipo inválido: {tipo}.")
    with conectar() as con:
        if not con.execute("select 1 from colaborador where id=?", (colaborador,)).fetchone():
            raise ValueError("Colaborador não encontrado no cadastro.")
        cur = con.execute("insert into indisponibilidade (colaborador, inicio, fim, tipo, fonte, lancado_por) values (?,?,?,?,?,?)",
                          (colaborador, inicio, fim, tipo, "pedido" if tipo == PEDIDO else "manual", por))
        return cur.lastrowid


def remover_indisponibilidade(ident):
    with conectar() as con:
        return con.execute("delete from indisponibilidade where id=?", (ident,)).rowcount > 0


def situacao_cadastro():
    with conectar() as con:
        r = con.execute("select fonte, max(atualizado_em) quando, count(*) n from colaborador group by fonte "
                        "order by quando desc").fetchone()
    if not r:
        return {"fonte": None, "atualizado_em": None, "dias": None, "colaboradores": 0}
    dias = (dt.datetime.now() - dt.datetime.fromisoformat(r["quando"])).days
    return {"fonte": r["fonte"], "atualizado_em": r["quando"], "dias": dias, "colaboradores": r["n"]}


# ------------------------------------------------------------------ simulações (nunca tocam o cadastro)
def registrar(con, por, acao, unidade, ano, mes, cenario=None, detalhe=None):
    """Linha da auditoria, na mesma transação da ação. `por` é o usuário da sessão ({nome, email}); None = o próprio sistema."""
    por = por or {"nome": "Sistema", "email": None}
    con.execute("insert into auditoria (quando, quem, email, acao, unidade, ano, mes, cenario, detalhe) values (?,?,?,?,?,?,?,?,?)",
                (dt.datetime.now().isoformat(timespec="seconds"), por["nome"], por["email"], acao, unidade, ano, mes, cenario, detalhe))


def registrar_geracao(por, unidade, ano, mes):
    with conectar() as con:
        registrar(con, por, "gerou", unidade, ano, mes)


def auditoria(unidade, ano, mes):
    with conectar() as con:
        return [dict(r) for r in con.execute("select quando, quem, email, acao, cenario, detalhe from auditoria"
                                             " where unidade=? and ano=? and mes=? order by id desc", (unidade, ano, mes))]


def salvar_simulacao(nome, unidade, ano, mes, dados, por=None, detalhe=None):
    origem = (dados.get("cenario") or {}).get("origem")
    if origem and not detalhe:
        detalhe = f"réplica de {origem['unidade']}"
    with conectar() as con:
        registrar(con, por, "salvou", unidade, ano, mes, nome, detalhe)
        return con.execute("insert into simulacao (nome, unidade, ano, mes, criada_em, criada_por, dados) values (?,?,?,?,?,?,?)",
                           (nome, unidade, ano, mes, dt.datetime.now().isoformat(timespec="seconds"), por and por["nome"],
                            json.dumps(dados, ensure_ascii=False))).lastrowid


def simulacoes(unidade=None):
    with conectar() as con:
        sql = "select id, nome, unidade, ano, mes, criada_em, criada_por, aprovada_em, aprovada_por, base, json_extract(dados, '$.cenario') as cenario from simulacao"
        return [{**dict(r), "cenario": json.loads(r["cenario"]) if r["cenario"] else None} for r in con.execute(sql + (" where unidade=?" if unidade else "") + " order by criada_em desc",
                                             [unidade] if unidade else [])]


def simulacao(ident):
    with conectar() as con:
        r = con.execute("select * from simulacao where id=?", (ident,)).fetchone()
    return {**dict(r), "dados": json.loads(r["dados"])} if r else None


def excluir_simulacao(ident, por=None):
    s = simulacao(ident)
    with conectar() as con:
        registrar(con, por, "excluiu", s["unidade"], s["ano"], s["mes"], s["nome"], "era a escala aprovada" if s["base"] else None)
        con.execute("delete from simulacao where id=?", (ident,))


def marcar_base(ident, por=None):
    """A simulação base de um mês é a que vale para a continuidade do mês seguinte."""
    s = simulacao(ident)
    antes = escala_base(s["unidade"], s["ano"], s["mes"])
    with conectar() as con:
        registrar(con, por, "aprovou", s["unidade"], s["ano"], s["mes"], s["nome"],
                  f"no lugar de “{antes['nome']}”" if antes and antes["id"] != ident else None)
        con.execute("update simulacao set base=0 where unidade=? and ano=? and mes=?", (s["unidade"], s["ano"], s["mes"]))
        con.execute("update simulacao set base=1, aprovada_por=?, aprovada_em=? where id=?",
                    (por and por["nome"], dt.datetime.now().isoformat(timespec="seconds"), ident))


def escala_base(unidade, ano, mes):
    """Escala adotada como base do mês (para emendar o mês seguinte), ou None."""
    with conectar() as con:
        r = con.execute("select id from simulacao where unidade=? and ano=? and mes=? and base=1", (unidade, ano, mes)).fetchone()
    return simulacao(r["id"]) if r else None


def importar_escala_xlsx(arquivo, nome="Escala do DP (planilha)", por=None):
    """Lê a aba de calendário de uma planilha de escala do DP (linha com 'Colaborador' e 'Local' seguida de
    colunas de datas; F ou S = folga, FER = fechado, vazio = trabalha) e salva uma simulação por unidade,
    marcada como base do mês, para emendar o mês seguinte. O cadastro não muda.
    Devolve {unidade: pessoas casadas} e os nomes que não existem no cadastro."""
    import openpyxl
    wb = openpyxl.load_workbook(arquivo, data_only=True, read_only=True)
    for ws in wb.worksheets:
        linhas = list(ws.iter_rows(values_only=True))
        cab = next((i for i, r in enumerate(linhas) if r and str(r[0]).strip() == "Colaborador"
                    and any(isinstance(c, dt.datetime) for c in r)), None)
        if cab is not None:
            break
    else:
        raise ValueError("Não achei a aba de calendário (linha 'Colaborador' com colunas de datas).")
    cols = [(j, c.date()) for j, c in enumerate(linhas[cab]) if isinstance(c, dt.datetime)]
    meses = {(d.year, d.month) for _, d in cols}
    if len(meses) != 1:
        raise ValueError("A planilha deve ter datas de um mês só.")
    ano, mes = meses.pop()
    pessoas = {(normaliza(c["nome"]), c["unidade"]): c["id"] for c in colaboradores()}
    por_nome = {}
    for (n, _), pid in pessoas.items():
        por_nome.setdefault(n, []).append(pid)
    celulas, sem_cadastro = {}, []
    for r in linhas[cab + 1:]:
        if not r or not r[0] or not r[1]:
            continue
        nome_p, local = str(r[0]).strip(), str(r[1]).strip()
        if local not in {u["nome"] for u in unidades()}:
            continue  # linhas de resumo/contagem
        pid = pessoas.get((normaliza(nome_p), local)) or (por_nome.get(normaliza(nome_p)) or [None])[0]
        if not pid:
            sem_cadastro.append(nome_p)
            continue
        estado = lambda v: "F" if str(v or "").strip().upper() in ("F", "S") else ("L" if str(v or "").strip().upper() == "FER" else "T")
        celulas.setdefault(local, {})[pid] = {d.isoformat(): estado(r[j]) for j, d in cols}
    resultado = {}
    for local, cel in celulas.items():
        ident = salvar_simulacao(f"{nome} — {mes:02d}/{ano}", local, ano, mes,
                                 {"cenario": {"contratacoes": [], "remanejamentos": [], "minimos": {}, "indisponiveis": [], "travados": {}}, "celulas": cel, "resumo": {"pessoas": len(cel)}, "origem": "planilha"},
                                 por, "importada da planilha do DP")
        marcar_base(ident, por)
        resultado[local] = len(cel)
    return {"ano": ano, "mes": mes, "unidades": resultado, "sem_cadastro": sem_cadastro}
