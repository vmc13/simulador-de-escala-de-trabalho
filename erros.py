"""Erros da API, num lugar só: o que a pessoa lê na tela (`detail`, sempre em português) e o que fica no registro.

Previsto (ValueError do cadastro, HTTPException): a rota responde 4xx com a explicação. Não previsto: a pessoa recebe um código curto
e o registro guarda o mesmo código com o erro completo, em `erros.log`, ao lado do banco. O corpo do pedido nunca é registrado: tem dado pessoal.
"""
import glob
import logging
import os
import sqlite3
import uuid
from logging.handlers import RotatingFileHandler

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

import cadastro

log = logging.getLogger("quadraturno")
CAMPOS = {"ano": "ano", "mes": "mês", "nome": "nome", "email": "e-mail", "arquivo": "arquivo", "inicio": "início", "fim": "fim", "intervalo": "intervalo",
          "ids": "pessoas escolhidas", "senha": "senha", "unidade": "unidade"}
MOTIVOS = {"missing": "é obrigatório", "greater_than_equal": "precisa ser no mínimo {ge}", "less_than_equal": "precisa ser no máximo {le}",
           "int_parsing": "precisa ser um número inteiro", "int_type": "precisa ser um número inteiro", "too_short": "não pode ficar vazio"}
REINICIAR = "O sistema foi atualizado, mas o servidor ainda está com a versão anterior. É preciso reiniciar a API."


def _codigo_no_disco():
    return max(os.path.getmtime(f) for f in glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), "*.py")))


NO_INICIO = _codigo_no_disco()


def desatualizado():
    """Os arquivos mudaram depois que este processo começou: tela nova com servidor antigo dá erros sem sentido."""
    return _codigo_no_disco() > NO_INICIO


def registrar(codigo, onde, usuario=None, exc=None, texto=""):
    if not log.handlers:  # na primeira vez, para o arquivo ficar ao lado do banco em uso
        log.setLevel(logging.INFO)
        formato = logging.Formatter("%(asctime)s %(levelname)s %(message)s")
        for h in (logging.StreamHandler(), RotatingFileHandler(os.path.join(os.path.dirname(os.path.abspath(cadastro.DB)), "erros.log"),
                                                               maxBytes=1_000_000, backupCount=3, encoding="utf-8", delay=True)):
            h.setFormatter(formato)
            log.addHandler(h)
    log.error("[%s] %s usuário=%s %s", codigo, onde, usuario or "-", texto, exc_info=exc)


async def _nao_previsto(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception as e:
        codigo = uuid.uuid4().hex[:6].upper()
        u = getattr(request.state, "usuario", None)
        registrar(codigo, f"{request.method} {request.url.path}", u and u["id"], e)
        if desatualizado():
            return JSONResponse({"detail": REINICIAR, "codigo": codigo}, 503)
        if isinstance(e, sqlite3.OperationalError):
            return JSONResponse({"detail": f"O banco de dados não respondeu. Tente de novo em instantes. Se continuar, avise quem cuida do sistema (código {codigo}).", "codigo": codigo}, 503)
        return JSONResponse({"detail": f"Algo deu errado no servidor. Tente de novo. Se continuar, avise quem cuida do sistema (código {codigo}).", "codigo": codigo}, 500)


async def _http(request: Request, e: HTTPException):
    detalhe = e.detail
    if detalhe in ("Not Found", "Method Not Allowed"):  # rota que não existe, e não um registro que sumiu
        detalhe = REINICIAR if desatualizado() else "Esta função não existe nesta versão do servidor."
    return JSONResponse({"detail": detalhe}, e.status_code, headers=e.headers)


async def _campos(request: Request, e: RequestValidationError):
    x = e.errors()[0]
    campo = next((CAMPOS[p] for p in reversed(x["loc"]) if p in CAMPOS), None)
    motivo = MOTIVOS.get(x["type"], "tem um valor inválido").format(**{k: v for k, v in (x.get("ctx") or {}).items() if k in ("ge", "le")})
    return JSONResponse({"detail": f"O campo {campo} {motivo}." if campo else "Algum campo está faltando ou tem um valor inválido. Confira e tente de novo."}, 422)


async def _entrada(request: Request, e: cadastro.EntradaInvalida):
    return JSONResponse({"detail": str(e)}, 400)


def instalar(app):
    """Chamar depois dos outros middlewares: o último é o mais de fora e pega os erros de todos."""
    app.middleware("http")(_nao_previsto)
    app.exception_handler(HTTPException)(_http)
    app.exception_handler(RequestValidationError)(_campos)
    app.exception_handler(cadastro.EntradaInvalida)(_entrada)
