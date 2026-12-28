"""Padrão geral + ajuste por loja (regras, preferências, produtividade)."""
import datetime as dt

import pytest

import api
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


def test_turnos_do_dia_minimos_e_turmas(cliente):
    criar(cliente, "adm@empresa.com.br", "admin")
    entrar(cliente, "adm@empresa.com.br")
    linhas = "nome;unidade;setor;turno;sexo\n" + "\n".join(f"Pessoa {k};Centro;Produção;Seg-dom 06:00-14:00;M" for k in range(6))
    assert cliente.post("/api/importar-pessoas", files={"arquivo": ("p.csv", linhas.encode())}).status_code == 200
    por = lambda corpo: cliente.put("/api/config", json=corpo)
    assert por({"turnos_dia_geral": [{"nome": "Manhã", "inicio": "06:00", "fim": "06:00"}]}).status_code == 400
    c = por({"turnos_dia_geral": [{"nome": "Manhã", "inicio": "06:00", "fim": "14:00"}, {"nome": "Tarde", "inicio": "14:00", "fim": "22:00"}]}).json()
    manha, tarde = c["turnos_dia_geral"]
    c = por({"turnos_dia_geral": [{**manha, "nome": "Dia"}, tarde], "minimos_turno": {manha["id"]: {"geral": {"Produção": [1] * 7}}, tarde["id"]: {"loja": {"Centro": {"Produção": [2] * 7}}}}}).json()
    assert c["turnos_dia_geral"][0]["id"] == manha["id"] and c["minimos_turno"][tarde["id"]]["loja"]["Centro"] == {"Produção": [2] * 7}
    ids = [p["id"] for p in cliente.get("/api/colaboradores").json()]
    r = cliente.put("/api/pessoas", json={"ids": ids, "campos": {"turno": "Seg-dom 06:00-14:00 > 14:00-22:00"}, "dividir": True})
    assert r.status_code == 200
    assert len({p["turno"] for p in cliente.get("/api/colaboradores").json()}) == 2
    e = cliente.post("/api/escala/gerar", json={"unidade": "Centro", "ano": 2027, "mes": 3}).json()
    dia = e["cobertura"]["Produção"]["2027-03-10"]["turnos"]
    assert dia[manha["id"]]["minimo"] == 1 and dia[tarde["id"]]["minimo"] == 2 and [t["nome"] for t in e["turnos_dia"]] == ["Dia", "Tarde"]
    assert not [p for p in e["problemas"] if p["regra"] == "mínimo do turno"]
    assert e["pessoas"][0]["horarios"]["2027-03-10"] != e["pessoas"][1]["horarios"]["2027-03-10"]
    # mudar de setor leva os mínimos do turno junto
    assert cliente.put("/api/setores", json={"de": "Produção", "para": "Fábrica"}).status_code == 200
    assert cliente.get("/api/config").json()["minimos_turno"][manha["id"]]["geral"] == {"Fábrica": [1] * 7}


def test_aviso_do_mes_anterior_diz_o_que_da_para_fazer(cliente):
    """Mês anterior que já começou: enviar a planilha. O que ainda se monta aqui: aprovar primeiro."""
    def tipos(daqui_a):
        m = dt.date.today().year * 12 + dt.date.today().month - 1 + daqui_a
        return {a["tipo"] for a in api.montar(api.Pedido(unidade="Sul", ano=m // 12, mes=m % 12 + 1))["avisos"]}
    assert {"mês anterior", "sem turno"} <= tipos(1) and "aprovar mês anterior" not in tipos(1)
    assert "aprovar mês anterior" in tipos(2) and "mês anterior" not in tipos(2)


def test_configs_de_uma_vez_le_igual_e_nao_guarda_depois():
    cadastro.salvar_config("regras:Teste", {"evitar_fds": 1})
    with cadastro.configs_de_uma_vez():
        assert cadastro.config("regras:Teste") == {"evitar_fds": 1} and cadastro.config("nao existe", 7) == 7
    cadastro.salvar_config("regras:Teste", {"evitar_fds": 2})
    assert cadastro.config("regras:Teste") == {"evitar_fds": 2}
