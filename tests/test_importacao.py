"""Planilhas de pessoas e de movimento, e a escala montada a partir delas, do login à grade."""
import io
import json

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


def test_colunas_de_outro_sistema_sao_conferidas_antes_de_gravar(admin):
    # relatório com título em cima, nomes de coluna próprios e sem unidade
    arq = "Relatório de funcionários\nChapa;Funcionário;Departamento;Horário\n101;Ana Lima;Caixa;segunda a sexta das 8h às 17h\n102;Beto Reis;Caixa;manhã\n"
    conf = lambda **d: admin.post("/api/importar-pessoas", files={"arquivo": ("r.csv", arq.encode())}, data={"conferir": "true", **d})
    r = conf().json()
    assert r["faltam"] == ["unidade"] and r["mapa"]["nome"] == "funcionario" and r["mapa"]["matricula"] == "chapa"
    mapa = json.dumps({**r["mapa"], "unidade": "=Matriz"})
    r = conf(mapa=mapa).json()
    assert r["prontas"] == 1 and r["erros"][0]["linha"] == 4 and "manhã" in r["erros"][0]["texto"]
    assert r["saem"] == ["Ana", "Bia"] and len(cadastro.colaboradores()) == 2  # nada gravado
    assert conf(mapa="[1]").status_code == 400
    arq = arq.replace("manhã", "=")  # ainda errado: importar de verdade recusa tudo
    assert admin.post("/api/importar-pessoas", files={"arquivo": ("r.csv", arq.encode())}, data={"mapa": mapa}).status_code == 400
    arq = arq.replace(";=", ";sab-seg 08:00-12:00")
    r = admin.post("/api/importar-pessoas", files={"arquivo": ("r.csv", arq.encode())}, data={"mapa": mapa, "modo": "atualizar"})
    assert r.json() == {"importados": 2} and len(cadastro.colaboradores()) == 4  # atualizar não tira ninguém
    assert set(cadastro.turnos()["sab-seg 08:00-12:00"]["dias"]) == {"5", "6", "0"}


def test_equipe_editada_na_tela(admin):
    enviar(admin, "/api/importar-pessoas", PESSOAS)
    novo = {"nome": "Eva Luz", "unidade": "Sul", "setor": "Atendimento", "turno": "Seg-dom 08:00-16:00", "intervalo": 30}
    ident = admin.post("/api/pessoas", json=novo).json()["id"]
    assert admin.post("/api/pessoas", json=novo).status_code == 400  # repetida
    assert admin.put("/api/pessoas", json={"ids": [ident], "campos": {"cargo": "Líder"}}).status_code == 200
    eva = next(c for c in admin.get("/api/colaboradores").json() if c["id"] == ident)
    assert (eva["cargo"], eva["intervalo_min"], eva["ciclico"], eva["unidade"]) == ("Líder", 30, 1, "Sul")
    assert admin.put("/api/pessoas", json={"ids": [ident], "campos": {"turno": "de tarde"}}).status_code == 400
    admin.put("/api/config", json={"minimos_geral": {"Atendimento": [2] * 7}})
    assert admin.put("/api/setores", json={"de": "Atendimento", "para": "Salão"}).status_code == 200
    assert admin.get("/api/config").json()["minimos_geral"] == {"Salão": [2] * 7}
    assert admin.post("/api/pessoas/remover", json={"ids": [ident]}).status_code == 200
    assert ident not in {c["id"] for c in admin.get("/api/colaboradores").json()}


def test_feriado_municipal_so_na_unidade_da_cidade(admin):
    enviar(admin, "/api/importar-pessoas", PESSOAS + "Gil Sol;Praia;Atendimento;Seg-dom 09:00-17:00;M;\n")
    data = {"data": "2026-06-24", "nome": "São João", "tipo": "feriado_municipal", "repete": True, "fecha": True, "unidades": ["Praia"]}
    assert admin.put("/api/datas", json=[data]).status_code == 200
    dia = lambda u: next(d for d in admin.post("/api/escala/gerar", json={"unidade": u, "ano": 2027, "mes": 6}).json()["dias"] if d["data"] == "2027-06-24")
    assert dia("Praia")["feriado"] and dia("Praia")["fechado"] and not dia("Centro")["feriado"] and not dia("Centro")["fechado"]
    lista = {d["data"]: d for d in admin.get("/api/expediente", params={"ano": 2030}).json()}
    assert lista["2030-06-24"]["unidades"] == ["Praia"] and lista["2030-12-25"]["feriado"]  # vale para anos futuros
    assert admin.put("/api/datas", json=[{**data, "nome": ""}]).status_code == 400


def test_exemplo_entra_no_vazio_e_sai_inteiro(admin):
    assert admin.post("/api/exemplo").status_code == 400  # já há equipe
    admin.post("/api/pessoas/remover", json={"ids": ["1", "2"]})
    assert admin.post("/api/exemplo").status_code == 200 and admin.get("/api/status").json()["exemplo"]
    assert admin.get("/api/inicio", params={"ano": 2027, "mes": 2}).json()["passos"]["pessoas"]
    enviar(admin, "/api/importar-pessoas", PESSOAS)  # a equipe de verdade troca o exemplo inteiro
    assert [u["nome"] for u in cadastro.unidades()] == ["Centro"] and not cadastro.movimento()
    assert admin.delete("/api/exemplo").status_code == 400  # dado de verdade não é apagado


def test_personalizacao(admin):
    ok = {"empresa": "Clínica Sol", "cor": "verde", "movimento": "Consultas", "tipos_ausencia": ["Curso", "Férias", ""], "logo": "data:image/png;base64,AAAA"}
    r = admin.put("/api/aparencia", json=ok).json()
    assert r["movimento"] == "consultas" and r["tipos_ausencia"] == ["Curso"]
    assert "Curso" in admin.get("/api/indisponibilidades").json()["tipos"]
    for ruim in ({"cor": "x"}, {"logo": "data:image/svg+xml;base64,AAAA"}, {"logo": "http://x/y.png"}):
        assert admin.put("/api/aparencia", json=ruim).status_code == 400
    criar(admin, "dp@empresa.com.br", "dp")
    entrar(admin, "dp@empresa.com.br")
    assert admin.put("/api/aparencia", json=ok).status_code == 403 and admin.get("/api/status").json()["aparencia"]["cor"] == "verde"


def test_modelo_da_planilha_tem_todos_os_tipos_e_editar_nao_perde_o_tipo(cliente):
    with open("web/public/modelos/pessoas.csv", "rb") as f:
        assert cadastro.importar_pessoas(f.read(), "pessoas.csv") == 5
    tur, tipo = cadastro.turnos(), {}
    for c in cadastro.colaboradores():
        tipo[c["nome"].split()[0]] = (tur[c["turno"]]["regime"], tur[c["turno"]]["ciclico"])
    assert tipo == {"Ana": (None, 1), "Bruno": (None, 0), "Carla": (None, 0), "Daniel": ("12x36", 0), "Elisa": ("4x3", 1)}
    cadastro.alterar_pessoas(["104"], {"setor": "Segurança", "intervalo": 45})
    c = next(c for c in cadastro.colaboradores() if c["id"] == "104")
    assert (cadastro.turnos()[c["turno"]]["regime"], cadastro.turnos()[c["turno"]]["intervalo_min"]) == ("12x36", 45)
    with pytest.raises(ValueError, match="6x1"):
        cadastro.alterar_pessoas(["104"], {"turno": "6x1 08:00-16:20"})


def test_dados_das_unidades(admin):
    enviar(admin, "/api/importar-pessoas", PESSOAS + "Eva Luz;Norte;Atendimento;Seg-dom 09:00-17:00;F;\n")
    plan = "Loja;Código;Razão Social;CNPJ;Cidade\ncentro;01;Empresa Teste Ltda;11222333000181;Campinas/SP\nNorte;02;;12.ABC.345/01DE-35;\n"
    conf = admin.post("/api/importar-unidades", files={"arquivo": ("u.csv", plan.encode())}, data={"conferir": "true"}).json()
    assert (conf["prontas"], conf["n_erros"], conf["amostra"][0]["cnpj"]) == (2, 0, "11.222.333/0001-81")
    un = lambda nome: next(u for u in admin.get("/api/unidades").json() if u["nome"] == nome)
    assert un("Centro")["cnpj"] is None  # conferir não grava
    assert enviar(admin, "/api/importar-unidades", plan).json() == {"importados": 2}
    centro, norte = un("Centro"), un("Norte")
    assert (centro["codigo"], centro["razao_social"], centro["cidade"], norte["cnpj"]) == ("01", "Empresa Teste Ltda", "Campinas/SP", "12.ABC.345/01DE-35")
    # célula vazia não apaga; erro não grava nada
    enviar(admin, "/api/importar-unidades", "unidade;codigo\nCentro;\n")
    assert un("Centro")["codigo"] == "01"
    for ruim, texto in (("Centro;02", "duas unidades"), ("Inexistente;03", "fora do cadastro")):
        r = enviar(admin, "/api/importar-unidades", f"unidade;codigo\n{ruim}\n")
        assert r.status_code == 400 and texto in r.json()["detail"]
    assert "CNPJ inválido" in admin.put("/api/unidades/Centro", json={"cnpj": "11222333000182"}).json()["detail"]
    assert "duas unidades" in admin.put("/api/unidades/Centro", json={"codigo": "02"}).json()["detail"]
    admin.put("/api/unidades/Centro", json={"cnpj": ""})
    assert un("Centro")["cnpj"] is None
