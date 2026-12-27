import type { Cenario, Escala } from "@/lib/api";

type Celulas = Escala["celulas"];
/** Uma folga trocada à mão na grade. `de` vazio: edição de antes de o sistema guardar o valor anterior. */
export type Edicao = { pid: string; data: string; de?: string; para: string; em?: string };

/** As edições do mês, da mais nova para a mais antiga. */
export const listarEdicoes = (c: Cenario): Edicao[] => Object.entries(c.travados).flatMap(([pid, dias]) => Object.entries(dias).map(([data, para]) => ({ pid, data, para, ...c.antes?.[pid]?.[data] })))
  .sort((a, b) => (b.em ?? "").localeCompare(a.em ?? "") || a.data.localeCompare(b.data));

const sem = <T,>(m: Record<string, Record<string, T>> | undefined, pid: string, data: string) => {
  const { [pid]: dias = {}, ...resto } = m ?? {};
  const ficam = Object.fromEntries(Object.entries(dias).filter(([d]) => d !== data));
  return Object.keys(ficam).length ? { ...resto, [pid]: ficam } : resto;
};
const com = (cs: Celulas, pid: string, data: string, v: string) => ({ ...cs, [pid]: { ...cs[pid], [data]: v } });

/** Troca um dia guardando o que havia antes. Voltar ao valor que o sistema tinha escolhido deixa de ser edição. */
export function editarCelula(c: Cenario, cs: Celulas, pid: string, data: string, novo: string): { cenario: Cenario; celulas: Celulas } {
  const jaEra = c.travados[pid]?.[data];
  const de = jaEra === undefined ? cs[pid][data] : c.antes?.[pid]?.[data]?.de;
  const celulas = com(cs, pid, data, novo);
  if (novo === de) return { celulas, cenario: { ...c, travados: sem(c.travados, pid, data), antes: sem(c.antes, pid, data) } };
  return { celulas, cenario: { ...c, travados: { ...c.travados, [pid]: { ...c.travados[pid], [data]: novo } },
    antes: de === undefined ? c.antes : { ...c.antes, [pid]: { ...c.antes?.[pid], [data]: { de, em: new Date().toISOString() } } } } };
}

/** Desfaz as edições dadas. `refazer`: alguma não tem o valor anterior guardado, então a escala precisa ser gerada de novo. */
export function desfazer(c: Cenario, cs: Celulas, edicoes: Edicao[]) {
  let cenario = c, celulas = cs;
  for (const { pid, data, de, para } of edicoes) {
    cenario = { ...cenario, travados: sem(cenario.travados, pid, data), antes: sem(cenario.antes, pid, data) };
    // Se o dia virou férias ou fechamento depois da edição, ele continua assim.
    if (de !== undefined && celulas[pid]?.[data] === para) celulas = com(celulas, pid, data, de);
  }
  return { cenario, celulas, refazer: edicoes.some((e) => e.de === undefined) };
}
