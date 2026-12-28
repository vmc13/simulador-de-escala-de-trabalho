# Quadraturno

Sistema de escalas de trabalho para empresas de qualquer ramo, vendido como produto. Monta a escala do mês por unidade e setor, respeitando a lei trabalhista brasileira e o movimento previsto. **Sem integração com sistemas de clientes**: tudo entra por planilha. Nada de nome, dado ou regra de um cliente específico no código.

## Telas
- `web/src/lib/menu.ts` é a lista única de páginas: menu, busca, título, frase do topo e permissão saem dali. Página nova = uma linha + `app/<rota>/page.tsx` com `<Topo />`. Um assunto por página, tudo visível no menu, nada atrás de abas ou "⋯" no computador.
- **Início** (`/`): sem dados, os passos até a primeira escala; depois, a situação de cada unidade no mês que vem (`GET /api/inicio`).
- **Escala do mês** (`/escala`): abre o que a pessoa mudou, senão a aprovada, senão gera uma. O selo "Aprovada" só aparece quando a grade é a própria aprovada (`eAprovada`).
- **Edições na grade** (`lib/edicoes.ts`): `cenario.travados` guarda o dia trocado e `cenario.antes` o que havia, para desfazer sem gerar tudo de novo. Desfazer sempre pergunta antes.
- **Aviso com solução**: `avisar(tipo, texto)` em `api.montar` e a página que resolve em `SOLUCAO` (`lib/regras.ts`), que vira botão para quem tem acesso. Aviso novo = as duas coisas.
- Regras: `components/pagina-regras.tsx` monta `/folgas`, `/horas` e `/preferencias` a partir dos grupos de `components/regra.tsx`.
- **Personalizar** (`cadastro.aparencia`): nome, logo, cor, a palavra do movimento (`useSelecao().aparencia.movimento`, nunca escrever "movimento" fixo na tela), usar ou não previsão, motivos de ausência.
- **Listas que crescem com o cliente** (unidades, pessoas, setores): pensar em 200 itens, não em 3. Escolher uma unidade = `SeletorUnidade` (janela com busca); marcar várias = `MarcarUnidades`; mostrar nomes = `NomesUnidades` ou `resumoNomes`. Nunca abas ou botões lado a lado, um por unidade. Acima de `MUITAS` (`lib/unidades.ts`), a lista ganha busca, e lista longa vai dentro de `AosPoucos` ("Mostrar mais"). Num formulário, a busca esconde a linha (`hidden`), não tira: o que some da tela tem de continuar sendo salvo.
- **Pessoa se identifica pelo id, nunca pelo nome** (há homônimos): problemas da escala, destaque e escolha usam o id. Na tela, `distintivo` (`lib/pessoas.ts`) mostra matrícula ou admissão, e `achaPessoa` busca por elas.
- Rota que passa por todas as unidades lê as configurações com `@cadastro.configs_de_uma_vez()`, só em rota que não grava.

## Como os dados entram (Importar planilhas)
- Três caminhos: arquivo de outro sistema (a pessoa diz qual coluna é qual), planilha modelo ou IA externa (pedido pronto em `lib/pedido-ia.ts`, a resposta é colada na tela). O sistema não chama nenhuma IA.
- Sempre confere antes (`conferir=true` não grava): erros por linha, amostra e quem sai. Nomes de coluna aceitos em `cadastro.COLUNAS_*`.
- **Pessoas** (`cadastro.importar_pessoas`): nome, unidade, setor, turno; opcionais matricula, cargo, sexo, admissao, intervalo. Modo `substituir` troca a equipe, `atualizar` só inclui e altera. Também se edita uma a uma ou em lote em Pessoas e turnos. Unidades e setores nascem das pessoas: nada de lista fixa no código. Turno com os 7 dias = o sistema escolhe as folgas; com dias fixos = só é validado.
- **Movimento** (`cadastro.importar_movimento`, opcional): data, unidade, quantidade, valor. "Movimento" é o que o cliente conta por dia (pedidos, atendimentos, clientes). No código a chave interna é `pedidos`.
- **Dados das unidades** (`cadastro.importar_unidades`, opcional): código, razão social, CNPJ (conferido, aceita o alfanumérico) e cidade das unidades que já existem; servem só para identificar e buscar. O nome da unidade é o nome fantasia e a chave.
- **Escala que já uso** (opcional): emenda a contagem de folgas e domingos com o mês anterior.
- Planilha com erro não grava nada. Modelos em `web/public/modelos/`.
- Feriados nacionais e datas comerciais são calculados para qualquer ano (`previsao.nacionais`); os locais e fechamentos a empresa cadastra em Feriados e fechamentos (`cadastro.datas`).
- Empresa de exemplo: `POST/DELETE /api/exemplo` (`demo.dados`), só com o banco vazio.

## Motor (`escala.py`, OR-Tools CP-SAT)
- Lei = restrição dura; cobertura e preferências = custo. Ordem: mínimo do setor ≫ dias sem folga ≫ necessidade pelo movimento ≫ pedido de folga ≫ folga em dia forte ≫ divisão dos fins de semana.
- O mínimo nunca é reduzido sozinho: faltando gente, a escala mostra o déficit.
- Necessidade = movimento previsto ÷ produtividade do setor. Setor sem número segue só o mínimo.
- Turnos do dia (`cadastro.turnos_dia`, página `/turnos`): partes do dia criadas pela empresa, com padrão geral e ajuste por unidade. Cada uma tem mínimo próprio (`minimos(unidade, turno)`, ligado pelo id). Conta quem trabalha pelo menos metade dela (`escala.cobre`). Sem nenhuma, o mínimo é só por dia.
- Rodízio de horário (`turno.rodizio`, texto `06:00-14:00 > 14:00-22:00 a cada 2 semanas`): `cadastro.horario(turno, dia)` diz o horário pela semana do calendário, sem depender da escala anterior. Sempre usar essa função, nunca `turno["dias"]` direto. O motor garante o descanso entre jornadas na troca. Só vale nas escalas por semana e de dias fixos.
- Limite atual: o motor escolhe **dias de folga**; o horário vem do cadastro (fixo ou em rodízio).
- Regras em `cadastro.REGRAS`, com padrão geral e ajuste por unidade (a unidade guarda só o que é diferente). Toda configuração nova segue esse formato.
- Tipos de escala (`cadastro.tipo_escala`, coluna `turno.regime`): qualquer "AxB". Soma 7 = B folgas por semana, o motor escolhe os dias; 12 ou 24 horas = plantão; o resto = rodízio em dias corridos. Plantão e rodízio são um ciclo: o motor só escolhe em que ponto cada pessoa começa (`escala.ciclo`), e `continuar_ciclo` emenda com o mês anterior. Tipo que não dá as folgas da regra (6x1, 5x1) é recusado no cadastro. A conta está repetida em `web/src/lib/turno.ts`.
- Sexo vazio no cadastro segue a regra de domingo mais protetiva (CLT art. 386).
- As premissas legais estão em `PREMISSAS.md` e **precisam de validação jurídica** antes de serem vendidas como garantia.

## Previsão (`previsao.py`)
Mediana dos dias comuns do mesmo mês e dia da semana no ano anterior, com o efeito aprendido de cada data do calendário e correção pelas últimas 8 semanas. Dia sem registro = sem dado, não zero.

## Erros
- Servidor (`erros.py`): erro previsto = `ValueError` do cadastro ou `HTTPException`, com a explicação em português; data errada = `cadastro.dia` (`EntradaInvalida`, vira 400 em qualquer rota). O que não foi previsto devolve um código curto, e o erro completo fica em `erros.log`, ao lado do banco, com o mesmo código. Nunca registrar o corpo do pedido (dado pessoal).
- Se os `.py` mudaram depois que a API subiu, a mensagem de erro pede para reiniciar.
- Tela: toda chamada passa por `api()` ou `apiArquivo()` (`lib/api.ts`), nunca `fetch` direto. Página que não carregou mostra `<Falha erro denovo>`; ação que falhou mostra toast. `app/error.tsx` cobre a página que quebrou e manda o erro para o registro (`/api/erro-tela`).

## Acesso
- `usuarios.py` (contas, convites, sessões) e `acesso.py` (toda rota `/api` exige sessão; permissões centralizadas ali).
- Papéis: `admin` (tudo), `dp` (escalas, férias, aprovação), `gestora` (chave interna do papel "Gestor": consulta as próprias unidades e lança pedidos de folga). Toda rota que devolve dado de pessoa filtra pelas unidades dele.
- `EMAIL_DOMINIO` no `.env` restringe convites a um domínio. Sem SMTP, a tela mostra o link do convite.
- Primeiro admin: `.venv/Scripts/python usuarios.py convidar email@empresa.com.br "Nome" admin`.

## Implantação
Cada cliente é uma empresa com suas filiais (unidades); não há nível de "grupo de empresas", e filial com outra razão social ou CNPJ informa isso nos dados da unidade. Uma instância por cliente: banco SQLite próprio (`DB_PATH`), endereço próprio, `Dockerfile` (API) e `web/Dockerfile` (tela, `API_URL`). `ROTINA_DIARIA=1` faz o backup diário. O nome do produto fica em `web/src/components/marca.tsx` e em `emails.py`.

## Rodar
- API: `.venv/Scripts/uvicorn api:app --port 8000`. Tela: `npm --prefix web run dev`.
- Demonstração (banco vazio, `DEMO_SENHA` no `.env`): `.venv/Scripts/python demo.py`.
- Testes: `.venv/Scripts/pytest` e `node --test web/tests/*.mjs`.

## Regras de trabalho
- Segredos só no `.env`. Planilha de cliente tem dado pessoal: nunca no git.
- Next 16 (APIs diferentes): ler `web/node_modules/next/dist/docs/` antes de mexer. Componentes shadcn com Base UI, não Radix.
- Cores: azul é a marca; na grade, laranja é movimento, verde é folga, lilás é feriado e vermelho é problema ou dia fechado.
- Código, comentários e textos em português. Palavras da tela: unidade, setor, movimento (não "loja" nem "pedidos").
- Antes de implementar algo grande, apresentar o plano.
