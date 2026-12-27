import { dataBR, plural, type Cenario, type Escala } from "@/lib/api";

/** Cenário salvo (tabela simulacao): o cenário, a grade gerada e um resumo. */
export type CenarioSalvo = { id: number; nome: string; unidade: string; ano: number; mes: number; criada_em: string; criada_por?: string | null; aprovada_em?: string | null; aprovada_por?: string | null; base: number; cenario: Cenario | null };
export type ResumoSalvo = ReturnType<typeof resumoDe>;

export const contarCenario = (c: Cenario) => c.contratacoes.length + c.remanejamentos.length + Object.keys(c.minimos).length + (c.jornada_40 || c.jornada_42 ? 1 : 0) + (c.escala_12x36?.pessoas.length ? 1 : 0);

/** "Jornada 40h · 2 contratações · 12x36 (8 pessoas)" */
export function descreverCenario(c: Cenario | null) {
  if (!c) return "";
  const edicoes = Object.values(c.travados ?? {}).reduce((n, d) => n + Object.keys(d).length, 0);
  const n12 = c.escala_12x36?.pessoas.length ?? 0, contr = c.contratacoes.reduce((n, x) => n + x.quantidade, 0);
  return [c.jornada_40 ? "Jornada 40h" : c.jornada_42 && "Jornada 42h", contr && plural(contr, "contratação", "contratações"), n12 && `12x36 (${plural(n12, "pessoa", "pessoas")})`,
    c.remanejamentos.length && plural(c.remanejamentos.length, "remanejamento", "remanejamentos"),
    Object.keys(c.minimos).length && `Mínimos: ${Object.entries(c.minimos).map(([s, v]) => `${s} ${v}`).join(", ")}`,
    edicoes && plural(edicoes, "edição na grade", "edições na grade")].filter(Boolean).join(" · ");
}

export const salvoEm = (iso: string) => `${dataBR(iso)}/${iso.slice(0, 4)} às ${iso.slice(11, 16)}`;

export function resumoDe(esc: Escala) {
  return {
    pessoas: esc.pessoas.length,
    erros: esc.problemas.filter((p) => p.nivel === "erro").length,
    avisos: esc.problemas.filter((p) => p.nivel === "aviso").length,
    deficit: esc.deficit,
    pagas_em_dobro: esc.custos ? esc.custos.convocacoes + esc.custos.feriados_trabalhados : undefined,
    horas_noturnas: esc.custos?.horas_noturnas,
    folgas_fim_de_semana: Object.values(esc.celulas).reduce((s, c) => s + Object.entries(c).filter(([d, e]) => e === "F" && [0, 6].includes(new Date(d + "T12:00").getDay())).length, 0),
  };
}
