"""Previsão de demanda e tratamento do histórico. Rodar: .venv/Scripts/pytest"""
import pandas as pd

import previsao


def cal(linhas=()):
    return pd.DataFrame(list(linhas), columns=["data", "nome", "tipo", "loja_fecha"]).assign(
        data=lambda t: pd.to_datetime(t.data))


def historico(valor=100, inicio="2026-01-01", fim="2026-12-31", loja="X", **dias):
    datas = pd.date_range(inicio, fim)
    p = pd.Series(float(valor), index=datas)
    for d, v in dias.items():
        p[pd.Timestamp(d.lstrip("_").replace("_", "-"))] = v
    return pd.DataFrame({"data": datas, "loja": loja, "pedidos": p.values})


def test_base_por_dia_da_semana():
    h = historico()
    h.loc[h.data.dt.dayofweek == 6, "pedidos"] *= 3
    f = previsao.prever(h, cal(), 2027).set_index("data")
    assert f.loc["2027-01-03", "pedidos"] == 300 and f.loc["2027-01-04", "pedidos"] == 100  # domingo × segunda


def test_data_especial_repete_efeito_e_atipico_nao():
    h = historico(_2026_05_10=250, _2026_06_13=40)
    c = cal([("2026-05-10", "Dia das Mães", "comercial", 0), ("2027-05-09", "Dia das Mães", "comercial", 0),
             ("2026-06-13", "Copa", "evento_atipico", 0), ("2027-06-12", "Copa", "evento_atipico", 0)])
    f = previsao.prever(h, previsao_cal(c), 2027).set_index("data")
    assert f.loc["2027-05-09", "pedidos"] == 250
    assert f.loc["2027-06-12", "pedidos"] == 100


def test_vespera_de_feriado_so_quando_mexe():
    h = historico(_2026_04_20=160, _2026_04_22=105)
    c = cal([("2026-04-21", "Tiradentes", "feriado_nacional", 0), ("2027-04-21", "Tiradentes", "feriado_nacional", 0)])
    f = previsao.prever(h, previsao_cal(c), 2027).set_index("data")
    assert f.loc["2027-04-20", "pedidos"] == 160  # véspera subiu 60%
    assert f.loc["2027-04-22", "pedidos"] == 100  # dia seguinte mexeu só 5%: dia comum


def test_loja_fecha_pelo_calendario():
    c = cal([("2027-03-26", "Sexta-feira Santa", "feriado_municipal", 1)])
    f = previsao.prever(historico(), previsao_cal(c), 2027).set_index("data")
    assert f.loc["2027-03-26", "pedidos"] == 0 and f.loc["2027-03-26", "nivel"] == "Fechado"


def test_atualizacao_progressiva_com_o_realizado():
    h = historico(valor=100, fim="2027-02-28")
    h.loc[h.data.dt.year == 2027, ["pedidos"]] = 120
    f = previsao.prever(h, cal(), 2027).set_index("data")
    assert f.loc["2027-03-15", "pedidos"] == 120 and f.loc["2027-02-15", "real"] == 120


def test_dia_sem_registro_nao_vira_unidade_fechada():
    linhas = [("2026-03-01", "A", 10, 1), ("2026-03-04", "A", 30, 3), ("2026-03-04", "B", 20, None)]
    c = previsao_cal(cal([("2026-03-02", "Fechou", "feriado_municipal", 1)]))
    d = previsao.diario(linhas, c).set_index(["data", "loja"]).pedidos
    assert d[("2026-03-03", "A")] != d[("2026-03-03", "A")]  # faltou na planilha: NaN, não zero
    assert d[("2026-03-02", "A")] == 0  # calendário diz que fechou
    assert len(d) == 5  # B só existe a partir do primeiro dia dela


def previsao_cal(c):
    """Mesmo formato de previsao.calendario() (uma linha por data)."""
    return c.groupby("data").agg(nome=("nome", " / ".join), tipo=("tipo", "first"),
                                 loja_fecha=("loja_fecha", "max")).reset_index()
