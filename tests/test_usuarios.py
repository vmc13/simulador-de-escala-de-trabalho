"""Login, convite, troca de senha e permissões por papel. Banco temporário; sem SMTP (o link volta na resposta)."""
import datetime as dt

import pytest
from fastapi.testclient import TestClient

import api
import cadastro
import usuarios


@pytest.fixture
def cliente(tmp_path, monkeypatch):
    monkeypatch.setattr(cadastro, "DB", str(tmp_path / "t.db"))
    monkeypatch.setattr(usuarios, "env", lambda nome, padrao=None: padrao)  # sem SMTP e APP_URL padrão
    usuarios._tentativas.clear()
    with cadastro.conectar() as con:
        con.execute("insert into unidade (nome, tipo) values ('Sul', 'loja'), ('Norte', 'loja')")
        con.execute("insert into colaborador (id, nome, unidade, setor) values ('1', 'Ana', 'Sul', 'Produção'), ('2', 'Bia', 'Norte', 'Produção')")
    return TestClient(api.app)


def criar(cli, email, papel, unidades=(), senha="senha1234"):
    link = usuarios.convidar(email, email.split("@")[0].title(), papel, unidades)["link"]
    token = link.split("token=")[1]
    assert cli.get("/api/auth/link", params={"token": token}).json()["tipo"] == "convite"
    assert cli.post("/api/auth/definir-senha", json={"token": token, "senha": senha}).status_code == 200
    # link é de uso único
    assert cli.post("/api/auth/definir-senha", json={"token": token, "senha": senha}).status_code == 400
    return email


def entrar(cli, email, senha="senha1234"):
    cli.cookies.clear()
    return cli.post("/api/auth/entrar", json={"email": email, "senha": senha})


def test_sem_login_nao_acessa(cliente):
    assert cliente.get("/api/unidades").status_code == 401


def test_convite_senha_login_e_sair(cliente):
    criar(cliente, "chefe@empresa.com.br", "admin")
    assert entrar(cliente, "chefe@empresa.com.br", "errada123").status_code == 401
    r = entrar(cliente, "chefe@empresa.com.br")
    assert r.status_code == 200 and r.json()["papel"] == "admin"
    assert cliente.get("/api/auth/eu").json()["email"] == "chefe@empresa.com.br"
    cliente.post("/api/auth/sair")
    assert cliente.get("/api/auth/eu").status_code == 401


def test_so_email_da_empresa_e_senha_minima(cliente, monkeypatch):
    monkeypatch.setattr(usuarios, "env", lambda nome, padrao=None: {"EMAIL_DOMINIO": "empresa.com.br"}.get(nome, padrao))
    for ruim in ("alguem@gmail.com", "x@outraempresa.com.br", "sem-arroba", "@empresa.com.br"):
        with pytest.raises(ValueError):
            usuarios.convidar(ruim, "X", "dp")
    link = usuarios.convidar("dp@empresa.com.br", "Dp", "dp")["link"]
    r = cliente.post("/api/auth/definir-senha", json={"token": link.split("token=")[1], "senha": "123"})
    assert r.status_code == 400


def test_esqueci_a_senha_troca_e_derruba_sessoes(cliente):
    email = criar(cliente, "dp@empresa.com.br", "dp")
    entrar(cliente, email)
    uid = usuarios.por_email(email)["id"]
    token = usuarios.enviar_link(uid, "senha")["link"].split("token=")[1]
    cliente.post("/api/auth/definir-senha", json={"token": token, "senha": "nova12345"})
    assert cliente.get("/api/auth/eu").status_code == 401        # sessão antiga caiu
    assert entrar(cliente, email).status_code == 401              # senha antiga não vale
    assert entrar(cliente, email, "nova12345").status_code == 200


def test_bloqueio_apos_5_erros(cliente):
    email = criar(cliente, "dp@empresa.com.br", "dp")
    for _ in range(5):
        entrar(cliente, email, "errada123")
    assert entrar(cliente, email).status_code == 401  # bloqueado mesmo com a senha certa


def test_permissoes_por_papel(cliente):
    criar(cliente, "chefe@empresa.com.br", "admin")
    criar(cliente, "dp@empresa.com.br", "dp")
    criar(cliente, "gestora@empresa.com.br", "gestora", ["Sul"])

    entrar(cliente, "dp@empresa.com.br")
    assert cliente.get("/api/usuarios").status_code == 403
    assert cliente.put("/api/config", json={}).status_code == 403
    assert cliente.post("/api/indisponibilidades", json={"colaborador": "2", "inicio": "2027-02-01", "fim": "2027-02-02", "tipo": "Férias"}).status_code == 200

    entrar(cliente, "gestora@empresa.com.br")
    assert [u["nome"] for u in cliente.get("/api/unidades").json()] == ["Sul"]
    assert [c["nome"] for c in cliente.get("/api/colaboradores").json()] == ["Ana"]
    assert cliente.get("/api/indisponibilidades", params={"unidade": "Norte"}).status_code == 403
    assert cliente.post("/api/escala/gerar", json={"unidade": "Norte", "ano": 2027, "mes": 2}).status_code == 403
    assert cliente.post("/api/simulacoes", json={}).status_code == 403
    pedido = {"colaborador": "1", "inicio": "2027-02-01", "fim": "2027-02-01", "tipo": cadastro.PEDIDO}
    assert cliente.post("/api/indisponibilidades", json=pedido).status_code == 200
    assert cliente.post("/api/indisponibilidades", json={**pedido, "tipo": "Férias"}).status_code == 403
    assert cliente.post("/api/indisponibilidades", json={**pedido, "colaborador": "2"}).status_code == 403

    entrar(cliente, "chefe@empresa.com.br")
    r = cliente.get("/api/usuarios").json()
    assert len(r["usuarios"]) == 3
    chefe = next(u for u in r["usuarios"] if u["papel"] == "admin")
    assert cliente.put(f"/api/usuarios/{chefe['id']}", json={"ativo": False}).status_code == 400  # último admin


def test_usuario_desativado_perde_acesso(cliente):
    criar(cliente, "chefe@empresa.com.br", "admin")
    email = criar(cliente, "dp@empresa.com.br", "dp")
    entrar(cliente, email)
    usuarios.atualizar(usuarios.por_email(email)["id"], ativo=False)
    assert cliente.get("/api/auth/eu").status_code == 401
    assert entrar(cliente, email).status_code == 401


def test_ativar_e_desativar_unidade(cliente):
    criar(cliente, "chefe@empresa.com.br", "admin")
    entrar(cliente, "chefe@empresa.com.br")
    ativas = lambda: {u["nome"] for u in cliente.get("/api/unidades").json() if u["ativa"]}
    assert ativas() == {"Sul", "Norte"}
    assert cliente.put("/api/unidades/Norte", json={"ativa": False}).status_code == 200
    assert ativas() == {"Sul"} and len(cliente.get("/api/unidades").json()) == 2
    assert cliente.put("/api/unidades/Sul", json={"ativa": False}).status_code == 400  # última ativa
    cliente.put("/api/unidades/Norte", json={"ativa": True})
    assert ativas() == {"Sul", "Norte"}


def test_expediente_por_unidade(cliente, monkeypatch):
    cal = api.previsao.calendario()
    cal.loc[cal.data == "2027-03-26", "loja_fecha"] = 1  # Sexta-feira Santa sem expediente no calendário
    monkeypatch.setattr(api, "calendario", lambda unidade=None: (cal, dict(zip(cal.data.dt.date, cal.loja_fecha))))
    criar(cliente, "dp@empresa.com.br", "dp")
    entrar(cliente, "dp@empresa.com.br")
    por = lambda uni, d: d in api.fechamentos({"nome": uni, "tipo": "loja"}, [d])
    ano_novo, santa, comum = dt.date(2027, 1, 1), dt.date(2027, 3, 26), dt.date(2027, 1, 12)
    assert por("Sul", santa) and not por("Sul", ano_novo)  # padrão do calendário
    corpo = {"2027-01-01": ["Sul"], "2027-03-26": ["Norte"], "2027-01-12": ["Sul", "Norte"]}
    assert cliente.put("/api/expediente", json=corpo).status_code == 200
    assert por("Sul", ano_novo) and not por("Norte", ano_novo)
    assert not por("Sul", santa) and por("Norte", santa) and por("Norte", comum)
    lista = {x["data"]: x for x in cliente.get("/api/expediente", params={"ano": 2027, "mes": 1}).json()}
    assert lista["2027-01-01"]["feriado"] and lista["2027-01-12"]["unidades"] == ["Norte", "Sul"]
    assert cliente.put("/api/expediente", json={"2027-01-12": None}).status_code == 200 and not por("Sul", comum)
    assert cliente.put("/api/expediente", json={"2027-01-12": ["Lua"]}).status_code == 400
    assert cliente.put("/api/expediente", json={"amanhã": []}).status_code == 400
    criar(cliente, "g@empresa.com.br", "gestora", ["Sul"])
    entrar(cliente, "g@empresa.com.br")
    assert cliente.put("/api/expediente", json={}).status_code == 403


def test_escala_guardada_desatualizada():
    d1, d2 = dt.date(2027, 1, 4), dt.date(2027, 1, 5)
    montar = lambda fora=None, fechado=None: {"mes_dias": [d1, d2], "pessoas": [{"id": "1", "fora": fora or {}}],
                                              "info": {d: {"fechado": d == fechado} for d in (d1, d2)}}
    cel = {"1": {d1: "T", d2: "F"}}
    assert not api.desatualizada(montar(), cel)
    assert api.desatualizada(montar(fora={d1: "X"}), cel)  # férias lançadas depois
    assert api.desatualizada(montar(), {"1": {d1: "X", d2: "F"}})  # férias retiradas
    assert api.desatualizada(montar(fechado=d1), cel) and not api.desatualizada(montar(fechado=d2), cel)
    assert api.desatualizada(montar(), {**cel, "2": {}})  # alguém saiu do quadro


def test_cenarios_salvos_guardam_a_origem_e_respeitam_a_gestora(cliente):
    origem = {"unidade": "Sul", "nome": "Janeiro", "ano": 2027, "mes": 1}
    for unidade, cenario in (("Sul", {}), ("Norte", {"origem": origem})):
        corpo = {"nome": "Janeiro", "unidade": unidade, "ano": 2027, "mes": 1, "cenario": cenario, "celulas": {}}
        cadastro.salvar_simulacao("Janeiro", unidade, 2027, 1, api.Simulacao(**corpo).model_dump())
    criar(cliente, "chefe@empresa.com.br", "admin")
    entrar(cliente, "chefe@empresa.com.br")
    todos = {s["unidade"]: s for s in cliente.get("/api/simulacoes").json()}
    assert todos["Norte"]["cenario"]["origem"] == origem and todos["Sul"]["cenario"]["origem"] is None
    criar(cliente, "g@empresa.com.br", "gestora", ["Sul"])
    entrar(cliente, "g@empresa.com.br")
    assert [s["unidade"] for s in cliente.get("/api/simulacoes").json()] == ["Sul"]
    assert cliente.get(f"/api/simulacoes/{todos['Norte']['id']}").status_code == 404


def test_auditoria_diz_quem_fez(cliente):
    dp = criar(cliente, "dp@empresa.com.br", "dp")
    criar(cliente, "g@empresa.com.br", "gestora", ["Sul"])
    entrar(cliente, dp)
    corpo = {"nome": "Janeiro", "unidade": "Norte", "ano": 2027, "mes": 1, "cenario": {}, "celulas": {}}
    a, b = (cliente.post("/api/simulacoes", json={**corpo, "nome": n}).json()["id"] for n in ("A", "B"))
    cliente.post(f"/api/simulacoes/{a}/base")
    cliente.post(f"/api/simulacoes/{b}/base")
    assert cliente.delete(f"/api/simulacoes/{b}").status_code == 200
    assert cliente.delete(f"/api/simulacoes/{b}").status_code == 404
    onde = {"unidade": "Norte", "ano": 2027, "mes": 1}
    log = cliente.get("/api/auditoria", params=onde).json()
    assert [(x["acao"], x["cenario"]) for x in log] == [("excluiu", "B"), ("aprovou", "B"), ("aprovou", "A"), ("salvou", "B"), ("salvou", "A")]
    assert {x["email"] for x in log} == {dp} and log[0]["detalhe"] == "era a escala aprovada" and "“A”" in log[1]["detalhe"]
    assert cliente.get("/api/simulacoes").json()[0]["criada_por"] == "Dp"
    entrar(cliente, "g@empresa.com.br")
    assert cliente.get("/api/auditoria", params=onde).status_code == 403
    assert cliente.get("/api/auditoria", params={**onde, "unidade": "Sul"}).json() == []


def test_email_do_convite(cliente, monkeypatch):
    """HTML e versão em texto; nome com HTML não vira código; falha no envio não perde o acesso criado."""
    enviados = []

    class Smtp:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def starttls(self): pass
        def send_message(self, m): enviados.append(m)
    chefe = criar(cliente, "chefe@empresa.com.br", "admin")
    entrar(cliente, chefe)
    monkeypatch.setattr(usuarios, "env", lambda nome, padrao=None: {"SMTP_HOST": "x", "EMAIL_REMETENTE": "s@x"}.get(nome, padrao))
    monkeypatch.setattr(usuarios.smtplib, "SMTP", Smtp)
    corpo = {"email": "nova@empresa.com.br", "nome": "<b>Nova</b> Pessoa", "papel": "gestora", "unidades": ["Sul"]}
    assert cliente.post("/api/usuarios", json=corpo).json() == {"enviado": True, "link": None}
    m = enviados[0]
    texto, html = m.get_body(("plain",)).get_content(), m.get_body(("html",)).get_content()
    assert "Chefe convidou você" in texto and "definir-senha?token=" in texto and "definir-senha?token=" in html
    assert "<b>Nova</b>" not in html and "&lt;b&gt;Nova" in html
    nova = next(u for u in cliente.get("/api/usuarios").json()["usuarios"] if u["pendente"])
    assert nova["convite_ate"] > usuarios.agora()

    def falha(*a, **k): raise OSError("sem rede")
    monkeypatch.setattr(usuarios.smtplib, "SMTP", falha)
    r = cliente.post("/api/usuarios", json={**corpo, "email": "outra@empresa.com.br"})
    assert r.status_code == 200 and r.json() == {"enviado": False, "link": None}
    assert usuarios.por_email("outra@empresa.com.br")


def test_gestor_nao_ve_ausencias_nem_regras_de_outra_unidade(cliente):
    criar(cliente, "adm@empresa.com.br", "admin")
    criar(cliente, "g@empresa.com.br", "gestora", ["Sul"])
    hoje = dt.date.today().isoformat()
    for quem in ("1", "2"):  # 1 = Ana, Sul; 2 = Bia, Norte
        cadastro.adicionar_indisponibilidade(quem, hoje, hoje, "Atestado")
    ausentes = lambda: [x["unidade"] for x in cliente.get("/api/indisponibilidades").json()["itens"]]
    entrar(cliente, "adm@empresa.com.br")
    assert sorted(ausentes()) == ["Norte", "Sul"]
    entrar(cliente, "g@empresa.com.br")
    assert ausentes() == ["Sul"]
    assert cliente.get("/api/config").status_code == cliente.get("/api/pendencias").status_code == 403
