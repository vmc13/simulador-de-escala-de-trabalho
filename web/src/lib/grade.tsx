import { ArrowRightLeft, TreePalm } from "lucide-react";
import type { Cobertura, Escala } from "@/lib/api";

// Estados da célula e como aparecem. Só T, F e C são editáveis. `nome`: por extenso, nas telas de celular.
export const ESTADO: Record<string, { rotulo: React.ReactNode; nome: string; titulo: string; classe: string }> = {
  T: { rotulo: "", nome: "Trabalha", titulo: "Trabalha", classe: "" },
  F: { rotulo: "F", nome: "Folga", titulo: "Folga", classe: "bg-emerald-100 text-emerald-800 font-semibold" },
  C: { rotulo: "C", nome: "Convocado", titulo: "Convocado em dia de folga (exceção: validar com o DP)", classe: "bg-amber-100 text-amber-900 font-semibold" },
  X: { rotulo: <TreePalm className="size-3" />, nome: "Férias ou afastamento", titulo: "Férias, afastamento ou indisponível", classe: "bg-slate-100 text-slate-500" },
  O: { rotulo: <ArrowRightLeft className="size-3" />, nome: "Em outra unidade", titulo: "Em outra unidade (remanejamento)", classe: "bg-sky-50 text-sky-700" },
  L: { rotulo: "—", nome: "Sem expediente", titulo: "Sem expediente", classe: "bg-red-100 text-red-400" },
};
export const EDITAVEIS = ["T", "F", "C"] as const;
/** `id`: da pessoa. Nunca o nome, que pode se repetir. */
export type Destaque = { id: string; data: string | null } | null;

export function setoresDe(esc: Escala) {
  return [...new Set(esc.pessoas.map((p) => p.setor))].sort((a, b) => (a ?? "").localeCompare(b ?? ""));
}

/** Mensagens por "id|data" (sem data = vale para o mês). */
export function problemasPorCelula(esc: Escala) {
  const m = new Map<string, string[]>();
  for (const p of esc.problemas) {
    if (!p.id) continue;
    const k = `${p.id}|${p.data ?? ""}`;
    m.set(k, [...(m.get(k) ?? []), p.mensagem]);
  }
  return m;
}

/** Quantas pessoas faltam para o mínimo: no dia inteiro ou no pior turno dele. */
export const faltaMinimo = (c?: Cobertura) => (c ? Math.max(0, ...[c, ...Object.values(c.turnos ?? {})].map((x) => x.minimo - x.escalados)) : 0);

/** Dia em que mais falta gente no setor: primeiro pelo mínimo, depois pela demanda. */
export function piorDia(esc: Escala, setor: string) {
  const falta = (c?: Cobertura) => (c ? faltaMinimo(c) * 1000 + Math.max(0, c.necessario - c.escalados) : 0);
  const cob = esc.cobertura[setor] ?? {};
  return esc.dias.filter((d) => d.no_mes).reduce((a, d) => (falta(cob[d.data]) > falta(cob[a.data]) ? d : a)).data;
}
