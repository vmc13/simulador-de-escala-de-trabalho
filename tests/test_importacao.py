"""Planilhas de pessoas e de movimento, e a escala montada a partir delas, do login à grade."""
import io

import openpyxl
import pytest

import cadastro
from test_usuarios import cliente, criar, entrar  # noqa: F401 (fixture)

PESSOAS = """nome;unidade;setor;turno;sexo;intervalo
Ana Lima;Centro;Atendimento;Seg-dom 09:00-17:00;F;
Beto Reis;Centro;Atendimento;Seg-dom 09:00-17:00;M;
Caio Paz;Centro;Atendimento;Seg-dom 09:00-17:00;M;30
Duda Sá;Centro;Administrativo;Seg-sex 08:00-17:00;F;
"""


@pytest.fixture
def admin(cliente):
    criar(cliente, "adm@empresa.com.br", "admin")
    entrar(cliente, "adm@empresa.com.br")
    return cliente


def enviar(cli, rota, conteudo, nome="p.csv"):
    return cli.post(rota, files={"arquivo": (nome, conteudo if isinstance(conteudo, bytes) else conteudo.encode())})


def xlsx(linhas):
    wb, saida = openpyxl.Workbook(), io.BytesIO()
    for r in linhas:
        wb.active.append(r)
    wb.save(saida)
    return saida.getvalue()


def test_da_planilha_a_escala_sem_movimento(admin):
    assert enviar(admin, "/api/importar-pessoas", PESSOAS).json() == {"importados": 4}
    assert admin.get("/api/config").json()["setores"] == ["Administrativo", "Atendimento"]
    assert admin.get("/api/status").json()["movimento_ate"] is None
    admin.put("/api/config", json={"minimos_geral": {"Atendimento": [1] * 7}})
    r = admin.post("/api/escala/gerar", json={"unidade": "Centro", "ano": 2027, "mes": 2})
    assert r.status_code == 200, r.text
    assert len(r.json()["pessoas"]) == 4 and not [p for p in r.json()["problemas"] if p["regra"] == "cobertura mínima"]
    for rota in ("previsao", "historico"):
        assert admin.get(f"/api/{rota}", params={"unidade": "Centro", "ano": 2027, "mes": 2}).json()["dias"] == []


def test_movimento_cria_previsao_e_necessidade(admin):
    enviar(admin, "/api/importar-pessoas", PESSOAS)
    linhas = [["Data", "Unidade", "Quantidade", "Valor"]] + [[f"{d:02d}/02/2026", "Centro", 60, "1.234,50"] for d in range(1, 29)]
    linhas.append(["01/02/2026", "Centro", 40, None])  # segundo canal do mesmo dia: soma
    assert enviar(admin, "/api/importar-movimento", xlsx(linhas), "m.xlsx").json() == {"importados": 28}
    assert cadastro.movimento()[0] == ("2026-02-01", "Centro", 100, 1234.5)
    admin.put("/api/config", json={"produtividade": {"Atendimento": 30}})
    dias = admin.get("/api/previsao", params={"unidade": "Centro", "ano": 2027, "mes": 2}).json()
    assert dias["dias"][0]["pedidos"] == 60  # segunda comum
    dia = dias["pessoas"]["dias"]["2027-02-01"]
    assert dia["Atendimento"]["precisa"] == 2 and dia["Administrativo"]["demanda"] is None
    assert admin.get("/api/config").json()["produtividade_calculada"]["Atendimento"] > 0


@pytest.mark.parametrize("ruim,erro", [
    ("nome;unidade\nAna;Centro", "Faltam as colunas"),
    ("nome;unidade;setor;turno\nAna;Centro;Caixa;de manhã", "linha 2"),
    ("nome;unidade;setor;turno\nAna;Centro;Caixa;Seg-sex 08:00-17:00\nAna;Centro;Caixa;Seg-sex 08:00-17:00", "repetido"),
])
def test_planilha_com_erro_nao_apaga_o_cadastro(admin, ruim, erro):
    enviar(admin, "/api/importar-pessoas", PESSOAS)
    r = enviar(admin, "/api/importar-pessoas", ruim)
    assert r.status_code == 400 and erro in r.json()["detail"]
    assert len(cadastro.colaboradores()) == 4


def test_movimento_invalido_e_recusado(admin):
    enviar(admin, "/api/importar-pessoas", PESSOAS)
    for ruim in ("01/01/2026;Outra;5", "31/02/2026;Centro;5", "01/01/2026;Centro;-5", "01/01/2026;Centro;nan"):
        assert enviar(admin, "/api/importar-movimento", "data;unidade;quantidade\n" + ruim).status_code == 400
    assert cadastro.movimento() == []


def test_so_admin_importa(cliente):
    assert enviar(cliente, "/api/importar-pessoas", PESSOAS).status_code == 401
    criar(cliente, "dp@empresa.com.br", "dp")
    entrar(cliente, "dp@empresa.com.br")
    assert enviar(cliente, "/api/importar-pessoas", PESSOAS).status_code == 403
