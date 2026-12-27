"""Usuários, senhas, convites e sessões.

- Ninguém se cadastra sozinho: um administrador convida pelo e-mail, a pessoa recebe um link e cria a própria senha.
  Esqueceu a senha: pede um link novo na tela de login. Os links valem 48 h (convite) ou 1 h (troca) e são de uso único.
- Senha com scrypt (biblioteca padrão); tokens de convite e de sessão guardados só como hash (SHA-256).
- O e-mail sai por SMTP; sem SMTP configurado, o link aparece para o administrador copiar.
- Primeiro administrador: `python usuarios.py convidar email@empresa.com.br "Nome" admin` (mostra o link).
- Testar o e-mail: `python usuarios.py testar-email email@empresa.com.br`.
"""
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import sys
import time
from email.message import EmailMessage

import cadastro
import emails

PAPEIS = {"admin": "Administrador", "dp": "DP", "gestora": "Gestor"}
VALIDADE = {"convite": dt.timedelta(hours=48), "senha": dt.timedelta(hours=1)}
SESSAO = dt.timedelta(hours=12)
SENHA_MIN = 8

ESQUEMA = """
create table if not exists usuario (
  id integer primary key, email text unique, nome text, papel text, unidades text default '[]',
  senha text, ativo integer default 1, criado_em text, convidado_por text, ultimo_acesso text
);
create table if not exists usuario_token (
  hash text primary key, usuario integer, tipo text, expira_em text, usado_em text
);
create table if not exists usuario_sessao (hash text primary key, usuario integer, expira_em text);
"""


def conectar():
    con = cadastro.conectar()
    con.executescript(ESQUEMA)
    return con


def env(nome, padrao=None):
    if os.environ.get(nome):
        return os.environ[nome]
    arq = os.path.join(cadastro.PASTA, ".env")
    if os.path.exists(arq):
        for linha in open(arq, encoding="utf-8"):
            if linha.startswith(nome + "="):
                return linha.split("=", 1)[1].strip() or padrao
    return padrao


agora = lambda: dt.datetime.now().isoformat(timespec="seconds")
_hash = lambda token: hashlib.sha256(token.encode()).hexdigest()


# ------------------------------------------------------------------ senha
def hash_senha(senha):
    sal = secrets.token_bytes(16)
    h = hashlib.scrypt(senha.encode(), salt=sal, n=2 ** 14, r=8, p=1)
    return f"scrypt${sal.hex()}${h.hex()}"


def confere_senha(senha, guardada):
    try:
        _, sal, h = guardada.split("$")
    except (AttributeError, ValueError):
        return False
    calc = hashlib.scrypt(senha.encode(), salt=bytes.fromhex(sal), n=2 ** 14, r=8, p=1)
    return hmac.compare_digest(calc.hex(), h)


def valida_senha(senha):
    if len(senha or "") < SENHA_MIN:
        raise ValueError(f"A senha precisa ter pelo menos {SENHA_MIN} caracteres.")
    if senha.isdigit() or senha.isalpha():
        raise ValueError("Use letras e números na senha.")


# ------------------------------------------------------------------ usuários
def _publico(r):
    return {"id": r["id"], "email": r["email"], "nome": r["nome"], "papel": r["papel"], "papel_nome": PAPEIS.get(r["papel"]),
            "unidades": json.loads(r["unidades"] or "[]"), "ativo": bool(r["ativo"]), "pendente": not r["senha"],
            "criado_em": r["criado_em"], "ultimo_acesso": r["ultimo_acesso"]}


def listar():
    with conectar() as con:
        # Até quando vale o convite em aberto; sem linha, venceu ou já foi usado.
        convites = dict(con.execute("select usuario, max(expira_em) from usuario_token where tipo='convite' and usado_em is null group by usuario").fetchall())
        return [{**_publico(r), "convite_ate": convites.get(r["id"])} for r in con.execute("select * from usuario order by ativo desc, nome")]


def por_email(email):
    with conectar() as con:
        return con.execute("select * from usuario where email=?", (email.strip().lower(),)).fetchone()


def _checa(email, papel, unidades):
    email = (email or "").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ValueError("E-mail inválido.")
    dominio = env("EMAIL_DOMINIO")  # opcional: só aceita e-mails da empresa
    if dominio and not email.endswith("@" + dominio.lower()):
        raise ValueError(f"Use um e-mail @{dominio}.")
    if papel not in PAPEIS:
        raise ValueError("Papel inválido.")
    if papel == "gestora" and not unidades:
        raise ValueError("Escolha ao menos uma unidade para o gestor.")
    return email


def convidar(email, nome, papel, unidades=(), por=None):
    """Cria o usuário (sem senha) e devolve o link de convite."""
    email = _checa(email, papel, unidades)
    with conectar() as con:
        if con.execute("select 1 from usuario where email=?", (email,)).fetchone():
            raise ValueError("Esse e-mail já está cadastrado.")
        uid = con.execute("insert into usuario (email, nome, papel, unidades, criado_em, convidado_por) values (?,?,?,?,?,?)",
                          (email, nome.strip(), papel, json.dumps(list(unidades), ensure_ascii=False), agora(), por)).lastrowid
    return enviar_link(uid, "convite")


def atualizar(uid, papel=None, unidades=None, ativo=None, nome=None):
    with conectar() as con:
        r = con.execute("select * from usuario where id=?", (uid,)).fetchone()
        if not r:
            raise ValueError("Usuário não encontrado.")
        papel = papel or r["papel"]
        unidades = json.loads(r["unidades"] or "[]") if unidades is None else unidades
        _checa(r["email"], papel, unidades)
        if r["papel"] == "admin" and (papel != "admin" or ativo is False):
            if con.execute("select count(*) from usuario where papel='admin' and ativo=1").fetchone()[0] <= 1:
                raise ValueError("É preciso manter pelo menos um administrador ativo.")
        con.execute("update usuario set papel=?, unidades=?, ativo=?, nome=? where id=?",
                    (papel, json.dumps(unidades, ensure_ascii=False), int(r["ativo"] if ativo is None else ativo),
                     nome.strip() if nome else r["nome"], uid))
        if ativo is False:
            con.execute("delete from usuario_sessao where usuario=?", (uid,))


# ------------------------------------------------------------------ links (convite e troca de senha)
def novo_token(uid, tipo):
    """O link novo invalida o anterior do mesmo tipo. Devolve (token, quando expira)."""
    token, expira = secrets.token_urlsafe(32), dt.datetime.now() + VALIDADE[tipo]
    with conectar() as con:
        con.execute("update usuario_token set usado_em=? where usuario=? and tipo=? and usado_em is null", (agora(), uid, tipo))
        con.execute("insert into usuario_token values (?,?,?,?,null)",
                    (_hash(token), uid, tipo, expira.isoformat(timespec="seconds")))
    return token, expira


def ler_token(token):
    """Usuário e tipo do link, se ainda vale."""
    with conectar() as con:
        t = con.execute("select * from usuario_token where hash=?", (_hash(token or ""),)).fetchone()
        if not t or t["usado_em"] or t["expira_em"] < agora():
            return None
        u = con.execute("select * from usuario where id=? and ativo=1", (t["usuario"],)).fetchone()
    return (u, t["tipo"]) if u else None


def definir_senha(token, senha):
    lido = ler_token(token)
    if not lido:
        raise ValueError("Link expirado ou já usado. Peça um novo.")
    valida_senha(senha)
    u, _ = lido
    with conectar() as con:
        con.execute("update usuario set senha=? where id=?", (hash_senha(senha), u["id"]))
        con.execute("update usuario_token set usado_em=? where hash=?", (agora(), _hash(token)))
        con.execute("delete from usuario_sessao where usuario=?", (u["id"],))  # troca de senha derruba as sessões antigas
    return u["email"]


def enviar_link(uid, tipo):
    """Gera o link e manda por e-mail. Devolve {enviado, link}: o link só volta quando não há SMTP (para copiar)."""
    with conectar() as con:
        u = con.execute("select * from usuario where id=?", (uid,)).fetchone()
    token, expira = novo_token(uid, tipo)
    link = f"{env('APP_URL', 'http://localhost:3000').rstrip('/')}/definir-senha?token={token}"
    if tipo == "convite":
        quem = por_email(u["convidado_por"] or "")
        assunto, corpo, html = emails.convite(u["nome"], u["email"], u["papel"], PAPEIS[u["papel"]], json.loads(u["unidades"] or "[]"),
                                              link, expira, quem["nome"] if quem else None)
    else:
        assunto, corpo, html = emails.troca_senha(u["nome"], link, expira)
    enviado = enviar_email(u["email"], assunto, corpo, html)
    return {"enviado": enviado, "link": None if enviado else link}


def enviar_email(para, assunto, corpo, html=None):
    """SMTP com STARTTLS (ex.: smtp.gmail.com:587 com senha de app). Sem configuração, não envia e devolve False."""
    host = env("SMTP_HOST")
    if not host:
        return False
    msg = EmailMessage()
    msg["From"] = env("EMAIL_REMETENTE") or env("SMTP_USUARIO")
    msg["To"], msg["Subject"] = para, assunto
    msg.set_content(corpo)
    if html:
        msg.add_alternative(html, subtype="html")
    with smtplib.SMTP(host, int(env("SMTP_PORTA", "587")), timeout=30) as s:
        s.starttls()
        if env("SMTP_USUARIO"):
            s.login(env("SMTP_USUARIO"), env("SMTP_SENHA"))
        s.send_message(msg)
    return True


def esqueci(email):
    """Sempre responde igual (não revela quem tem cadastro)."""
    r = por_email(email or "")
    if r and r["ativo"] and r["senha"]:
        enviar_link(r["id"], "senha")


# ------------------------------------------------------------------ login e sessão
_tentativas = {}  # e-mail → horários das falhas recentes. ponytail: em memória; some ao reiniciar a API


def entrar(email, senha):
    email = (email or "").strip().lower()
    falhas = [t for t in _tentativas.get(email, []) if t > time.time() - 900]
    if len(falhas) >= 5:
        raise PermissionError("Muitas tentativas. Espere 15 minutos ou troque a senha.")
    r = por_email(email)
    if not r or not r["ativo"] or not confere_senha(senha or "", r["senha"]):
        _tentativas[email] = falhas + [time.time()]
        raise PermissionError("E-mail ou senha incorretos.")
    _tentativas.pop(email, None)
    token = secrets.token_urlsafe(32)
    with conectar() as con:
        con.execute("delete from usuario_sessao where expira_em<?", (agora(),))
        con.execute("insert into usuario_sessao values (?,?,?)", (_hash(token), r["id"], (dt.datetime.now() + SESSAO).isoformat(timespec="seconds")))
        con.execute("update usuario set ultimo_acesso=? where id=?", (agora(), r["id"]))
    return token


def sessao(token):
    if not token:
        return None
    with conectar() as con:
        r = con.execute("select u.* from usuario_sessao s join usuario u on u.id=s.usuario "
                        "where s.hash=? and s.expira_em>=? and u.ativo=1", (_hash(token), agora())).fetchone()
    return _publico(r) if r else None


def sair(token):
    with conectar() as con:
        con.execute("delete from usuario_sessao where hash=?", (_hash(token or ""),))


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "convidar":
        papel = sys.argv[4] if len(sys.argv) > 4 else "admin"
        r = convidar(sys.argv[2], sys.argv[3], papel)
        print("Convite enviado por e-mail." if r["enviado"] else f"Sem SMTP configurado. Link (vale 48 h):\n{r['link']}")
    elif len(sys.argv) == 3 and sys.argv[1] == "testar-email":
        try:
            ok = enviar_email(sys.argv[2], f"Teste do {emails.MARCA}", "Se você recebeu, o envio de e-mail está funcionando.")
            print("Enviado. Confira a caixa de entrada (e o spam)." if ok else "SMTP_HOST não configurado: nada foi enviado.")
        except (OSError, smtplib.SMTPException) as e:
            print(f"Falhou: {e}")
    else:
        print('Uso: python usuarios.py convidar email@empresa.com.br "Nome" [admin|dp|gestora]\n'
              '     python usuarios.py testar-email email@empresa.com.br')
