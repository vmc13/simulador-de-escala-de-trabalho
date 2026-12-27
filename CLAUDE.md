# Quadraturno

Sistema de escalas de trabalho para empresas de qualquer ramo, vendido como produto. Monta a escala do mês por unidade e setor, respeitando a lei trabalhista brasileira e o movimento previsto. **Sem integração com sistemas de clientes**: tudo entra por planilha. Nada de nome, dado ou regra de um cliente específico no código.

## Como os dados entram (Configurações → Dados)
- **Pessoas** (`cadastro.importar_pessoas`): nome, unidade, setor, turno; opcionais matricula, cargo, sexo, admissao, intervalo. Unidades e setores nascem da planilha: nada de lista fixa no código. A planilha substitui a lista atual. Turno com os 7 dias = o sistema escolhe as folgas; com dias fixos = só é validado.
- **Movimento** (`cadastro.importar_movimento`, opcional): data, unidade, quantidade, valor. "Movimento" é o que o cliente conta por dia (pedidos, atendimentos, clientes). No código a chave interna é `pedidos`.
- **Escala atual** (opcional): emenda a contagem de folgas e domingos com o mês anterior.
- Planilha com erro não grava nada. Modelos em `web/public/modelos/`.
- `calendario.csv`: só datas nacionais e comerciais de 2026 e 2027. Feriado local ainda é editado no arquivo.

## Motor (`escala.py`, OR-Tools CP-SAT)
- Lei = restrição dura; cobertura e preferências = custo. Ordem: mínimo do setor ≫ dias sem folga ≫ necessidade pelo movimento ≫ pedido de folga ≫ folga em dia forte ≫ divisão dos fins de semana.
- O mínimo nunca é reduzido sozinho: faltando gente, a escala mostra o déficit.
- Necessidade = movimento previsto ÷ produtividade do setor. Setor sem número segue só o mínimo.
- Limite atual: o motor escolhe **dias de folga**, não horários; a cobertura é por dia, não por hora.
- Regras em `cadastro.REGRAS`, com padrão geral e ajuste por unidade (a unidade guarda só o que é diferente). Toda configuração nova segue esse formato.
- Sexo vazio no cadastro segue a regra de domingo mais protetiva (CLT art. 386).
- As premissas legais estão em `PREMISSAS.md` e **precisam de validação jurídica** antes de serem vendidas como garantia.

## Previsão (`previsao.py`)
Mediana dos dias comuns do mesmo mês e dia da semana no ano anterior, com o efeito aprendido de cada data do calendário e correção pelas últimas 8 semanas. Dia sem registro = sem dado, não zero.

## Acesso
- `usuarios.py` (contas, convites, sessões) e `acesso.py` (toda rota `/api` exige sessão; permissões centralizadas ali).
- Papéis: `admin` (tudo), `dp` (escalas, férias, aprovação), `gestora` (chave interna do papel "Gestor": consulta as próprias unidades e lança pedidos de folga).
- `EMAIL_DOMINIO` no `.env` restringe convites a um domínio. Sem SMTP, a tela mostra o link do convite.
- Primeiro admin: `.venv/Scripts/python usuarios.py convidar email@empresa.com.br "Nome" admin`.

## Implantação
Uma instância por cliente: banco SQLite próprio (`DB_PATH`), endereço próprio, `Dockerfile` (API) e `web/Dockerfile` (tela, `API_URL`). `ROTINA_DIARIA=1` faz o backup diário. O nome do produto fica em `web/src/components/marca.tsx` e em `emails.py`.

## Rodar
- API: `.venv/Scripts/uvicorn api:app --port 8000`. Tela: `npm --prefix web run dev`.
- Demonstração (banco vazio, `DEMO_SENHA` no `.env`): `.venv/Scripts/python demo.py`.
- Testes: `.venv/Scripts/pytest` e `node --test web/tests/rascunho.test.mjs`.

## Regras de trabalho
- Segredos só no `.env`. Planilha de cliente tem dado pessoal: nunca no git.
- Next 16 (APIs diferentes): ler `web/node_modules/next/dist/docs/` antes de mexer. Componentes shadcn com Base UI, não Radix.
- Cores: azul é a marca; na grade, laranja é movimento, verde é folga, lilás é feriado e vermelho é problema ou dia fechado.
- Código, comentários e textos em português. Palavras da tela: unidade, setor, movimento (não "loja" nem "pedidos").
- Antes de implementar algo grande, apresentar o plano.
