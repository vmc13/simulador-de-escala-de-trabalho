import { DIAS, type Colaborador } from "./api.ts";

type Horario = [entrada: string, saida: string];
/** Turno em edição. `tipo`: "4x3", "12x36", "4x2"...; vazio = segue a regra de folgas da empresa (5x2) ou, sem `variavel`, dias fixos. */
export type Turno = { tipo: string; variavel: boolean; dias: Record<number, Horario>; intervalo: number;
  /** Reveza o horário: o 1º é o de `dias`; `outros` vêm depois, trocando a cada `semanas`. */
  outros?: Horario[]; semanas?: number };
export type Familia = "semana" | "fixo" | "plantao" | "rodizio";

const todos = (h: Horario) => Object.fromEntries(DIAS.map((_, d) => [d, h])) as Record<number, Horario>;
export const TURNO_NOVO: Turno = { tipo: "", variavel: true, dias: todos(["09:00", "17:20"]), intervalo: 60 };

const partes = (tipo: string) => tipo.split("x").map(Number);
/** A mesma conta de cadastro.tipo_escala: soma 7 = por semana; 12h ou 24h = plantão; o resto = rodízio em dias corridos. */
export const familia = (t: Pick<Turno, "tipo" | "variavel">): Familia => {
  if (!t.tipo) return t.variavel ? "semana" : "fixo";
  const [a, b] = partes(t.tipo);
  return (a === 12 || a === 24) && b >= 24 ? "plantao" : a + b === 7 ? "semana" : "rodizio";
};
/** Dias de trabalho e tamanho da volta. 24x72 → [1, 4]; 4x2 → [4, 6]. */
export const volta = (tipo: string): [number, number] => {
  const [a, b] = partes(tipo);
  return familia({ tipo, variavel: true }) === "plantao" ? [1, Math.round((a + b) / 24)] : [a, a + b];
};

/** Aviso do domingo, ou "". No ciclo (plantão e rodízio) e nos dias fixos o sistema não escolhe a folga: o domingo depende só do tipo. */
export function avisoDomingo(t: Pick<Turno, "tipo" | "variavel"> & { dias?: Turno["dias"] }) {
  const f = familia(t);
  if (f === "semana") return "";  // aqui o sistema escolhe o domingo
  const lei = "A lei pede um domingo de folga a cada 2 semanas para mulheres e a cada 3 para homens.";
  if (f === "fixo") return t.dias && 6 in t.dias ? `Trabalha todo domingo. ${lei}` : "";
  const [a, n] = volta(t.tipo);
  // Domingos trabalhados em seguida, para quem está em cada ponto do ciclo; n = nunca folga no domingo.
  const pior = Math.max(...Array.from({ length: n }, (_, k) => { let s = 0; while (s < n && (k + 7 * s) % n < a) s++; return s; }));
  if (pior === n) return `Parte da equipe trabalha todo domingo. ${lei}`;
  return pior < 2 ? "" : `Chega a ${pior} domingos seguidos de trabalho. ${lei}`;
}

const somaHoras = (h: string, n: number) => `${String((Number(h.slice(0, 2)) + n) % 24).padStart(2, "0")}${h.slice(2)}`;
/** Troca o tipo aproveitando o horário que já estava. No plantão, a saída é calculada. */
export function comTipo(t: Turno, tipo: string, entrada?: string): Turno {
  const base = Object.values(t.dias)[0] ?? ["09:00", "17:20"];
  const horas = tipo && familia({ tipo, variavel: true }) === "plantao" ? partes(tipo)[0] : 0;
  const e = entrada ?? base[0];
  const saindoDePlantao = !horas && familia(t) === "plantao";
  // plantão e rodízio de dias não revezam horário (cadastro.ler_escala)
  const semanal = !tipo || familia({ tipo, variavel: true }) === "semana";
  return { ...t, outros: semanal ? t.outros : undefined, tipo, variavel: !tipo || familia({ tipo, variavel: true }) === "semana", dias: todos(horas ? [e, somaHoras(e, horas)] : saindoDePlantao ? ["09:00", "17:20"] : base) };
}

/** Dias seguidos com o mesmo horário viram um trecho só: [[0, 4, ["08:00", "17:00"]], [5, 5, [...]]]. */
export function trechos(dias: Record<number, Horario>) {
  const out: [number, number, Horario][] = [];
  for (const d of Object.keys(dias).map(Number).sort((a, b) => a - b)) {
    const u = out.at(-1);
    if (u && u[1] === d - 1 && u[2].join() === dias[d].join()) u[1] = d;
    else out.push([d, d, dias[d]]);
  }
  return out;
}

const faixa = (a: number, b: number) => (a === b ? DIAS[a] : `${DIAS[a]}-${DIAS[b].toLowerCase()}`);
/** O mesmo texto da planilha: "Seg-sex 08:00-17:00, Sáb 08:00-12:00" ou "12x36 07:00-19:00". */
export function turnoEmTexto(t: Turno) {
  const ts = trechos(t.dias);
  const horarios = t.tipo && ts.length === 1 ? ts[0][2].join("-") : ts.map(([a, b, [e, s]]) => `${faixa(a, b)} ${e}-${s}`).join(", ");
  const troca = t.outros?.length ? `${t.outros.map((h) => ` > ${h.join("-")}`).join("")} ${(t.semanas ?? 1) === 1 ? "toda semana" : `a cada ${t.semanas} semanas`}` : "";
  return [t.tipo, horarios].filter(Boolean).join(" ") + troca;
}

export const turnoDe = (c: Colaborador): Turno => (c.dias
  ? { tipo: c.regime ?? "", variavel: !!c.ciclico, dias: c.dias as unknown as Turno["dias"], intervalo: c.intervalo_min ?? 60, outros: c.rodizio?.horarios.slice(1), semanas: c.rodizio?.semanas } : TURNO_NOVO);

export const SEM_TURNO = "Sem turno", DIAS_FIXOS = "Dias fixos";
export const nomeDoTipo = (t: { regime?: string | null; ciclico?: number | boolean | null }) => t.regime ?? (t.ciclico ? "5x2" : DIAS_FIXOS);

/** Para a lista: "5x2 · 09:00–17:20", "Seg-sex 08:00–17:00". */
export function resumoTurno(c: Colaborador) {
  if (!c.dias) return "—";
  const ts = trechos(c.dias as unknown as Record<number, Horario>), tipo = nomeDoTipo(c);
  const horarios = ts.length === 1 && tipo !== DIAS_FIXOS ? ts[0][2].join("–") : ts.map(([a, b, h]) => `${faixa(a, b)} ${h.join("–")}`).join(", ");
  const todos = [horarios, ...(c.rodizio?.horarios.slice(1).map((h) => h.join("–")) ?? [])].join(" ⇄ ");
  return tipo === DIAS_FIXOS ? todos : `${tipo} · ${todos}`;
}

const minutos = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
/** "8h20", já sem o intervalo. Turno que passa da meia-noite conta inteiro; entrada igual à saída = 24h. */
export function duracao([e, s]: Horario, intervalo: number) {
  const m = ((minutos(s) - minutos(e) + 1440) % 1440 || 1440) - intervalo;
  return m > 0 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : "—";
}
