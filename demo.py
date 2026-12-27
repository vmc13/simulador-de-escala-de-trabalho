"""Empresa fictícia para demonstração: 3 unidades, 1 ano de movimento e um administrador. Só roda com o banco vazio.

Uso: .venv/Scripts/python demo.py   (entra com demo@exemplo.com.br e a senha de DEMO_SENHA no .env)
"""
import datetime as dt
import random
import sys

import cadastro
import usuarios

NOMES = "Ana Bruno Carla Diego Elisa Fábio Gabi Heitor Iara João Karen Lucas Marina Nuno Olga Paulo Rita Sérgio Tânia Vitor".split()
SOBRENOMES = "Almeida Barros Costa Dias Esteves Farias Gomes Lima Moraes Nunes Pires Ramos".split()
EQUIPES = [("Centro", "Atendimento", 9, "Seg-dom 10:00-18:20"), ("Centro", "Caixa", 4, "Seg-dom 10:00-18:20"), ("Centro", "Estoque", 4, "Seg-dom 08:00-16:20"),
           ("Norte", "Atendimento", 6, "Seg-dom 10:00-18:20"), ("Norte", "Caixa", 3, "Seg-dom 10:00-18:20"),
           ("Centro", "Portaria", 4, "12x36 07:00-19:00"),
           ("Escritório", "Administrativo", 5, "Seg-sex 08:00-17:00")]


def dados():
    """Equipe, movimento e mínimos fictícios. A marca `exemplo` deixa apagar tudo de uma vez pela tela."""
    sorte, hoje = random.Random(7), dt.date.today()
    nomes = sorte.sample([f"{n} {s}" for n in NOMES for s in SOBRENOMES], sum(e[2] for e in EQUIPES))
    linhas = ["nome;unidade;setor;turno;sexo"]
    for unidade, setor, n, turno in EQUIPES:
        linhas += [f"{nomes.pop()};{unidade};{setor};{turno};{sorte.choice('FM')}" for _ in range(n)]
    cadastro.importar_pessoas("\n".join(linhas).encode(), "demo.csv")
    linhas = ["data;unidade;quantidade"]
    for k in range(400, 0, -1):
        d = hoje - dt.timedelta(days=k)
        for unidade, base in (("Centro", 180), ("Norte", 110)):
            linhas.append(f"{d};{unidade};{round(base * (1, .95, 1, 1.1, 1.35, 1.6, 1.2)[d.weekday()] * sorte.uniform(.9, 1.1))}")
    cadastro.importar_movimento("\n".join(linhas).encode(), "demo.csv")
    for codigo, unidade, cidade in (("001", "Centro", "Campinas/SP"), ("002", "Norte", "Sumaré/SP"), ("ADM", "Escritório", "Campinas/SP")):
        cadastro.atualizar_unidade(unidade, codigo=codigo, razao_social="Empresa de Exemplo Ltda", cidade=cidade)
    cadastro.atualizar_unidade("Escritório", tipo="outro")
    cadastro.salvar_config("minimo_geral", {"Atendimento": [3] * 7, "Caixa": [1] * 7, "Estoque": [1] * 7, "Portaria": [1] * 7})
    cadastro.salvar_produtividade({"Atendimento": 45, "Caixa": 110})
    cadastro.salvar_config("exemplo", True)


def criar(senha):
    dados()
    link = usuarios.convidar("demo@exemplo.com.br", "Pessoa Demonstração", "admin")["link"]
    if link:  # com SMTP configurado o convite vai por e-mail
        usuarios.definir_senha(link.split("token=")[1], senha)


if __name__ == "__main__":
    if cadastro.colaboradores() or usuarios.listar():
        sys.exit("O banco já tem dados: a demonstração só entra num banco vazio.")
    senha = usuarios.env("DEMO_SENHA")
    if not senha:
        sys.exit("Defina DEMO_SENHA no .env (8 caracteres ou mais).")
    usuarios.valida_senha(senha)
    criar(senha)
    print("Pronto.")
