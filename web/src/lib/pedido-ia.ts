import { NOME } from "@/components/marca";

/** Texto pronto para a pessoa colar numa IA (ChatGPT, Gemini, Claude, Copilot...) junto com os dados dela. */
export const PEDIDO_IA = {
  pessoas: `Você vai converter a lista de funcionários que eu enviar para o formato do ${NOME}, um sistema de escalas.

Responda SÓ com a tabela em CSV, com ponto e vírgula entre as colunas, dentro de um bloco de código. A primeira linha tem de ser exatamente:
nome;unidade;setor;turno;matricula;cargo;sexo;admissao;intervalo

Uma linha por pessoa. O que vai em cada coluna:
- nome: nome da pessoa.
- unidade: loja, filial ou local de trabalho. Se só houver um, repita o mesmo nome em todas as linhas.
- setor: departamento ou área.
- turno: dias da semana e horário, neste formato:
  Seg-sex 08:00-17:00
  Seg-qui 08:00-18:00, sex 08:00-17:00
  Seg-dom 10:00-18:20
  12x36 07:00-19:00
  24x72 08:00-08:00
  4x2 08:00-16:20
  Seg-dom 06:00-14:00 > 14:00-22:00 toda semana
  Se meus dados disserem o tipo de escala (12x36, 24x72, 4x3, 4x2), escreva o tipo e o horário, sem dias da semana.
  Use > entre os horários só quando a pessoa troca de horário de tempos em tempos.
  Use Seg-dom quando a pessoa trabalha em dias variados e as folgas mudam toda semana. Use os dias exatos quando ela trabalha sempre nos mesmos dias.
- matricula: código ou registro da pessoa.
- cargo: função.
- sexo: F ou M, só se estiver nos meus dados.
- admissao: data no formato dia/mês/ano.
- intervalo: minutos de pausa no turno (exemplo: 60).

Regras:
- Não invente nada. O que não estiver nos meus dados fica vazio, mas a coluna continua lá.
- Não deduza o sexo pelo nome.
- Não use ponto e vírgula dentro dos textos.
- Escreva o mesmo setor e a mesma unidade sempre do mesmo jeito.
- Não junte nem corte pessoas: se eu enviar 40, devolva 40 linhas.
- Depois do bloco de código, liste em uma frase o que ficou faltando.

Meus dados:`,
  unidades: `Você vai converter a lista de lojas, filiais ou locais que eu enviar para o formato do ${NOME}, um sistema de escalas.

Responda SÓ com a tabela em CSV, com ponto e vírgula entre as colunas, dentro de um bloco de código. A primeira linha tem de ser exatamente:
unidade;codigo;razao_social;cnpj;cidade

Uma linha por unidade. O que vai em cada coluna:
- unidade: nome fantasia, escrito do mesmo jeito que na lista de funcionários.
- codigo: número ou sigla da unidade.
- razao_social: nome jurídico da empresa.
- cnpj: CNPJ da unidade, completo.
- cidade: cidade/UF.

Regras:
- Não invente nem complete nada, principalmente o CNPJ. O que não estiver nos meus dados fica vazio, mas a coluna continua lá.
- Não use ponto e vírgula dentro dos textos.
- Depois do bloco de código, liste em uma frase o que ficou faltando.

Meus dados:`,
  movimento: `Você vai converter o relatório que eu enviar para o formato do ${NOME}, um sistema de escalas.

Responda SÓ com a tabela em CSV, com ponto e vírgula entre as colunas, dentro de um bloco de código. A primeira linha tem de ser exatamente:
data;unidade;quantidade;valor

Uma linha por dia e por unidade. O que vai em cada coluna:
- data: no formato dia/mês/ano.
- unidade: loja, filial ou local. Se só houver um, repita o mesmo nome em todas as linhas.
- quantidade: o total do dia (pedidos, atendimentos, clientes ou o que meu relatório contar). Só número.
- valor: total em reais do dia, com vírgula nos centavos. Vazio se não houver.

Regras:
- Some as linhas do mesmo dia e da mesma unidade.
- Não invente dias nem números: dia sem registro fica fora da tabela.
- Depois do bloco de código, diga em uma frase quantos dias converteu e o total.

Meus dados:`,
};

/** O que a IA respondeu, sem o bloco de código nem a conversa em volta. */
export function soTabela(texto: string) {
  const bloco = /```[^\n]*\n([\s\S]*?)```/.exec(texto);
  const linhas = (bloco ? bloco[1] : texto).split("\n").map((l) => l.trim());
  // tabela em Markdown: | a | b | → a;b
  const limpas = linhas.filter((l) => !/^\|?[\s:|-]+\|?$/.test(l)).map((l) => (/^\|.*\|$/.test(l) ? l.slice(1, -1).split("|").map((c) => c.trim()).join(";") : l));
  const inicio = limpas.findIndex((l) => /[;\t,]/.test(l));
  return limpas.slice(Math.max(0, inicio)).join("\n").trim();
}
