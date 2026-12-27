"""Login e permissões da API. Toda rota /api exige sessão, menos as de entrar, criar senha e esqueci a senha.

Papéis: admin (tudo), dp (monta, salva e aprova escalas; férias e pedidos), gestora (consulta só as unidades
dela e lança pedidos de folga da equipe). A regra fica aqui, num lugar só; as telas só escondem o que não vale.
"""
import json
import re

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import usuarios

COOKIE = "sessao"
PUBLICAS = {"/api/auth/entrar", "/api/auth/esqueci", "/api/auth/definir-senha", "/api/auth/link"}
# (método, padrão do caminho) → papéis que podem. O que não está aqui e é GET vale para todos os logados.
SO_ADMIN = [("PUT", r"/api/config"), ("PUT", r"/api/unidades/.+"), ("POST", r"/api/importar-.+"),
            ("*", r"/api/usuarios.*"), ("*", r"/api/exemplo"), ("PUT", r"/api/aparencia")]
DP = [("POST", r"/api/simulacoes.*"), ("DELETE", r"/api/simulacoes/.+"), ("*", r"/api/expediente"),
      ("*", r"/api/pessoas.*"), ("PUT", r"/api/setores"), ("PUT", r"/api/datas"), ("GET", r"/api/config"), ("GET", r"/api/pendencias")]
TODOS_POST = {"/api/escala/gerar", "/api/escala/validar", "/api/exportar-xlsx", "/api/auth/sair", "/api/erro-tela"}

router = APIRouter()


def _casa(regras, metodo, caminho):
    return any((m == "*" or m == metodo) and re.fullmatch(p, caminho) for m, p in regras)


async def checar(request: Request, call_next):
    caminho, metodo = request.url.path, request.method
    if not caminho.startswith("/api") or caminho in PUBLICAS:
        return await call_next(request)
    u = usuarios.sessao(request.cookies.get(COOKIE))
    if not u:
        return JSONResponse({"detail": "Entre para continuar."}, 401)
    negar = lambda: JSONResponse({"detail": "Seu acesso não permite esta ação."}, 403)
    if _casa(SO_ADMIN, metodo, caminho) and u["papel"] != "admin":
        return negar()
    if _casa(DP, metodo, caminho) and u["papel"] == "gestora":
        return negar()
    if u["papel"] == "gestora":
        if metodo != "GET" and caminho not in TODOS_POST and not caminho.startswith("/api/indisponibilidades"):
            return negar()
        # Gestora só vê as unidades dela: confere a unidade na URL ou no corpo.
        un = request.query_params.get("unidade")
        if un is None and metodo == "POST" and caminho in ("/api/escala/gerar", "/api/escala/validar"):
            try:
                un = json.loads(await request.body() or b"{}").get("unidade")
            except ValueError:
                un = None
        if un is not None and un not in u["unidades"]:
            return negar()
    request.state.usuario = u
    return await call_next(request)


def usuario(request: Request):
    return request.state.usuario


# ------------------------------------------------------------------ rotas de login
class Entrada(BaseModel):
    email: str
    senha: str


class NovaSenha(BaseModel):
    token: str
    senha: str


class Email(BaseModel):
    email: str


@router.post("/api/auth/entrar")
def entrar(e: Entrada, response: Response, request: Request):
    try:
        token = usuarios.entrar(e.email, e.senha)
    except PermissionError as x:
        raise HTTPException(401, str(x))
    response.set_cookie(COOKIE, token, max_age=int(usuarios.SESSAO.total_seconds()), httponly=True, samesite="lax",
                        secure=request.url.scheme == "https" or usuarios.env("APP_URL", "").startswith("https"))
    return usuarios.sessao(token)


@router.post("/api/auth/sair")
def sair(request: Request, response: Response):
    usuarios.sair(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/api/auth/eu")
def eu(request: Request):
    return usuario(request)


@router.get("/api/auth/link")
def link(token: str):
    """Para a tela de criar senha: de quem é o link e se ainda vale."""
    lido = usuarios.ler_token(token)
    if not lido:
        raise HTTPException(410, "Link expirado ou já usado. Peça um novo na tela de login.")
    u, tipo = lido
    return {"email": u["email"], "nome": u["nome"], "tipo": tipo}


@router.post("/api/auth/definir-senha")
def definir_senha(n: NovaSenha):
    try:
        return {"email": usuarios.definir_senha(n.token, n.senha)}
    except ValueError as x:
        raise HTTPException(400, str(x))


@router.post("/api/auth/esqueci")
def esqueci(e: Email):
    try:
        usuarios.esqueci(e.email)
    except OSError:
        raise HTTPException(503, "Não foi possível enviar o e-mail agora. Tente de novo ou fale com o administrador.")
    return {"ok": True}


# ------------------------------------------------------------------ gestão de usuários (só admin)
class Convite(BaseModel):
    email: str
    nome: str
    papel: str
    unidades: list[str] = []


class Alteracao(BaseModel):
    nome: str | None = None
    papel: str | None = None
    unidades: list[str] | None = None
    ativo: bool | None = None


@router.get("/api/usuarios")
def listar():
    return {"usuarios": usuarios.listar(), "papeis": usuarios.PAPEIS, "email_configurado": bool(usuarios.env("SMTP_HOST"))}


@router.post("/api/usuarios")
def convidar(c: Convite, request: Request):
    try:
        return usuarios.convidar(c.email, c.nome, c.papel, c.unidades, por=usuario(request)["email"])
    except ValueError as x:
        raise HTTPException(400, str(x))
    except OSError:
        return {"enviado": False, "link": None}  # o acesso já foi criado: a tela avisa e oferece reenviar


@router.put("/api/usuarios/{uid}")
def alterar(uid: int, a: Alteracao):
    try:
        usuarios.atualizar(uid, **a.model_dump(exclude_unset=True))
    except ValueError as x:
        raise HTTPException(400, str(x))
    return {"ok": True}


@router.post("/api/usuarios/{uid}/reenviar")
def reenviar(uid: int):
    u = next((x for x in usuarios.listar() if x["id"] == uid), None)
    if not u:
        raise HTTPException(404, "Usuário não encontrado.")
    try:
        return usuarios.enviar_link(uid, "convite" if u["pendente"] else "senha")
    except OSError:
        raise HTTPException(503, "Não foi possível enviar o e-mail agora.")
