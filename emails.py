"""Os e-mails do sistema: convite e troca de senha.

HTML de e-mail é à moda antiga de propósito (tabelas e estilo em cada elemento): Outlook e Gmail ignoram o resto.
Todo e-mail tem também a versão em texto puro.
Ver sem enviar: `python emails.py` grava email-convite.html e email-senha.html na pasta temporária.
"""
import datetime as dt
import os
from html import escape

MARCA = "Quadraturno"
COR, COR_ESCURA, PRETO, CINZA, LINHA, FUNDO = "#2F7DB8", "#175A8C", "#10202E", "#57646F", "#DCE4EA", "#F2F6F9"
FONTE = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;"

# O que cada papel faz, em frases curtas (a tela de Usuários diz o mesmo).
PODE = {
    "admin": ["Montar, comparar e aprovar as escalas de todas as unidades", "Definir regras, mínimos e preferências", "Convidar pessoas e cuidar dos acessos"],
    "dp": ["Montar, comparar e aprovar as escalas de todas as unidades", "Lançar férias, afastamentos e pedidos de folga", "Ver a previsão de movimento e o histórico"],
    "gestora": ["Ver a escala do mês da sua unidade", "Acompanhar a previsão de movimento e o histórico", "Lançar os pedidos de folga da equipe"],
}


def _p(txt, estilo=""):
    return f'<p style="margin:0 0 16px;{FONTE}font-size:16px;line-height:1.55;color:{PRETO};{estilo}">{txt}</p>'


def _pagina(titulo, resumo, miolo, botao, link, validade, rodape):
    """Moldura comum. `resumo` é a linha que aparece ao lado do assunto na caixa de entrada."""
    link = escape(link, quote=True)
    return f"""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>{titulo}</title></head>
<body style="margin:0;padding:0;background:{FUNDO};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">{resumo}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{FUNDO}"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="max-width:560px;border:1px solid {LINHA};border-radius:14px;overflow:hidden;">
<tr><td height="6" bgcolor="{COR}" style="height:6px;line-height:6px;font-size:0;">&nbsp;</td></tr>
<tr><td style="padding:28px 32px 0;">
<div style="{FONTE}font-size:22px;font-weight:700;color:{COR_ESCURA};">{MARCA}</div>
</td></tr>
<tr><td style="padding:28px 32px 8px;">
<h1 style="margin:0 0 14px;{FONTE}font-size:26px;line-height:1.25;font-weight:700;color:{PRETO};">{titulo}</h1>
{miolo}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 14px;"><tr>
<td bgcolor="{COR_ESCURA}" style="border-radius:10px;"><a href="{link}" style="display:inline-block;padding:14px 28px;{FONTE}font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:10px;">{botao}</a></td>
</tr></table>
{_p(validade, f"font-size:14px;color:{CINZA};")}
</td></tr>
<tr><td style="padding:16px 32px 28px;border-top:1px solid {LINHA};">
{_p(f'O botão não abriu? Copie este endereço no navegador:<br><a href="{link}" style="color:{COR_ESCURA};word-break:break-all;">{link}</a>', f"font-size:13px;color:{CINZA};")}
{_p(rodape, f"margin:0;font-size:13px;color:{CINZA};")}
</td></tr></table>
</td></tr></table></body></html>"""


def _ate(expira):
    return f"{expira:%d/%m} às {expira:%H:%M}"


def convite(nome, email, papel, papel_nome, unidades, link, expira, por=None):
    """(assunto, texto, html). `por`: nome de quem convidou."""
    primeiro = (nome.split() or [email])[0]
    quem = f"{por} convidou você" if por else "Você recebeu um convite"
    lojas = ", ".join(unidades) if papel == "gestora" else "Todas"
    assunto = f"{primeiro}, seu acesso ao {MARCA}"
    pode = PODE.get(papel, [])
    texto = (f"Olá, {primeiro}.\n\n{quem} para o {MARCA}, onde montamos e acompanhamos as escalas das unidades.\n\n"
             f"Seu perfil: {papel_nome}\nUnidades: {lojas}\nVocê entra com: {email}\n\nCom ele você pode:\n" + "".join(f"- {x}\n" for x in pode)
             + f"\nCrie sua senha neste link (vale até {_ate(expira)}):\n{link}\n\nNão esperava este convite? Ignore este e-mail.")
    linha = lambda r, v: (f'<tr><td style="padding:5px 16px 5px 0;{FONTE}font-size:14px;color:{CINZA};white-space:nowrap;vertical-align:top;">{r}</td>'
                          f'<td style="padding:5px 0;{FONTE}font-size:14px;font-weight:600;color:{PRETO};">{escape(v)}</td></tr>')
    miolo = (_p(f"{escape(quem)} para o {MARCA}, onde montamos e acompanhamos as escalas das unidades. Falta só criar a sua senha.")
             + f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{FUNDO}" style="border-radius:10px;margin:0 0 20px;"><tr><td style="padding:12px 18px;">'
             + '<table role="presentation" cellpadding="0" cellspacing="0" border="0">'
             + linha("Seu perfil", papel_nome) + linha("Unidades", lojas) + linha("Você entra com", email) + "</table></td></tr></table>"
             + _p("Com ele você pode:", "margin-bottom:6px;font-weight:600;")
             + f'<ul style="margin:0;padding:0 0 0 20px;{FONTE}font-size:15px;line-height:1.7;color:{PRETO};">' + "".join(f"<li>{x}</li>" for x in pode) + "</ul>")
    html = _pagina(f"Olá, {escape(primeiro)}!", f"{escape(quem)}. Crie sua senha para entrar.", miolo, "Criar minha senha", link,
                   f"O convite vale até <b>{_ate(expira)}</b> e só funciona uma vez.", "Não esperava este convite? É só ignorar este e-mail.")
    return assunto, texto, html


def troca_senha(nome, link, expira):
    primeiro = (nome.split() or ["você"])[0]
    texto = (f"Olá, {primeiro}.\n\nRecebemos um pedido para trocar a sua senha do {MARCA}. Use este link (vale até {_ate(expira)}):\n{link}\n\n"
             "Se não foi você, ignore este e-mail: sua senha continua a mesma.")
    html = _pagina("Vamos trocar a sua senha", "Use o link para criar uma senha nova.",
                   _p(f"Olá, {escape(primeiro)}. Recebemos um pedido para trocar a sua senha do {MARCA}. Clique no botão e crie uma nova."),
                   "Criar senha nova", link, f"O link vale até <b>{_ate(expira)}</b> e só funciona uma vez.",
                   "Não foi você? É só ignorar este e-mail: sua senha continua a mesma.")
    return f"Troca de senha do {MARCA}", texto, html


if __name__ == "__main__":
    import tempfile
    exemplo = dt.datetime.now() + dt.timedelta(hours=48)
    url = "https://exemplo/definir-senha?token=EXEMPLO"
    for arq, (_, _, html) in {"email-convite": convite("Maria Souza", "maria@exemplo.com", "gestora", "Gestor", ["Centro", "Norte"], url, exemplo, "Ana"),
                              "email-senha": troca_senha("Maria Souza", url, exemplo)}.items():
        destino = os.path.join(tempfile.gettempdir(), arq + ".html")
        open(destino, "w", encoding="utf-8").write(html)
        print(destino)
