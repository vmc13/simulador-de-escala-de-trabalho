"use client";

import { useId, useState } from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { InfoTip } from "@/components/info-tip";
import { DiasSemana, faixaDias, Segmentado } from "@/components/segmentado";
import type { ChaveRegra, Regras } from "@/lib/api";

/** Uma linha de configuração. Número: frase com o campo no meio ("1 domingo de folga a cada [3] semanas"). */
export type Regra = {
  chave: ChaveRegra;
  /** Nome curto, usado nos quadros de cada loja. */
  nome: string;
  quem?: string; antes: string; unidade?: [singular: string, plural: string];
  /** O que muda na prática, sem jargão. */
  ajuda: string;
  /** Base legal. Sem ela, é regra da casa. */
  lei?: string;
  /** Para que lado a lei limita: passar disso merece aviso. */
  limite?: "max" | "min";
  min?: number; max?: number; horas?: boolean;  // horas: aceita decimal e mostra o equivalente (8,4 = 8h24)
  opcoes?: [valor: string, rotulo: string][];   // escolha no lugar do número
  hora?: boolean;                               // campo de horário
};
export type Grupo = { titulo: string; descricao: string; regras: Regra[] };

const GRUPOS_REGRAS: Grupo[] = [
  { titulo: "Folgas da semana", descricao: "Quantas folgas cada pessoa tem por semana, em que dias elas podem cair e quantos dias dá para trabalhar ou folgar sem parar.", regras: [
    { chave: "folgas_semana", nome: "Folgas por semana", antes: "Pelo menos", unidade: ["folga por semana, em", "folgas por semana, em"], limite: "min", max: 6,
      ajuda: "Clique nos dias para escolher onde as folgas podem cair. Exemplo: marcando só segunda a quinta, ninguém tem a folga da semana na sexta ou no sábado. A semana vai de segunda a domingo.", lei: "EC 141/2026, art. 7º XV; Portaria MTE 2.041/2026, art. 4º" },
    { chave: "max_dias_seguidos", nome: "Dias seguidos de trabalho", antes: "No máximo", unidade: ["dia seguido de trabalho", "dias seguidos de trabalho"], min: 1, max: 14, limite: "max",
      ajuda: "Depois desse número de dias, a pessoa precisa de uma folga. Conta também os dias do fim do mês anterior.", lei: "Portaria MTE 2.041/2026, art. 4º §3º; OJ 410 SDI-1 TST" },
    { chave: "max_folgas_seguidas", nome: "Folgas seguidas", antes: "No máximo", unidade: ["dia seguido de folga", "dias seguidos de folga"], min: 1, max: 14,
      ajuda: "Evita que alguém fique 3 dias ou mais direto em casa. Com 1, as folgas nunca ficam juntas. Conta os dias sem expediente. Não vale para plantão, rodízio nem dias fixos." },
  ] },
  { titulo: "Folga no domingo", descricao: "De quantas em quantas semanas cada pessoa precisa folgar em um domingo. Quanto menor o número, mais domingos de folga.", regras: [
    { chave: "domingo_a_cada", nome: "Domingo dos homens", quem: "Homens", antes: "1 domingo de folga a cada", unidade: ["semana (todo domingo)", "semanas"], min: 1, max: 8, limite: "max",
      ajuda: "Com 3, trabalha no máximo dois domingos seguidos e folga no terceiro.", lei: "Lei 10.101/2000, art. 6º, parágrafo único" },
    { chave: "domingo_mulher_a_cada", nome: "Domingo das mulheres", quem: "Mulheres", antes: "1 domingo de folga a cada", unidade: ["semana (todo domingo)", "semanas"], min: 1, max: 8, limite: "max",
      ajuda: "Com 2, trabalha um domingo e folga no seguinte. Quem está sem sexo no cadastro também segue esta regra.", lei: "CLT art. 386" },
  ] },
  { titulo: "Limite de horas até 15/12/2027", descricao: "O máximo que cada pessoa pode trabalhar hoje. As horas entre 22h e 5h contam um pouco mais, porque a lei reduz a hora noturna.", regras: [
    { chave: "horas_semana_max", nome: "Horas por semana (até 15/12/2027)", antes: "No máximo", unidade: ["hora por semana", "horas por semana"], horas: true, min: 1, max: 60, limite: "max",
      ajuda: "A soma das horas de segunda a domingo não passa disso na escala.", lei: "EC 141/2026, art. 6º (42h na transição)" },
    { chave: "horas_dia_max", nome: "Horas por dia (até 15/12/2027)", antes: "No máximo", unidade: ["hora por dia", "horas por dia"], horas: true, min: 1, max: 12, limite: "max",
      ajuda: "Confere o horário do turno. Se passar, a escala aponta; o horário não é alterado aqui.", lei: "8h24 pela liminar do STF (ADI 8.041)" },
  ] },
  { titulo: "Limite de horas a partir de 16/12/2027", descricao: "Nessa data a jornada legal diminui. O sistema troca sozinho para estes números; não precisa mudar nada no dia.", regras: [
    { chave: "horas_semana_max_final", nome: "Horas por semana (depois)", antes: "No máximo", unidade: ["hora por semana", "horas por semana"], horas: true, min: 1, max: 60, limite: "max",
      ajuda: "Também é o limite usado quando você escolhe montar em 40h antes da data.", lei: "EC 141/2026 (40h)" },
    { chave: "horas_dia_max_final", nome: "Horas por dia (depois)", antes: "No máximo", unidade: ["hora por dia", "horas por dia"], horas: true, min: 1, max: 12, limite: "max",
      ajuda: "Confere o horário do turno.", lei: "EC 141/2026 (8h por dia)" },
  ] },
  { titulo: "Descanso e intervalo", descricao: "Tempo de descanso entre um dia e outro e a pausa durante o turno. O horário vem do cadastro: o sistema só confere e avisa.", regras: [
    { chave: "interjornada_h", nome: "Descanso entre dois dias", antes: "Pelo menos", unidade: ["hora entre um dia de trabalho e o outro", "horas entre um dia de trabalho e o outro"], horas: true, max: 24, limite: "min",
      ajuda: "Exemplo: quem sai às 23h30 só pode entrar às 10h30 do dia seguinte.", lei: "CLT art. 66" },
    { chave: "intervalo_min_acima_6h", nome: "Intervalo no turno", antes: "Pelo menos", unidade: ["minuto de intervalo em turnos acima de 6h", "minutos de intervalo em turnos acima de 6h"], max: 180, limite: "min",
      ajuda: "Turno com pausa menor que isso aparece como aviso na escala. Pausa menor que 1h só vale com convenção ou acordo coletivo.", lei: "CLT art. 71" },
  ] },
];

/** Página Folgas e domingos. */
export const GRUPOS_FOLGAS = GRUPOS_REGRAS.slice(0, 2);
/** Página Horas e intervalos. */
export const GRUPOS_HORAS: Grupo[] = [
  { titulo: "Jornada da escala", descricao: "Quantas horas por semana as escalas usam. Dá para mudar em um mês só, nos Ajustes do mês.", regras: [
    { chave: "jornada_40", nome: "Jornada da escala", antes: "Montar as escalas em", opcoes: [["false", "42h por semana"], ["true", "40h por semana"]], ajuda: "40h já usa os limites que passam a valer em 16/12/2027. Escolhido aqui, vale para todos os meses." },
  ] },
  ...GRUPOS_REGRAS.slice(2),
];

const SIM_NAO: Regra["opcoes"] = [["true", "Sim"], ["false", "Não"]];
const EVITAR: Regra["opcoes"] = [["0", "Não evitar"], ["1", "Evitar"], ["2", "Evitar muito"]];
export const GRUPOS_PREFERENCIAS: Grupo[] = [
  { titulo: "Quantas pessoas escalar", descricao: "O sistema calcula as pessoas de cada dia pelo movimento previsto. Aqui você deixa a conta mais folgada ou mais justa.", regras: [
    { chave: "margem_demanda", nome: "Margem sobre o movimento", antes: "Planejar com", unidade: ["% a mais que a previsão", "% a mais que a previsão"], min: -50, max: 100,
      ajuda: "Exemplo: com 10, um dia previsto para 200 atendimentos é planejado como se fossem 220. Use um número negativo para planejar com menos gente." },
  ] },
  { titulo: "Dias em que é melhor não dar folga", descricao: "Quanto o sistema foge de dar folga nestes dias. A lei e o mínimo de pessoas vêm sempre antes.", regras: [
    { chave: "evitar_pico", nome: "Folga em dia de pico", antes: "Dias de pico", opcoes: EVITAR, ajuda: "Pico são os 20% de dias com mais movimento previsto no mês." },
    { chave: "evitar_fds", nome: "Folga no fim de semana", antes: "Sábados e domingos", opcoes: EVITAR, ajuda: "A folga de domingo obrigatória continua sendo dada." },
    { chave: "evitar_feriado", nome: "Folga em feriado", antes: "Feriados", opcoes: EVITAR, ajuda: "Vale para feriados nacionais, estaduais e municipais em que a unidade abre." },
  ] },
  { titulo: "Divisão entre a equipe", descricao: "Como as folgas são repartidas entre as pessoas do mesmo setor.", regras: [
    { chave: "equilibrar_fds", nome: "Dividir folgas de fim de semana", antes: "Dividir por igual as folgas de sábado e domingo", opcoes: SIM_NAO, ajuda: "Evita que as mesmas pessoas folguem todo fim de semana. Vale dentro de cada setor." },
    { chave: "pedido_folga", nome: "Pedidos de folga", antes: "Atender os pedidos de folga", opcoes: [["0", "Se sobrar gente"], ["1", "Normal"], ["2", "Quase sempre"]],
      ajuda: "“Normal” atende se o setor não ficar com gente de menos para o movimento previsto. “Quase sempre” atende mesmo assim, menos abaixo do mínimo de pessoas ou contra a lei." },
  ] },
  { titulo: "12x36", descricao: "O horário que já vem preenchido quando você marca alguém como 12x36 na escala.", regras: [
    { chave: "entrada_12x36", nome: "Entrada do 12x36", antes: "Entrada de quem faz 12x36", hora: true, ajuda: "A saída é sempre 12 horas depois. É só o horário sugerido: quem faz 12x36 se escolhe em Escala do mês, nos Ajustes do mês." },
    { chave: "intervalo_12x36", nome: "Intervalo do 12x36", antes: "Intervalo de quem faz 12x36", unidade: ["minuto", "minutos"], max: 180, ajuda: "É só o valor sugerido nos Ajustes do mês." },
  ] },
];

const linhas = (gs: Grupo[]) => gs.flatMap((g) => g.regras);
type Valor = Regras[keyof Regras];
const chavesDe = (gs: Grupo[]): (keyof Regras)[] => linhas(gs).flatMap((r) => (r.chave === "folgas_semana" ? [r.chave, "folgas_dias" as const] : [r.chave]));
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const mudouDoPadrao = (gs: Grupo[], v: Regras, padrao: Regras) => chavesDe(gs).some((k) => !igual(v[k], padrao[k]));

/** Troca só o que pertence a estes grupos; o resto do que já estava configurado continua. */
export const juntar = (gs: Grupo[], atual: Partial<Regras>, novos: Partial<Regras>): Partial<Regras> =>
  ({ ...Object.fromEntries(Object.entries(atual).filter(([k]) => !chavesDe(gs).includes(k as keyof Regras))), ...novos });

/** Valores do formulário montado com `CamposRegras`. */
export function lerRegras(gs: Grupo[], f: FormData): Partial<Regras> {
  const out: Record<string, Valor> = {};
  for (const r of linhas(gs)) {
    const v = String(f.get(r.chave));
    out[r.chave] = r.hora ? v : v === "true" ? true : v === "false" ? false : Number(v);
  }
  const dias = f.get("folgas_dias");
  if (dias !== null) out.folgas_dias = String(dias).split(",").filter(Boolean).map(Number);
  return out as Partial<Regras>;
}

const horaMinuto = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
const emTexto = (r: Regra, v: Valor) => r.opcoes?.find(([k]) => k === String(v))?.[1]
  ?? (r.chave === "margem_demanda" ? `${v}%` : r.horas ? (Number.isInteger(v) ? `${v}h` : horaMinuto(Number(v))) : String(v));

/** O que a unidade tem de diferente do padrão, pronto para o quadro dela. */
export function diferencas(gs: Grupo[], proprio: Partial<Regras>, padrao: Regras) {
  const out = linhas(gs).filter((r) => r.chave in proprio && !igual(proprio[r.chave], padrao[r.chave]))
    .map((r) => ({ nome: r.nome, valor: emTexto(r, proprio[r.chave] as Valor), padrao: emTexto(r, padrao[r.chave] as Valor) }));
  const dias = proprio.folgas_dias;
  const faixa = (d?: number[]) => (!d || d.length === 7 ? "qualquer dia" : faixaDias(d));
  if (dias && chavesDe(gs).includes("folgas_dias") && !igual(dias, padrao.folgas_dias)) out.push({ nome: "Dias em que as folgas caem", valor: faixa(dias), padrao: faixa(padrao.folgas_dias) });
  return out;
}

/** Os campos de um conjunto de grupos, para dentro de um <form>. `referencia`: com o que comparar para marcar "alterado". */
export function CamposRegras({ grupos, valores, referencia, legal, aoMudar }: {
  grupos: Grupo[]; valores: Regras; referencia: Regras; legal: Regras; aoMudar?: () => void;
}) {
  return (
    <div className="space-y-6">
      {grupos.map((g) => (
        <fieldset key={g.titulo}>
          <legend className="text-sm font-semibold">{g.titulo}</legend>
          <p className="mb-2 max-w-2xl text-sm text-muted-foreground">{g.descricao}</p>
          <div className="divide-y rounded-lg border px-3">
            {g.regras.map((r) => (
              <LinhaRegra key={r.chave} regra={r} valor={valores[r.chave]} padrao={referencia[r.chave]} legal={legal[r.chave]}
                dias={r.chave === "folgas_semana" ? valores.folgas_dias : undefined} aoMudar={aoMudar} />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** `dias`: dias da semana escolhidos na própria frase; vão no formulário como `folgas_dias`. */
function LinhaRegra({ regra, valor, padrao, legal, dias, aoMudar }: {
  regra: Regra; valor: Valor; padrao: Valor; legal: Valor; dias?: number[]; aoMudar?: () => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState(String(valor));
  const [marcados, setMarcados] = useState(dias ?? []);
  const n = Number(texto);
  const unidade = regra.unidade?.[n === 1 ? 0 : 1] ?? "";
  const mudar = (v: string) => { setTexto(v); aoMudar?.(); };
  const foraDaLei = texto !== "" && (regra.limite === "max" ? n > Number(legal) : regra.limite === "min" && n < Number(legal));
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2.5 text-sm">
      {regra.quem && <span className="w-20 font-medium">{regra.quem}</span>}
      <label htmlFor={regra.opcoes ? undefined : id} className={cn((regra.opcoes || regra.hora) && "min-w-64")}>{regra.antes}</label>
      {regra.opcoes ? <>
        <Segmentado rotulo={regra.antes} valor={texto} aoMudar={mudar} opcoes={regra.opcoes.map(([v, rotulo]) => ({ valor: v, rotulo }))} />
        <input type="hidden" name={regra.chave} value={texto} />
      </> : (
        <Input id={id} name={regra.chave} type={regra.hora ? "time" : "number"} required min={regra.hora ? undefined : regra.min ?? 0} max={regra.hora ? undefined : regra.max}
          step={regra.hora ? undefined : regra.horas ? "any" : 1} aria-label={[regra.quem, regra.antes, unidade].filter(Boolean).join(" ")}
          className={cn("h-8 text-center font-semibold", regra.hora ? "w-28" : "w-16")} value={texto} onChange={(e) => mudar(e.target.value)} />
      )}
      {unidade && <span>{unidade}</span>}
      {regra.horas && !Number.isInteger(n) && <span className="text-muted-foreground">= {horaMinuto(n)}</span>}
      {dias && <>
        <DiasSemana grande rotulo="Dias em que as folgas podem cair" valor={marcados} aoMudar={(v) => { setMarcados(v); aoMudar?.(); }} />
        <input type="hidden" name="folgas_dias" value={marcados.join(",")} />
        <span className="font-medium">{marcados.length === 7 ? "qualquer dia" : faixaDias(marcados)}</span>
      </>}
      <InfoTip popover rotulo={`O que é: ${regra.nome}`}>
        <p className="font-medium">{regra.nome}</p>
        <p>{regra.ajuda}</p>
        <p className="text-xs text-muted-foreground">{regra.lei ? <>Vem da lei: {regra.lei}.</> : "Escolha da empresa: a lei não fala disso."}</p>
      </InfoTip>
      {texto !== String(padrao) && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">padrão: {emTexto(regra, padrao)}</Badge>}
      {foraDaLei && <p role="alert" className="w-full text-xs text-destructive">A lei pede {regra.limite === "max" ? "no máximo" : "pelo menos"} {emTexto(regra, legal)}. Confirme com o DP antes de usar.</p>}
      {dias && marcados.length < n && <p role="alert" className="w-full text-xs text-destructive">Marque pelo menos {n} dias.</p>}
      {dias && marcados.length >= n && !marcados.includes(6) && (
        <p className="w-full text-xs text-muted-foreground">O domingo de folga obrigatório entra além dessas: na semana dele, a pessoa folga {n + 1} dias.</p>
      )}
    </div>
  );
}
