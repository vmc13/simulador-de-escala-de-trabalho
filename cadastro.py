"""Cadastro (unidades, turnos, colaboradores, indisponibilidades), configurações e simulações salvas.

As pessoas vêm da planilha (Importar planilhas) ou da tela Pessoas. Simulações ficam numa tabela à parte e nunca alteram o cadastro.
"""
import collections
import contextlib
import contextvars
import csv
import datetime as dt
import functools
import io
import json
import os
import re
import sqlite3
import unicodedata
import uuid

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
  ativa integer default 1,        -- 0 = fechada ou ainda não aberta: some das telas, mas os dados ficam
  codigo text, razao_social text, cnpj text, cidade text   -- identificação, só para achar a unidade
);
create table if not exists turno (
  nome text primary key, descricao text,
  dias text,                      -- json {"0": ["15:40", "23:30"], ...}; 0 = segunda
  intervalo_min integer,
  ciclico integer,                -- 1 = o simulador escolhe as folgas; 0 = dias fixos do turno ou ciclo
  regime text,                    -- tipo de escala (4x3, 12x36, 4x2...); vazio = segue as folgas por semana da regra
  rodizio text                    -- json {horarios: [[entrada, saida]...], semanas: n}: troca de horário a cada n semanas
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
    # Preferências (tela Preferências): como o motor monta, sem relação com a lei.
    "margem_demanda": 0,           # % somado ao movimento previsto antes de calcular as pessoas
    "evitar_pico": 1,              # folga nesses dias: 0 = não evita, 1 = evita, 2 = evita muito
    "evitar_feriado": 1,
    "evitar_fds": 1,
    "equilibrar_fds": True,        # dividir por igual as folgas de fim de semana no setor
    "pedido_folga": 1,             # 0 = só se sobrar gente, 1 = normal, 2 = quase sempre
    "jornada_40": False,           # montar em 40h/8h antes de 16/12/2027
    "entrada_12x36": "11:30",      # sugestão ao marcar 12x36 nos Ajustes do mês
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


class EntradaInvalida(ValueError):
    """Dado que veio errado de fora: em qualquer rota vira 400 com esta mensagem (erros.py)."""


def dia(iso):
    try:
        return dt.date.fromisoformat(str(iso)[:10])
    except ValueError:
        raise EntradaInvalida(f"Data inválida: {str(iso)[:20] or 'vazia'}.") from None


DADOS_UNIDADE = {"codigo": 20, "razao_social": 120, "cnpj": 18, "cidade": 80}  # campo: tamanho máximo


_prontos = set()  # bancos já conferidos neste processo: criar tabelas e colunas a cada leitura custava a maior parte do tempo


def conectar():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    banco = (str(DB), os.stat(DB).st_ino)  # arquivo trocado (backup restaurado) é conferido de novo
    if banco in _prontos:
        return con
    con.executescript(ESQUEMA)
    # Colunas acrescentadas depois (autoria): bancos antigos ganham a coluna na primeira conexão.
    for tabela, coluna in (("simulacao", "criada_por"), ("simulacao", "aprovada_por"), ("simulacao", "aprovada_em"), ("indisponibilidade", "lancado_por")):
        if coluna not in {r[1] for r in con.execute(f"pragma table_info({tabela})")}:
            con.execute(f"alter table {tabela} add column {coluna} text")
    if "ativa" not in {r[1] for r in con.execute("pragma table_info(unidade)")}:
        con.execute("alter table unidade add column ativa integer default 1")
    for coluna in DADOS_UNIDADE:
        if coluna not in {r[1] for r in con.execute("pragma table_info(unidade)")}:
            con.execute(f"alter table unidade add column {coluna} text")
    for coluna in ("regime", "rodizio"):
        if coluna not in {r[1] for r in con.execute("pragma table_info(turno)")}:
            con.execute(f"alter table turno add column {coluna} text")
    con.execute("create index if not exists simulacao_mes on simulacao (unidade, ano, mes)")
    con.commit()
    _prontos.add(banco)
    return con


def normaliza(txt):
    return unicodedata.normalize("NFKD", str(txt)).encode("ascii", "ignore").decode().lower().strip()


# ------------------------------------------------------------------ configuração
_lidas = contextvars.ContextVar("lidas", default=None)


@contextlib.contextmanager
def configs_de_uma_vez():
    """Dentro dele, `config` responde de uma leitura só do banco. Para rotas que só leem e passam por todas as unidades."""
    with conectar() as con:
        marca = _lidas.set(dict(con.execute("select chave, valor from config").fetchall()))
    try:
        yield
    finally:
        _lidas.reset(marca)


def config(chave, padrao=None):
    lidas = _lidas.get()
    if lidas is not None:
        return json.loads(lidas[chave]) if chave in lidas else padrao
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


def _chaves_minimo(turno):
    """(chave do geral, começo da chave da unidade) dos mínimos do dia inteiro ou de um turno do dia (pelo id)."""
    return (f"minimo_turno:{turno}", f"minimo_turno:{turno}:") if turno else ("minimo_geral", "minimo:")


def minimos_geral(turno=None):
    """Mínimo de pessoas por setor e dia da semana que vale para todas as unidades."""
    return {s: _semana(v) for s, v in config(_chaves_minimo(turno)[0], {}).items()}


def minimos_loja(unidade, turno=None):
    """Só o que a unidade sobrescreve: {setor: [7 valores ou None = usa o geral]}."""
    return {s: _semana(v) for s, v in config(_chaves_minimo(turno)[1] + unidade, {}).items()}


def minimos(unidade, turno=None):
    """Mínimo efetivo da unidade: {setor: [seg..dom]}; a unidade sobrescreve o geral dia a dia."""
    out = minimos_geral(turno)
    for s, v in minimos_loja(unidade, turno).items():
        g = out.get(s, [0] * 7)
        out[s] = [g[k] if x is None else x for k, x in enumerate(v)]
    return out


def salvar_minimos(valores, unidade=None, turno=None):
    geral, loja = _chaves_minimo(turno)
    # na unidade, setor sem nenhum dia próprio volta a usar só o geral
    salvar_config(loja + unidade if unidade else geral, {s: v for s, v in valores.items() if not unidade or any(x is not None for x in v)})


# ------------------------------------------------------------------ turnos do dia
def turnos_dia(unidade=None):
    """Partes do dia que precisam de gente, criadas pela empresa: [{id, nome, inicio, fim}]. Vazio = o mínimo é só por dia.
    A unidade que tem os próprios não usa os gerais."""
    return (config(f"turnos_dia:{unidade}") if unidade else None) or config("turnos_dia", [])


def salvar_turnos_dia(lista, unidade=None):
    """O id não muda quando o nome muda: é ele que liga o turno aos mínimos."""
    if unidade and unidade not in {u["nome"] for u in unidades()}:
        raise ValueError(f"Unidade desconhecida: {unidade}.")
    if len(lista) > 6:
        raise ValueError("Use no máximo 6 turnos do dia.")
    limpos = []
    for t in lista:
        nome, ini, fim = _texto(t.get("nome"))[:20], t.get("inicio") or "", t.get("fim") or ""
        if not nome:
            raise ValueError("Dê um nome a cada turno.")
        if not all(re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", h) for h in (ini, fim)) or ini == fim:
            raise ValueError(f"Confira o horário do turno {nome}: o início e o fim têm de ser diferentes.")
        if normaliza(nome) in {normaliza(x["nome"]) for x in limpos}:
            raise ValueError(f"O turno {nome} está repetido.")
        ident = t.get("id") if re.fullmatch(r"[0-9a-f]{8}", t.get("id") or "") else uuid.uuid4().hex[:8]
        limpos.append({"id": ident, "nome": nome, "inicio": ini, "fim": fim})
    salvar_config(f"turnos_dia:{unidade}" if unidade else "turnos_dia", limpos)


# ------------------------------------------------------------------ turnos
_DIA, _HORA = r"(seg|ter|qua|qui|sex|sab|dom)[a-z]*(?:-feira)?", r"(\d{1,2})(?:[:h](\d{2})?)?"
_TURNO = re.compile(rf"{_DIA}(?:\s*(?:-|a|ate)\s*{_DIA})?\s*:?\s*(?:das\s+)?{_HORA}\s*(?:-|as|a|ate)\s*{_HORA}")


def ler_turno(texto):
    """'Seg-qui 08:00-18:00, sex 08:00-17:00, folga domingo' → {0: (08:00, 18:00), ..., 4: (08:00, 17:00)}.
    Aceita também 'segunda a sexta das 8h às 17h' e faixa que vira a semana ('sáb-ter'). O que não entende é erro, nunca é pulado."""
    dias = {}
    for parte in re.split(r"[,;]", texto):
        parte = " ".join(normaliza(parte.replace("–", "-")).split())
        if not parte or parte.startswith("folga"):
            continue
        m = _TURNO.fullmatch(parte)
        if not m or int(m[3]) > 23 or int(m[5]) > 23 or int(m[4] or 0) > 59 or int(m[6] or 0) > 59:
            raise ValueError(f"turno não reconhecido: {texto} (exemplo: Seg-sex 08:00-17:00)")
        i = DIAS_CURTOS.index(m[1])
        f = DIAS_CURTOS.index(m[2]) if m[2] else i
        for k in range((f - i) % 7 + 1):
            dias[str((i + k) % 7)] = [f"{int(m[3]):02d}:{m[4] or '00'}", f"{int(m[5]):02d}:{m[6] or '00'}"]
    if not dias:
        raise ValueError(f"turno não reconhecido: {texto} (exemplo: Seg-sex 08:00-17:00)")
    return dias


_TIPO = re.compile(r"\b(\d{1,2})\s*x\s*(\d{1,2})\b")


@functools.lru_cache
def tipo_escala(regime):
    """O que o nome do tipo quer dizer. Um tipo novo não precisa de código: qualquer "AxB" que caiba numa das três famílias vale.

    semana: soma 7 (5x2, 4x3): B folgas por semana, em dias que o sistema escolhe.
    plantão: em horas (12x36, 24x72): um dia de trabalho e o descanso até completar o ciclo.
    rodízio: em dias corridos (4x2, 4x4): A de trabalho e B de folga, sem olhar o dia da semana.
    """
    m = _TIPO.fullmatch(regime)
    a, b = (int(m[1]), int(m[2])) if m else (0, 0)
    if a in (12, 24) and b >= 24:
        if (a + b) % 24:
            raise ValueError(f"tipo de escala {regime} não fecha em dias inteiros (exemplos: 12x36, 24x48, 24x72)")
        return {"familia": "plantao", "trabalha": 1, "folga": (a + b) // 24 - 1, "horas": a}
    if not (1 <= a <= 14 and 1 <= b <= 14):
        raise ValueError(f"tipo de escala não reconhecido: {regime} (exemplos: 5x2, 4x3, 12x36, 4x2)")
    return {"familia": "semana" if a + b == 7 else "rodizio", "trabalha": a, "folga": b, "horas": None}


def folgas_na_pior_semana(regime):
    t = tipo_escala(regime)
    a, n = t["trabalha"], t["trabalha"] + t["folga"]
    return min(sum((k + d) % n >= a for d in range(7)) for k in range(n))


_A_CADA = re.compile(r"\s*(?:a cada (\d{1,2}) semanas?|toda semana)\s*$")


def ler_escala(texto, regras):
    """O turno como a pessoa escreve. Com '>' o horário se reveza: '06:00-14:00 > 14:00-22:00 a cada 2 semanas'."""
    partes = texto.split(">")
    e = _ler_um_horario(partes[0], regras)
    if len(partes) == 1:
        return {**e, "rodizio": None}
    if e["regime"] and tipo_escala(e["regime"])["familia"] != "semana":
        raise ValueError(f"no {e['regime']} o horário não se reveza: use um horário só")
    if len({tuple(h) for h in e["dias"].values()}) > 1:
        raise ValueError("no rodízio, use o mesmo horário em todos os dias da semana")
    fim = normaliza(partes[-1])
    m = _A_CADA.search(fim)
    semanas = int(m[1] or 1) if m else 1
    if not 1 <= semanas <= 12:
        raise ValueError("o rodízio troca a cada 1 a 12 semanas")
    partes[-1] = fim[:m.start()] if m else fim
    horarios = [next(iter(e["dias"].values())), *(ler_turno(f"seg {p.strip()}")["0"] for p in partes[1:])]
    if len(horarios) > 6:
        raise ValueError("use no máximo 6 horários no rodízio")
    return {**e, "rodizio": {"horarios": horarios, "semanas": semanas}}


def turmas(texto):
    """O mesmo rodízio começando em cada um dos horários: quem fica em turmas diferentes nunca faz o mesmo horário na mesma semana."""
    faixa = r"\d{1,2}:\d\d-\d{1,2}:\d\d"
    hs = re.findall(faixa, texto) if ">" in texto else []
    out = []
    for k in range(len(hs)):
        giro = iter(hs[k:] + hs[:k])
        out.append(re.sub(faixa, lambda _: next(giro), texto))
    return out or [texto]


def horario(turno, d):
    """[entrada, saída] da pessoa no dia, ou None se o turno não tem esse dia. O rodízio segue a semana do calendário (seg a dom),
    e não o mês: assim continua certo de um mês para o outro sem depender da escala anterior."""
    h, r = turno["dias"].get(str(d.weekday())), turno.get("rodizio")
    if not h or not r:
        return h
    return r["horarios"][(d.toordinal() - 1) // 7 // r["semanas"] % len(r["horarios"])]


def horarios_do_turno(turno):
    return (turno.get("rodizio") or {}).get("horarios") or list(turno["dias"].values())


def _ler_um_horario(texto, regras):
    """Turno com ou sem tipo: '12x36 07:00-19:00', '4x3 08:00-18:00', 'Seg-sex 08:00-17:00' → {dias, regime, ciclico}."""
    limpo = normaliza(texto)
    m = _TIPO.search(limpo)
    if not m:
        dias = ler_turno(texto)
        return {"dias": dias, "regime": None, "ciclico": len(dias) == 7}
    regime, resto = f"{int(m[1])}x{int(m[2])}", (limpo[:m.start()] + limpo[m.end():]).replace("escala", "").strip(" ,;:-")
    tipo = tipo_escala(regime)
    if tipo["familia"] != "plantao" and folgas_na_pior_semana(regime) < regras["folgas_semana"]:
        raise ValueError(f"escala {regime} não dá as {regras['folgas_semana']} folgas por semana da regra (página Folgas e domingos)")
    if not re.search(r"\d", resto):
        raise ValueError(f"escala {regime} sem horário (exemplo: {regime} {'07:00-19:00' if tipo['horas'] == 12 else '08:00-08:00' if tipo['horas'] else '08:00-17:00'})")
    dias = ler_turno(resto if re.search(r"\b(seg|ter|qua|qui|sex|sab|dom)", resto) else f"seg-dom {resto}")
    if tipo["familia"] == "semana" and len(dias) < 7:  # "5x2 seg-sex 08:00-17:00": dias fixos
        if len(dias) != tipo["trabalha"]:
            raise ValueError(f"escala {regime} são {tipo['trabalha']} dias de trabalho e o turno tem {len(dias)}")
        return {"dias": dias, "regime": None, "ciclico": False}
    if len(dias) < 7:
        raise ValueError(f"escala {regime} não usa dias da semana: informe só o horário")
    if tipo["horas"] and any(horas(*h) != tipo["horas"] for h in dias.values()):
        raise ValueError(f"no {regime} a saída é {tipo['horas']} horas depois da entrada")
    # 5x2 é o próprio padrão: sem tipo gravado, acompanha a regra da empresa.
    return {"dias": dias, "regime": None if regime == "5x2" else regime, "ciclico": tipo["familia"] == "semana"}


def folgas_da_semana(turno, regras):
    """Folgas por semana da pessoa: a regra ou, se o tipo dela dá mais (4x3), as do tipo."""
    t = tipo_escala(turno["regime"]) if turno.get("regime") else None
    return max(regras["folgas_semana"], t["folga"] if t and t["familia"] == "semana" else 0)


def horas(entrada, saida, intervalo_min=0):
    """Horas trabalhadas num dia (turno que passa da meia-noite conta inteiro)."""
    h = lambda t: int(t[:2]) + int(t[3:]) / 60
    dur = (h(saida) - h(entrada)) % 24 or 24  # entrada igual à saída = plantão de 24h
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
        return {r["nome"]: {**dict(r), "dias": json.loads(r["dias"]), "rodizio": json.loads(r["rodizio"] or "null")} for r in con.execute("select * from turno")}


ATIVO = "(demissao is null or demissao='')"


# ------------------------------------------------------------------ unidades
def unidades():
    with conectar() as con:
        us = [dict(r) for r in con.execute("select * from unidade order by ativa desc, tipo, nome")]
        n = dict(con.execute(f"select unidade, count(*) from colaborador where {ATIVO} group by unidade").fetchall())
        com_movimento = {r[0] for r in con.execute("select distinct unidade from movimento")}
    with configs_de_uma_vez():
        for u in us:
            u["colaboradores"] = n.get(u["nome"], 0)
            u["tem_movimento"] = u["nome"] in com_movimento
            u["folga_fixa"] = config(f"folga_fixa:{u['nome']}", [])
    return us


def pendencias():
    """O que falta no cadastro e muda a escala. Corrige-se em Pessoas ou importando a planilha de novo."""
    regras = [("sem unidade", "Fica fora de todas as escalas.", "coalesce(unidade,'')=''"),
              ("sem setor", "Não entra nos mínimos nem na cobertura.", "coalesce(unidade,'')<>'' and coalesce(setor,'')=''"),
              ("sem sexo", "Recebe a regra de domingo das mulheres (folga a cada 2 semanas).", "coalesce(sexo,'')=''"),
              ("sem turno", "Fica fora da escala até ter um turno.", "coalesce(turno,'')='' or turno not in (select nome from turno)")]
    with conectar() as con:
        return [{"problema": p, "efeito": e, "pessoas": [dict(r) for r in con.execute(
            f"select id, nome, unidade, setor from colaborador where {ATIVO} and ({cond}) order by unidade, nome")]}
            for p, e, cond in regras]


# ------------------------------------------------------------------ datas próprias (feriado local, inventário, festa...)
TIPOS_DATA = ("feriado_municipal", "feriado_estadual", "comercial")


def datas():
    """[{data, nome, tipo, repete (todo ano), fecha (ninguém trabalha), unidades ([] = todas)}]. As nacionais vêm de previsao.nacionais."""
    return config("datas", [])


def salvar_datas(lista):
    existentes, limpas = {u["nome"] for u in unidades()}, []
    for x in lista:
        nome = _texto(x.get("nome"))
        if not nome or x.get("tipo") not in TIPOS_DATA:
            raise ValueError("Preencha o nome e o tipo da data.")
        if fora := set(x.get("unidades") or []) - existentes:
            raise ValueError(f"Unidade desconhecida: {', '.join(sorted(fora))}.")
        limpas.append({"data": dia(x.get("data")).isoformat(), "nome": nome[:60], "tipo": x["tipo"], "repete": bool(x.get("repete")),
                       "fecha": bool(x.get("fecha")), "unidades": sorted(set(x.get("unidades") or []))})
    salvar_config("datas", sorted(limpas, key=lambda x: x["data"]))


# ------------------------------------------------------------------ personalização
APARENCIA = {"empresa": "", "cor": "azul", "logo": None, "movimento": "movimento", "usa_movimento": True, "tipos_ausencia": []}
CORES = ("azul", "petroleo", "verde", "roxo", "rosa", "vinho", "grafite")


def aparencia():
    return {**APARENCIA, **config("aparencia", {})}


def salvar_aparencia(novos):
    """Nome, logo, cor e palavras da empresa. Opção nova entra em APARENCIA e na tela Personalizar."""
    a = {**aparencia(), **{k: v for k, v in novos.items() if k in APARENCIA}}
    a["empresa"], a["movimento"] = _texto(a["empresa"])[:60], _texto(a["movimento"]).lower()[:30] or "movimento"
    a["usa_movimento"] = bool(a["usa_movimento"])
    a["tipos_ausencia"] = list(dict.fromkeys(t for x in a["tipos_ausencia"] if (t := _texto(x)[:40]) and t not in TIPOS_MANUAIS))
    if a["cor"] not in CORES:
        raise ValueError("Cor desconhecida.")
    if a["logo"] and (len(a["logo"]) > 400_000 or not re.fullmatch(r"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+", a["logo"])):
        raise ValueError("Use um logo em PNG, JPG ou WEBP de até 300 KB.")
    salvar_config("aparencia", a)


def tipos_ausencia():
    return [*TIPOS_MANUAIS[:-1], *aparencia()["tipos_ausencia"], PEDIDO]


def salvar_expediente(dias):
    """{data: [unidades sem expediente]} ou {data: None} para voltar ao padrão do calendário. As outras datas não mudam."""
    existentes, atual = {u["nome"] for u in unidades()}, config("expediente", {})
    for iso, us in dias.items():
        iso = dia(iso).isoformat()
        if us is None:
            atual.pop(iso, None)
        else:
            if set(us) - existentes:
                raise ValueError(f"Unidade desconhecida: {', '.join(sorted(set(us) - existentes))}.")
            atual[iso] = sorted(set(us))
    salvar_config("expediente", dict(sorted(atual.items())))


def aplicar_folga_fixa(turno, folga_fixa, folgas):
    """Dias em que a unidade não abre (ex.: escritório, sábado e domingo; 0 = segunda): saem do turno. Se eles já dão as
    `folgas` da semana, o turno vira de dias fixos; se faltam folgas (fecha só no domingo), o sistema escolhe as outras."""
    if not folga_fixa:
        return turno
    return {**turno, "ciclico": turno["ciclico"] and len(folga_fixa) < folgas, "dias": {k: v for k, v in turno["dias"].items() if int(k) not in folga_fixa}}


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


def cnpj(v):
    """CNPJ conferido e com pontuação; vazio = None. Aceita também o alfanumérico (letras nos 12 primeiros, desde 07/2026)."""
    c = re.sub(r"[.\-/\s]", "", _texto(v)).upper()
    if not c:
        return None
    if c.isdigit():
        c = c.zfill(14)  # o Excel come os zeros da frente
    certo = re.fullmatch(r"[0-9A-Z]{12}[0-9]{2}", c) and len(set(c)) > 1
    for n in (12, 13) if certo else ():
        resto = sum((ord(x) - 48) * (2 + i % 8) for i, x in enumerate(reversed(c[:n]))) % 11
        certo = certo and int(c[n]) == (0 if resto < 2 else 11 - resto)
    if not certo:
        raise ValueError(f"CNPJ inválido: {_texto(v)}. Confira os números")
    return f"{c[:2]}.{c[2:5]}.{c[5:8]}/{c[8:12]}-{c[12:]}"


def _dados_unidade(campos):
    """Só os campos de identificação que vieram, limpos e conferidos."""
    limpos = {k: cnpj(campos[k]) if k == "cnpj" else _texto(campos[k]) or None for k in DADOS_UNIDADE if k in campos}
    for k, v in limpos.items():
        if v and len(v) > DADOS_UNIDADE[k]:
            raise ValueError(f"{k.replace('_', ' ')}: use até {DADOS_UNIDADE[k]} letras")
    return limpos


def _codigos_repetidos(por_unidade):
    """{unidade: código} → mensagem do primeiro código usado por duas unidades, ou None."""
    vistos = {}
    for nome, cod in por_unidade.items():
        if cod and (outro := vistos.setdefault(normaliza(cod), nome)) != nome:
            return f"o código {cod} está em duas unidades: {outro} e {nome}"


def atualizar_unidade(nome, **campos):
    if "folga_fixa" in campos:
        salvar_config(f"folga_fixa:{nome}", sorted({int(d) for d in campos.pop("folga_fixa") or [] if 0 <= int(d) <= 6}))
    dados = _dados_unidade(campos)
    if dados.get("codigo") and (rep := _codigos_repetidos({u["nome"]: u["codigo"] for u in unidades()} | {nome: dados["codigo"]})):
        raise ValueError(f"{rep[0].upper()}{rep[1:]}.")
    permitidos = {"tipo", "referencia", "fator_referencia", "ativa"}
    campos = {k: v for k, v in campos.items() if k in permitidos} | dados
    if not campos:
        return
    if "ativa" in campos:
        campos["ativa"] = int(bool(campos["ativa"]))
        if not campos["ativa"] and not any(u["ativa"] and u["nome"] != nome for u in unidades()):
            raise ValueError("É preciso manter pelo menos uma unidade ativa.")
    with conectar() as con:
        con.execute(f"update unidade set {', '.join(f'{k}=?' for k in campos)} where nome=?", [*campos.values(), nome])


# ------------------------------------------------------------------ planilhas (.xlsx ou .csv)
# Campo → nomes de coluna aceitos sem a pessoa precisar indicar.
COLUNAS_PESSOAS = {
    "nome": ("nome", "nome completo", "colaborador", "funcionario", "empregado"),
    "unidade": ("unidade", "loja", "filial", "local", "posto", "estabelecimento", "empresa"),
    "setor": ("setor", "departamento", "area", "equipe", "centro de custo"),
    "turno": ("turno", "horario", "jornada", "horario de trabalho", "escala"),
    "matricula": ("matricula", "matr", "registro", "chapa", "codigo", "id"),
    "cargo": ("cargo", "funcao"), "sexo": ("sexo", "genero"),
    "admissao": ("admissao", "data de admissao", "data admissao", "dt admissao"), "intervalo": ("intervalo", "intervalo (min)", "almoco"),
}
COLUNAS_MOVIMENTO = {
    "data": ("data", "dia"), "unidade": COLUNAS_PESSOAS["unidade"],
    "quantidade": ("quantidade", "qtd", "qtde", "movimento", "pedidos", "atendimentos", "clientes", "consultas", "vendas", "total"),
    "valor": ("valor", "faturamento", "receita", "valor total"),
}

COLUNAS_UNIDADES = {
    "unidade": ("unidade", "loja", "filial", "nome fantasia", "fantasia", "local", "posto", "estabelecimento", "nome"),
    "codigo": ("codigo", "cod", "id", "id da loja", "codigo da loja", "codigo da filial", "numero"),
    "razao_social": ("razao social", "razao_social", "razao", "empresa"), "cnpj": ("cnpj", "cnpj da filial", "cpf/cnpj"),
    "cidade": ("cidade", "municipio", "cidade/uf", "localidade"),
}


def ler_planilha(conteudo, arquivo, campos, obrigatorios, mapa=None):
    """Lê .xlsx ou .csv: {colunas: [{chave, nome, exemplo}], mapa, faltam, linhas: [(nº, {campo: valor})]}.

    `campos`: um dos COLUNAS_*. `mapa` {campo: chave da coluna, "=valor" igual para todas as linhas, ou ""}: o que a pessoa
    escolheu na tela; sem ele, as colunas são reconhecidas pelo nome.
    """
    if arquivo.lower().endswith(".xlsx"):
        import openpyxl
        try:
            brutas = list(openpyxl.load_workbook(io.BytesIO(conteudo), data_only=True, read_only=True).worksheets[0].iter_rows(values_only=True))
        except Exception:
            raise ValueError("O arquivo não é uma planilha .xlsx válida. Se ele tem senha, salve uma cópia sem senha.")
    elif arquivo.lower().endswith(".xls"):
        raise ValueError("Formato antigo do Excel (.xls). Abra o arquivo e salve como .xlsx ou .csv.")
    else:
        try:
            texto = conteudo.decode("utf-8-sig")
        except UnicodeDecodeError:
            texto = conteudo.decode("cp1252", "replace")  # CSV salvo pelo Excel no Windows
        primeira = next((x for x in texto.split("\n") if x.strip()), "")
        brutas = list(csv.reader(io.StringIO(texto), delimiter=max(";\t,", key=primeira.count)))
    # Relatório exportado costuma ter título antes do cabeçalho: usa a primeira linha com 2 nomes de coluna conhecidos.
    conhecidos = {a for v in campos.values() for a in v}
    topo = next((i for i, r in enumerate(brutas[:15]) if sum(normaliza(c or "") in conhecidos for c in r) >= 2), 0)
    cab = [_texto(c) or f"Coluna {i + 1}" for i, c in enumerate(brutas[topo])] if brutas else []
    chaves = [normaliza(c) for c in cab]
    corpo = [(n, r) for n, r in enumerate(brutas[topo + 1:], topo + 2) if any(v not in (None, "") for v in r)]
    if not corpo:
        raise ValueError("A planilha não tem nenhuma linha preenchida.")
    if mapa is None:
        mapa = {}
        for campo, nomes in campos.items():
            mapa[campo] = next((a for a in nomes if a in chaves and a not in mapa.values()), "")
    else:
        mapa = {c: (v if (v := str(mapa.get(c) or "")).startswith("=") or v in chaves else "") for c in campos}
    colunas = [{"chave": k, "nome": c, "exemplo": next((_texto(r[i]) for _, r in corpo[:20] if i < len(r) and _texto(r[i])), "")}
               for i, (k, c) in enumerate(zip(chaves, cab))]
    linhas = []
    for n, r in corpo:
        celulas = dict(zip(chaves, r))
        linhas.append((n, {c: v[1:] if v.startswith("=") else celulas.get(v) if v else None for c, v in mapa.items()}))
    return {"colunas": colunas, "mapa": mapa, "faltam": [c for c in obrigatorios if mapa[c] in ("", "=")], "linhas": linhas}


def _conferido(lido, prontas, erros, amostra, **mais):
    return {**{k: lido[k] for k in ("colunas", "mapa", "faltam")}, "total": len(lido["linhas"]), "prontas": prontas,
            "erros": [{"linha": n, "texto": e} for n, e in erros[:200]], "n_erros": len(erros), "amostra": amostra, **mais}


def _recusar(lido, erros):
    if lido["faltam"]:
        raise ValueError(f"Faltam as colunas: {', '.join(lido['faltam'])}.")
    if erros:
        textos = [f"linha {n}: {e}" if n else e for n, e in erros]
        raise ValueError("Nada foi importado. " + "; ".join(textos[:5]) + (f"; e mais {len(textos) - 5}" if len(textos) > 5 else "") + ".")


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


def _ler_pessoa(r, ident=None):
    """Confere os campos de uma pessoa (linha da planilha ou formulário da tela): (linha do cadastro, linha do turno ou None)."""
    nome, unidade, setor, turno = (_texto(r.get(c)) for c in ("nome", "unidade", "setor", "turno"))
    if not nome or not unidade:
        raise ValueError("preencha nome e unidade")
    admissao, sexo = _data(r.get("admissao")), _texto(r.get("sexo")).upper()[:1]
    if sexo not in ("", "F", "M"):
        raise ValueError("sexo deve ser F, M ou vazio")
    intervalo, linha_turno = _numero(r.get("intervalo")), None
    intervalo = 60 if intervalo is None else int(intervalo)
    if turno:
        e = ler_escala(turno, regras(unidade))
        turno = turno if intervalo == 60 else f"{turno} ({intervalo} min)"
        linha_turno = (turno, turno, json.dumps(e["dias"]), intervalo, int(e["ciclico"]), e["regime"], json.dumps(e["rodizio"]) if e["rodizio"] else None)
    ident = ident or _texto(r.get("matricula")) or f"{normaliza(nome)}|{admissao or ''}"
    return (ident, nome, unidade, None, _texto(r.get("cargo")) or None, setor or None, sexo or None, turno or None,
            admissao, None, "planilha", dt.datetime.now().isoformat(timespec="seconds")), linha_turno


def _gravar_pessoas(con, pessoas, turnos_novos):
    con.executemany("insert or replace into turno values (?,?,?,?,?,?,?)", turnos_novos)
    con.executemany("insert or replace into colaborador values (?,?,?,?,?,?,?,?,?,?,?,?)", pessoas)
    _registrar_unidades(con, {p[2] for p in pessoas})


def importar_pessoas(conteudo, arquivo, mapa=None, modo="substituir", conferir=False):
    """Colunas: nome, unidade, setor, turno; opcionais: matricula, cargo, sexo (F/M), admissao, intervalo (minutos, padrão 60).
    turno: dias e horário, ex.: "Seg-sex 08:00-17:00, sáb 08:00-12:00". Com os 7 dias, o sistema escolhe as folgas.
    Com tipo de escala: "12x36 07:00-19:00", "4x3 08:00-18:00", "4x2 08:00-16:20" (ver tipo_escala).
    Com rodízio de horário: "Seg-dom 06:00-14:00 > 14:00-22:00 a cada 2 semanas".

    modo "substituir": quem não está na planilha sai das escalas novas; "atualizar": só inclui e corrige quem está nela.
    `conferir`: não grava, só diz o que aconteceria. Com qualquer erro nada é gravado.
    """
    lido = ler_planilha(conteudo, arquivo, COLUNAS_PESSOAS, ("nome", "unidade", "setor", "turno"), mapa)
    pessoas, turnos_novos, erros = {}, {}, []
    for n, r in ([] if lido["faltam"] else lido["linhas"]):
        try:
            p, t = _ler_pessoa(r)
            if p[0] in pessoas:
                raise ValueError(f"{p[1]} está repetido: use a coluna matricula para diferenciar")
            pessoas[p[0]] = p
            if t:
                turnos_novos[t[0]] = t
        except ValueError as e:
            erros.append((n, str(e)))
    if conferir:
        antes = {c["id"]: c["nome"] for c in colaboradores()}
        amostra = [{"nome": p[1], "unidade": p[2], "setor": p[5], "turno": p[7]} for p in list(pessoas.values())[:5]]
        return _conferido(lido, len(pessoas), erros, amostra, novos=len(set(pessoas) - set(antes)),
                          saem=[] if modo == "atualizar" or lido["faltam"] else sorted(antes[i] for i in set(antes) - set(pessoas)))
    _recusar(lido, erros)
    if config("exemplo"):
        limpar_exemplo()
    with conectar() as con:
        if modo != "atualizar":
            con.execute("delete from colaborador")
        _gravar_pessoas(con, list(pessoas.values()), turnos_novos.values())
    return len(pessoas)


def adicionar_pessoa(campos):
    p, t = _ler_pessoa(campos)
    if any(c["id"] == p[0] for c in colaboradores()):
        raise ValueError(f"{p[1]} já está na equipe. Se for outra pessoa, informe a matrícula.")
    with conectar() as con:
        _gravar_pessoas(con, [p], [t] if t else [])
    return p[0]


def alterar_pessoas(ids, campos, dividir=False):
    """Muda os campos informados em uma ou várias pessoas. Os outros ficam como estão.
    `dividir`: no rodízio de horário, separa cada setor em turmas, para sempre haver gente em todos os horários."""
    giros, contagem = turmas(campos.get("turno") or "") if dividir else [], collections.Counter()
    atuais, tur, gravar = {c["id"]: c for c in colaboradores()}, turnos(), []
    for i in ids:
        if i not in atuais:
            raise ValueError("Pessoa não encontrada na equipe.")
        c = atuais[i]
        t = tur.get(c["turno"])
        antes = {**c, "turno": re.sub(r" \(\d+ min\)$", "", c["turno"]) if t else None, "intervalo": t["intervalo_min"] if t else None}
        novos = {**antes, **campos}
        if giros:
            grupo = (novos["unidade"], novos["setor"])
            novos["turno"] = giros[contagem[grupo] % len(giros)]
            contagem[grupo] += 1
        gravar.append(_ler_pessoa(novos, i))
    with conectar() as con:
        _gravar_pessoas(con, [p for p, _ in gravar], [t for _, t in gravar if t])


def remover_pessoas(ids):
    """Sai das escalas novas; as escalas já salvas continuam com a pessoa."""
    with conectar() as con:
        con.executemany("update colaborador set demissao=? where id=?", [(dt.date.today().isoformat(), i) for i in ids])


def renomear_setor(de, para):
    """Troca o nome do setor nas pessoas, nos mínimos e na produtividade. Se o novo nome já existe, junta os dois."""
    de, para = _texto(de), _texto(para)
    if not para or de == para:
        raise ValueError("Escreva um nome novo para o setor.")
    with conectar() as con:
        if not con.execute("update colaborador set setor=? where setor=?", (para, de)).rowcount:
            raise ValueError(f"Setor não encontrado: {de}.")
        for r in con.execute("select chave, valor from config where chave in ('minimo_geral', 'produtividade') "
                             "or chave like 'minimo:%' or chave like 'minimo_turno:%' or chave like 'produtividade:%'").fetchall():
            v = json.loads(r["valor"])
            if de in v:
                antigo = v.pop(de)
                v.setdefault(para, antigo)
                con.execute("update config set valor=? where chave=?", (json.dumps(v, ensure_ascii=False), r["chave"]))


def limpar_exemplo():
    """Apaga a empresa de exemplo (só quando os dados de agora são ela). Regras, personalização e usuários ficam."""
    if not config("exemplo"):
        raise ValueError("Os dados atuais não são de exemplo.")
    with conectar() as con:
        for t in ("colaborador", "unidade", "turno", "movimento", "indisponibilidade", "simulacao"):
            con.execute(f"delete from {t}")
        con.execute("delete from config where chave in ('exemplo', 'minimo_geral', 'produtividade', 'expediente', 'modelos_folga', 'turnos_dia') "
                    "or chave like 'minimo:%' or chave like 'minimo_turno:%' or chave like 'turnos_dia:%' or chave like 'produtividade:%' or chave like 'regras:%' or chave like 'folga_fixa:%'")


def importar_movimento(conteudo, arquivo, mapa=None, conferir=False):
    """Movimento por dia: data, unidade, quantidade e, opcional, valor (R$). Datas já importadas são substituídas."""
    lido = ler_planilha(conteudo, arquivo, COLUNAS_MOVIMENTO, ("data", "unidade", "quantidade"), mapa)
    dias, erros = {}, []
    for n, r in ([] if lido["faltam"] else lido["linhas"]):
        try:
            data, unidade, qtd, valor = _data(r["data"]), _texto(r["unidade"]), _numero(r["quantidade"]), _numero(r["valor"])
            if not data or not unidade or qtd is None:
                raise ValueError("preencha data, unidade e quantidade")
            antes = dias.get((data, unidade), (0, None))  # várias linhas no mesmo dia (ex.: por canal) são somadas
            dias[data, unidade] = (antes[0] + qtd, antes[1] if valor is None else (antes[1] or 0) + valor)
        except ValueError as e:
            erros.append((n, str(e)))
    existentes = {u["nome"] for u in unidades()}
    if fora := sorted({u for _, u in dias} - existentes):
        erros.append((None, f"unidade fora do cadastro: {', '.join(fora[:5])} (importe as pessoas primeiro)"))
    if config("exemplo"):
        erros.append((None, "apague os dados de exemplo antes de importar os seus"))
    if conferir:
        amostra = [{"data": d, "unidade": u, "quantidade": q, "valor": v} for (d, u), (q, v) in list(dias.items())[:5]]
        return _conferido(lido, len(dias), erros, amostra, inicio=min((d for d, _ in dias), default=None), fim=max((d for d, _ in dias), default=None))
    _recusar(lido, erros)
    with conectar() as con:
        con.executemany("insert or replace into movimento values (?,?,?,?)", [(d, u, q, v) for (d, u), (q, v) in dias.items()])
    return len(dias)


def importar_unidades(conteudo, arquivo, mapa=None, conferir=False):
    """Identificação das unidades que já existem: código, razão social, CNPJ e cidade. Célula vazia não apaga o que já havia."""
    lido = ler_planilha(conteudo, arquivo, COLUNAS_UNIDADES, ("unidade",), mapa)
    atuais = {normaliza(u["nome"]): u for u in unidades()}
    novas, erros = {}, []
    for n, r in ([] if lido["faltam"] else lido["linhas"]):
        try:
            nome = _texto(r["unidade"])
            if not (u := atuais.get(normaliza(nome))):
                raise ValueError(f"unidade fora do cadastro: {nome or '(vazio)'} (use o mesmo nome que está nas pessoas)")
            if u["nome"] in novas:
                raise ValueError(f"{u['nome']} está repetida")
            novas[u["nome"]] = {k: v for k, v in _dados_unidade(r).items() if v}
        except ValueError as e:
            erros.append((n, str(e)))
    if rep := _codigos_repetidos({u["nome"]: novas.get(u["nome"], {}).get("codigo") or u["codigo"] for u in atuais.values()}):
        erros.append((None, rep))
    if conferir:
        return _conferido(lido, len(novas), erros, [{"unidade": n, **{k: d.get(k) for k in DADOS_UNIDADE}} for n, d in list(novas.items())[:5]])
    _recusar(lido, erros)
    with conectar() as con:
        for nome, d in novas.items():
            if d:
                con.execute(f"update unidade set {', '.join(f'{k}=?' for k in d)} where nome=?", [*d.values(), nome])
    return len(novas)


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
    inicio, fim = str(dia(inicio)), str(dia(fim))
    if fim < inicio:
        raise ValueError("O fim vem antes do início.")
    if tipo not in tipos_ausencia():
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
        quando, n = con.execute(f"select max(atualizado_em), count(*) from colaborador where {ATIVO}").fetchone()
    return {"atualizado_em": quando, "colaboradores": n}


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
    try:
        wb = openpyxl.load_workbook(arquivo, data_only=True, read_only=True)
    except Exception:  # zip que não é planilha, arquivo cortado, senha: cada um dá um erro diferente
        raise ValueError("O arquivo não é uma planilha .xlsx válida. Se ele tem senha, salve uma cópia sem senha.") from None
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
