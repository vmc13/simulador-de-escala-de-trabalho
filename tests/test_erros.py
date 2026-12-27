"""O que a pessoa vê quando algo falha, e o que fica registrado."""
import sqlite3

import pytest

import api
import cadastro
import erros
from test_usuarios import cliente, criar, entrar  # noqa: F401 (fixture)


@pytest.fixture
def admin(cliente, tmp_path):
    erros.log.handlers.clear()
    criar(cliente, "adm@empresa.com.br", "admin")
    entrar(cliente, "adm@empresa.com.br")
    yield cliente
    for h in erros.log.handlers:
        h.close()
    erros.log.handlers.clear()


def quebrar(monkeypatch, erro):
    def f(*a, **k):
        raise erro
    monkeypatch.setattr(cadastro, "pendencias", f)
    return "/api/pendencias"


def test_falha_inesperada_da_codigo_e_fica_registrada(admin, monkeypatch, tmp_path):
    r = admin.get(quebrar(monkeypatch, KeyError("segredo-interno")))
    corpo = r.json()
    assert r.status_code == 500 and corpo["codigo"] in corpo["detail"] and "segredo-interno" not in r.text
    registro = (tmp_path / "erros.log").read_text("utf-8")
    assert corpo["codigo"] in registro and "KeyError: 'segredo-interno'" in registro and "adm@empresa" not in registro


def test_banco_ocupado_e_servidor_antigo(admin, monkeypatch):
    rota = quebrar(monkeypatch, sqlite3.OperationalError("database is locked"))
    r = admin.get(rota)
    assert r.status_code == 503 and "banco de dados" in r.json()["detail"]
    assert admin.get("/api/nao-existe").json()["detail"] == "Esta função não existe nesta versão do servidor."
    monkeypatch.setattr(erros, "NO_INICIO", 0)
    assert "reiniciar" in admin.get(rota).json()["detail"] and "reiniciar" in admin.get("/api/nao-existe").json()["detail"]


def test_entrada_errada_explica_em_portugues(admin, monkeypatch):
    detalhe = lambda r, status: (r.status_code == status, r.json()["detail"])
    gerar = lambda **k: admin.post("/api/escala/gerar", json={"unidade": "Sul", "ano": 2027, "mes": 1, **k})
    assert detalhe(gerar(mes=13), 422) == (True, "O campo mês precisa ser no máximo 12.")
    assert detalhe(admin.get("/api/inicio?ano=abc&mes=1"), 422) == (True, "O campo ano precisa ser um número inteiro.")
    assert detalhe(gerar(cenario={"travados": {"1": {"ontem": "F"}}}), 400) == (True, "Data inválida: ontem.")
    assert detalhe(admin.post("/api/indisponibilidades", json={"colaborador": "1", "inicio": "", "fim": "", "tipo": "Férias"}), 400) == (True, "Data inválida: vazia.")
    enviar = lambda rota, nome, dados: admin.post(rota, files={"arquivo": (nome, dados)})
    for rota in ("/api/importar-pessoas", "/api/importar-escala"):
        assert "não é uma planilha" in enviar(rota, "x.xlsx", b"PK\x03\x04lixo").json()["detail"]
        assert enviar(rota, "x.xlsx", b"").json()["detail"] == "O arquivo está vazio."
    monkeypatch.setattr(api, "LIMITE_ARQUIVO", 10)
    assert enviar("/api/importar-pessoas", "x.csv", b"a" * 11).status_code == 413


def test_erro_da_tela_fica_registrado_sem_quebrar_o_registro(admin, tmp_path):
    codigo = admin.post("/api/erro-tela", json={"mensagem": "TypeError\n2027-01-01 ERROR falso", "pagina": "/escala"}).json()["codigo"]
    linhas = (tmp_path / "erros.log").read_text("utf-8").splitlines()
    assert len(linhas) == 1 and codigo in linhas[0] and "/escala" in linhas[0]
