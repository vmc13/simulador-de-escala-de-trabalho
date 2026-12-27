"""Movimento por unidade e dia, e a previsão dos dias seguintes.

O movimento vem da planilha importada em Configurações → Dados (tabela `movimento`). A coluna `pedidos` é a quantidade
do dia, seja o que for que a empresa conte: pedidos, atendimentos, clientes, consultas...
"""
import os

import numpy as np
import pandas as pd

PASTA = os.path.dirname(os.path.abspath(__file__))
FERIADOS = ("feriado_nacional", "feriado_estadual", "feriado_municipal", "ponto_facultativo")
EFEITO_VIZINHO_MIN = 0.15  # véspera/dia seguinte só entram quando mexeram 15% ou mais


def calendario(caminho=None):
    """Uma linha por data. Se houver duas entradas no mesmo dia, junta os nomes e fica o tipo mais forte."""
    c = pd.read_csv(caminho or os.path.join(PASTA, "calendario.csv"), parse_dates=["data"])
    ordem = {t: i for i, t in enumerate(FERIADOS + ("comercial", "evento_atipico"))}
    c = c.assign(o=c.tipo.map(ordem)).sort_values(["data", "o"])
    return c.groupby("data").agg(nome=("nome", " / ".join), tipo=("tipo", "first"),
                                 loja_fecha=("loja_fecha", "max")).reset_index()


def diario(linhas, cal):
    """Movimento por unidade e dia, do primeiro ao último dia importado de cada unidade. `linhas`: (data, unidade, quantidade, valor).

    Dia que falta na planilha fica sem dado (NaN), a não ser que o calendário diga que as unidades fecharam (aí é 0).
    """
    base = pd.DataFrame(linhas, columns=["data", "loja", "pedidos", "faturamento"])
    base = base.assign(data=pd.to_datetime(base.data), pedidos=base.pedidos.astype(float), faturamento=base.faturamento.astype(float))
    if base.empty:
        return base
    faixa = base.groupby("loja").data.agg(["min", "max"])
    grade = pd.MultiIndex.from_tuples([(d, l) for l, f in faixa.iterrows() for d in pd.date_range(f["min"], f["max"])], names=["data", "loja"])
    base = base.set_index(["data", "loja"]).reindex(grade).reset_index()
    base.loc[base.data.isin(cal.loc[cal.loja_fecha == 1, "data"]) & base.pedidos.isna(), ["pedidos", "faturamento"]] = 0
    return base


def _marcar(dia, cal):
    d = dia.merge(cal, on="data", how="left").assign(
        ano=lambda t: t.data.dt.year, mes=lambda t: t.data.dt.month, dsem=lambda t: t.data.dt.dayofweek)
    fer = cal[cal.tipo.isin(FERIADOS)]
    vesp = dict(zip(fer.data - pd.Timedelta(days=1), "véspera: " + fer.nome))
    pos = dict(zip(fer.data + pd.Timedelta(days=1), "depois: " + fer.nome))
    d["vizinho"] = d.data.map(vesp).fillna(d.data.map(pos))
    d.loc[d.nome.notna(), "vizinho"] = np.nan
    return d


def prever(dia, cal, ano):
    """Movimento previsto por unidade e dia do ano.

    - Base: mediana dos dias comuns do mesmo mês e dia da semana no ano anterior (ou no mais recente
      com aquele mês), sem feriados, datas comerciais, eventos atípicos, vésperas e dias sem dado.
    - Datas do calendário: multiplicam a base pelo efeito que a mesma data teve no histórico. Data sem
      histórico usa o efeito médio do seu tipo na loja. Eventos atípicos não se repetem.
    - Véspera e dia seguinte de feriado: efeito próprio quando mexeu 15% ou mais.
    - Atualização: com 28 dias ou mais de dados reais no ano, as datas seguintes são multiplicadas por
      (real ÷ previsto) das últimas 8 semanas.
    ponytail: um ano de histórico; com dois anos, ponderar os dois.
    """
    h = _marcar(dia[dia.data.dt.year < ano + 1], cal)
    comum = h[h.nome.isna() & h.vizinho.isna() & (h.pedidos > 0)]
    med = comum.groupby(["loja", "ano", "mes", "dsem"]).pedidos.median()
    anos = med.reset_index().groupby(["loja", "mes"]).ano.agg(lambda a: max([x for x in a if x < ano] or [max(a)]))
    base = med.reset_index().merge(anos.rename("ano_ref").reset_index(), on=["loja", "mes"])
    base = base[base.ano == base.ano_ref].set_index(["loja", "mes", "dsem"]).pedidos.rename("base")
    reserva = comum.groupby(["loja", "dsem"]).pedidos.median().rename("reserva")

    hb = h.join(base, on=["loja", "mes", "dsem"]).join(reserva, on=["loja", "dsem"])
    hb["base"] = hb.base.fillna(hb.reserva)
    hb["r"] = hb.pedidos / hb.base
    esp = hb[hb.nome.notna() & (hb.tipo != "evento_atipico") & hb.r.notna()].sort_values("data")
    ef_nome = esp.groupby(["loja", "nome"]).r.last().rename("ef_nome")
    ef_tipo = esp[esp.loja_fecha != 1].groupby(["loja", "tipo"]).r.median().rename("ef_tipo")
    viz = hb[hb.vizinho.notna() & hb.r.notna()].sort_values("data").groupby(["loja", "vizinho"]).r.last()
    ef_viz = viz[(viz - 1).abs() >= EFEITO_VIZINHO_MIN].rename("ef_viz")

    lojas = sorted(dia.loja.unique())
    f = pd.MultiIndex.from_product([pd.date_range(f"{ano}-01-01", f"{ano}-12-31"), lojas],
                                   names=["data", "loja"]).to_frame(index=False)
    f = _marcar(f, cal).join(base, on=["loja", "mes", "dsem"]).join(reserva, on=["loja", "dsem"])
    f["base"] = f.base.fillna(f.reserva)
    f = f.join(ef_nome, on=["loja", "nome"]).join(ef_tipo, on=["loja", "tipo"]).join(ef_viz, on=["loja", "vizinho"])
    atipico = f.tipo == "evento_atipico"
    f["efeito"] = np.where(atipico, 1.0, f.ef_nome.fillna(f.ef_tipo).fillna(f.ef_viz).fillna(1.0))
    f.loc[f.loja_fecha == 1, "efeito"] = 0.0
    f["obs"] = np.select(
        [f.loja_fecha == 1, atipico, f.nome.notna() & f.ef_nome.isna() & f.ef_tipo.notna(),
         f.nome.notna() & f.ef_nome.isna() & f.ef_tipo.isna(), f.ef_viz.notna() & f.nome.isna()],
        ["sem expediente", "evento atípico: previsto como dia comum", "sem histórico da data: efeito médio do tipo",
         "sem histórico da data: previsto como dia comum", f.vizinho.astype(str)], "")
    f["previsto_bruto"] = f.base * f.efeito

    # Atualização progressiva com o realizado do próprio ano.
    real = dia[dia.data.dt.year == ano][["data", "loja", "pedidos"]].rename(columns={"pedidos": "real"})
    f = f.merge(real, on=["data", "loja"], how="left")
    f["ajuste"] = 1.0
    for loja, g in f[f.real.notna() & f.nome.isna()].groupby("loja"):
        if len(g) >= 28:
            u = g[g.data > g.data.max() - pd.Timedelta(weeks=8)]
            f.loc[(f.loja == loja) & (f.data > g.data.max()), "ajuste"] = u.real.sum() / u.previsto_bruto.sum()
    f["pedidos"] = (f.previsto_bruto * f.ajuste).round()

    pct = f.groupby(["loja", "mes"]).pedidos.rank(pct=True)
    f["nivel"] = np.select([f.pedidos == 0, pct > 0.8, pct <= 0.2], ["Fechado", "Pico", "Fraco"], "Normal")
    return f[["data", "loja", "mes", "dsem", "nome", "tipo", "obs", "pedidos", "real", "ajuste", "nivel"]]
