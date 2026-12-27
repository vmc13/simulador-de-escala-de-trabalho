"""Padrão geral + ajuste por loja (regras, preferências, produtividade)."""
import pytest

import cadastro
import escala
from test_escala import REGRAS, erros, info, pessoas
from test_usuarios import cliente, criar, entrar  # noqa: F401 (fixture)


def test_regra_da_loja_so_guarda_a_diferenca(cliente):
    criar(cliente, "adm@empresa.com.br", "admin")
    entrar(cliente, "adm@empresa.com.br")
    cadastro.salvar_regras({**cadastro.REGRAS, "max_folgas_seguidas": 1, "evitar_fds": 2}, "Sul")
    assert cadastro.regras_loja("Sul") == {"max_folgas_seguidas": 1, "evitar_fds": 2}
    # mudou o padrão: chega à Sul no que ela não tem de próprio
    cadastro.salvar_regras({"horas_semana_max": 40, "max_folgas_seguidas": 3})
    assert cadastro.regras("Sul")["horas_semana_max"] == 40 and cadastro.regras("Sul")["max_folgas_seguidas"] == 1
    assert cadastro.regras("Norte")["max_folgas_seguidas"] == 3
    cadastro.salvar_regras({}, "Sul")
    assert cadastro.regras("Sul") == cadastro.regras()


@pytest.mark.parametrize("ruim", [{"domingo_a_cada": 0}, {"evitar_pico": 3}, {"margem_demanda": "x"}, {"entrada_12x36": "25:00"},
                                  {"horas_dia_max": float("nan")}])
def test_regra_invalida_e_recusada(cliente, ruim):
    with pytest.raises(ValueError):
        cadastro.salvar_regras(ruim)
    with pytest.raises(ValueError):
        cadastro.salvar_regras(ruim, "Sul")


def test_dias_de_folga_conferidos_por_loja(cliente):
    modelo = {"nome": "M", "todos": [0, 1, 2], "M": [], "F": [], "unidades": ["Sul"]}
    cadastro.salvar_modelos_folga([modelo])
    cadastro.salvar_regras({"folgas_dias": [0, 1, 2, 3]}, "Norte")  # só a Sul usa o modelo
    with pytest.raises(ValueError):
        cadastro.salvar_regras({"folgas_dias": [0, 1, 2, 3]}, "Sul")
    with pytest.raises(ValueError):
        cadastro.salvar_modelos_folga([{**modelo, "unidades": ["Norte"]}])


def test_produtividade_por_loja(cliente):
    import api
    cadastro.salvar_produtividade({"Produção": 30})
    cadastro.salvar_produtividade({"Produção": 20, "Caixa": None}, "Sul")
    assert api.produtividade("Sul")[0]["Produção"] == 20 and api.produtividade("Norte")[0]["Produção"] == 30
    with pytest.raises(ValueError):
        cadastro.salvar_produtividade({"Produção": 0}, "Sul")


def test_preferencias_mudam_a_escala():
    dias = escala.horizonte(2027, 1)
    pico = [d for d in dias if d.weekday() == 2]  # quartas
    folgas_no_pico = {}
    for nivel in (0, 2):
        # sem o peso do movimento, só a preferência distingue a quarta
        inf = {d: {**i, "peso": 0.0} for d, i in info(dias, pico=pico).items()}
        r = escala.gerar(pessoas(4), dias, inf, {"Produção": {d: 3 for d in dias if d.weekday() != 2}}, {}, {**REGRAS, "evitar_pico": nivel})
        folgas_no_pico[nivel] = sum(c[d] == "F" for c in r["celulas"].values() for d in pico)
        assert not erros(escala.validar(pessoas(4), dias, dias, r["celulas"], inf, {}, {}, REGRAS))
    assert folgas_no_pico[2] < folgas_no_pico[0]
