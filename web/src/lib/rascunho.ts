import type { Cenario, Escala } from "@/lib/api";

/** O que o usuário mudou numa escala ainda não salva no sistema: um por pessoa, unidade e mês. Sem `celulas`, a escala é gerada ao abrir.
 *  `aberta`: veio de Escalas salvas e é mostrada como foi salva, mesmo que o cadastro tenha mudado.
 *  `intacta`: igual ao que está salvo, então pode ser trocada sem perguntar.
 *  `salva`: qual das escalas salvas está intacta na tela; é o que diz se ela é a aprovada.
 *  ponytail: fica neste navegador (localStorage); passar para o servidor se precisar abrir em outro computador. */
export type Rascunho = { cenario: Cenario; celulas?: Escala["celulas"]; aberta?: boolean; intacta?: boolean; salva?: number; em?: string };

let dono = "";
/** Cada login tem os seus rascunhos: num computador dividido, ninguém salva no próprio nome o que outro montou. */
export const definirDono = (email: string) => { dono = email; };
const semDono = (unidade: string, ano: number, mes: number) => `rascunho:${unidade}|${ano}|${mes}`;
const chave = (unidade: string, ano: number, mes: number) => `rascunho:${dono}:${unidade}|${ano}|${mes}`;

export function lerRascunho(unidade: string, ano: number, mes: number): Rascunho | null {
  try {
    // Rascunhos de antes de haver dono passam para quem abrir primeiro.
    const antigo = localStorage.getItem(semDono(unidade, ano, mes));
    if (antigo) {
      if (!localStorage.getItem(chave(unidade, ano, mes))) localStorage.setItem(chave(unidade, ano, mes), antigo);
      localStorage.removeItem(semDono(unidade, ano, mes));
    }
    return JSON.parse(localStorage.getItem(chave(unidade, ano, mes)) ?? "null");
  } catch {
    return null;
  }
}

/** Há mudanças que ainda não foram salvas? */
export function temAlteracoes(unidade: string, ano: number, mes: number) {
  const r = lerRascunho(unidade, ano, mes);
  return !!r && !r.intacta;
}

/** Grava o rascunho; null apaga. Devolve false se o navegador não deixou gravar. */
export function guardarRascunho(unidade: string, ano: number, mes: number, r: Rascunho | null) {
  try {
    if (r) localStorage.setItem(chave(unidade, ano, mes), JSON.stringify({ ...r, em: new Date().toISOString() }));
    else localStorage.removeItem(chave(unidade, ano, mes));
    return true;
  } catch {
    return false;
  }
}

export const ITENS_REPLICAR = { jornada: "Jornada 40h", contratacoes: "Contratações", minimos: "Mínimos", escala_12x36: "12x36" } as const;
export type ItemReplicar = keyof typeof ITENS_REPLICAR;
type Gente = { id: string; setor: string };

const idsContratados = (c: Cenario) => c.contratacoes.flatMap((x, k) => Array.from({ length: x.quantidade }, (_, j) => ({ id: `nova-${k}-${j}`, setor: x.setor })));

/** Departamentos em que todo mundo do quadro está no 12x36: é o que dá para levar a outra unidade, onde as pessoas são outras. */
export function setores12x36(c: Cenario, pessoas: Gente[]) {
  const marcados = new Set(c.escala_12x36?.pessoas);
  return [...new Set(pessoas.map((p) => p.setor))].filter((s) => pessoas.every((p) => p.setor !== s || marcados.has(p.id)));
}

/** Itens do cenário que podem ir para outra unidade. Remanejamentos e folgas da grade são de pessoas: não vão. */
export function itensReplicaveis(c: Cenario, pessoas: Gente[]): ItemReplicar[] {
  return [c.jornada_40 && "jornada", c.contratacoes.length && "contratacoes", Object.keys(c.minimos).length && "minimos",
    setores12x36(c, pessoas).length && "escala_12x36"].filter(Boolean) as ItemReplicar[];
}

/** Cenário do destino com os itens escolhidos da origem; o resto do destino continua como estava.
 *  `aceita` diz se o departamento existe no destino (o CD tem outros). */
export function replicar(origem: Cenario, itens: ItemReplicar[], pessoasOrigem: Gente[], atual: Cenario, pessoasDestino: Gente[], aceita: (setor: string) => boolean): Cenario {
  const c = { ...atual };
  if (itens.includes("jornada")) c.jornada_40 = true;
  if (itens.includes("minimos")) c.minimos = { ...c.minimos, ...Object.fromEntries(Object.entries(origem.minimos).filter(([s]) => aceita(s))) };
  if (itens.includes("contratacoes")) {
    const real = (id: string) => !id.startsWith("nova-");  // o que era das contratações trocadas sai junto
    c.contratacoes = origem.contratacoes.filter((x) => aceita(x.setor));
    c.travados = Object.fromEntries(Object.entries(c.travados).filter(([id]) => real(id)));
    if (c.antes) c.antes = Object.fromEntries(Object.entries(c.antes).filter(([id]) => real(id)));
    if (c.escala_12x36) c.escala_12x36 = { ...c.escala_12x36, pessoas: c.escala_12x36.pessoas.filter(real) };
  }
  if (itens.includes("escala_12x36") && origem.escala_12x36) {
    const setores = setores12x36(origem, pessoasOrigem);
    // Contratações simuladas seguem a origem: se lá ficaram no 5x2, aqui também ficam.
    const fora = idsContratados(origem).filter((p) => !origem.escala_12x36!.pessoas.includes(p.id)).map((p) => p.setor);
    c.escala_12x36 = { ...origem.escala_12x36, pessoas: [...pessoasDestino, ...idsContratados(c).filter((p) => !fora.includes(p.setor))]
      .filter((p) => setores.includes(p.setor)).map((p) => p.id) };
  }
  return c;
}
