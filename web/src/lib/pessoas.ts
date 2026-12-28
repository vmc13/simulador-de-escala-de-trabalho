import { semAcento } from "./unidades.ts";

/** O que separa duas pessoas com o mesmo nome. O id é a matrícula ou, sem ela, "nome|admissão" (cadastro._ler_pessoa). */
export function distintivo(id: string) {
  if (/^nova-\d+-\d+$/.test(id)) return "";  // contratação simulada já tem nome próprio
  if (!id.includes("|")) return `matrícula ${id}`;
  const desde = /\|(\d{4})-(\d{2})-(\d{2})$/.exec(id);
  return desde ? `desde ${desde[3]}/${desde[2]}/${desde[1]}` : "";
}

/** Nomes que aparecem mais de uma vez: só eles precisam do distintivo na tela. */
export function repetidos(pessoas: { nome: string }[]) {
  const vistos = new Set<string>(), rep = new Set<string>();
  for (const { nome } of pessoas) (vistos.has(nome) ? rep : vistos).add(nome);
  return rep;
}

/** Busca por nome, matrícula, cargo ou setor. Todas as palavras têm de aparecer. */
export function achaPessoa(p: { id: string; nome: string; cargo?: string | null; setor?: string | null }, busca: string) {
  const texto = semAcento([p.nome, p.id.includes("|") ? "" : p.id, p.cargo, p.setor].filter(Boolean).join(" "));
  return semAcento(busca).trim().split(/\s+/).every((t) => texto.includes(t));
}
