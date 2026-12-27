import type { Unidade } from "@/lib/api";

/** A partir daqui a lista ganha busca: menos que isso cabe na tela. */
export const MUITAS = 8;

export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const juntos = (s: string) => s.replace(/[.\-/\s]/g, "");

/** Acha por nome, código, razão social, cidade ou CNPJ (com ou sem pontuação). Todas as palavras têm de aparecer. */
export function achaUnidade(u: Pick<Unidade, "nome"> & Partial<Unidade>, busca: string) {
  const termo = semAcento(busca).trim();
  if (termo.length > 3 && u.cnpj && juntos(u.cnpj.toLowerCase()).includes(juntos(termo))) return true;
  const texto = semAcento([u.nome, u.codigo, u.razao_social, u.cidade, u.cnpj].filter(Boolean).join(" "));
  return termo.split(/\s+/).every((p) => texto.includes(p));
}

/** ["Centro", "Norte", "Sul", "Leste"] → "Centro, Norte e mais 2" */
export const resumoNomes = (nomes: string[], max = 3) =>
  nomes.length <= max ? nomes.join(", ") : `${nomes.slice(0, max - 1).join(", ")} e mais ${nomes.length - max + 1}`;
