"use client";

import { useState } from "react";
import { CalendarCheck, Clock, Plus, RefreshCw, Shuffle, TriangleAlert, X } from "lucide-react";
import { cn } from "cn";
import { Ritmo } from "@/components/ritmo";
import { DiasSemana, Segmentado } from "@/components/segmentado";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DIAS } from "@/lib/api";
import { avisoDomingo, comTipo, duracao, familia, trechos, volta, type Familia, type Turno } from "@/lib/turno";

const FAMILIAS: { id: Familia; icone: typeof Clock; nome: string; sub: string }[] = [
  { id: "semana", icone: Shuffle, nome: "Folga variável", sub: "O sistema escolhe os dias. Loja, restaurante, hotel." },
  { id: "fixo", icone: CalendarCheck, nome: "Dias fixos", sub: "Sempre os mesmos dias. Escritório, clínica." },
  { id: "plantao", icone: Clock, nome: "Plantão", sub: "12h ou 24h e depois descansa. Portaria, saúde." },
  { id: "rodizio", icone: RefreshCw, nome: "Rodízio", sub: "Dias corridos, sem olhar a semana. Indústria." },
];
const PLANTOES = ["12x36", "24x48", "24x72"], RODIZIOS = ["4x2", "4x4", "2x2"], SEMANAS = [["", "5x2"], ["4x3", "4x3"], ["3x4", "3x4"]];
const OUTRO = "outro";

/** Tipo de escala, dias e horário de trabalho de uma pessoa. */
export function EditorTurno({ valor, aoMudar }: { valor: Turno; aoMudar: (t: Turno) => void }) {
  const outros = valor.outros ?? [];
  const trocarOutro = (i: number, k: 0 | 1, h: string) => h && aoMudar({ ...valor, outros: outros.map((o, j) => (j !== i ? o : k === 0 ? [h, o[1]] : [o[0], h])) });
  const proximo = (): [string, string] => { const [e, s] = outros.at(-1) ?? base; const fim = (Number(s.slice(0, 2)) + ((Number(s.slice(0, 2)) - Number(e.slice(0, 2)) + 24) % 24)) % 24; return [s, `${String(fim).padStart(2, "0")}${s.slice(2)}`]; };
  const marcados = Object.keys(valor.dias).map(Number);
  const [porDia, setPorDia] = useState(new Set(Object.values(valor.dias).map(String)).size > 1);
  const [outro, setOutro] = useState(familia(valor) === "rodizio" && !RODIZIOS.includes(valor.tipo));
  const f = outro ? "rodizio" : familia(valor);
  const base = valor.dias[marcados[0]] ?? ["09:00", "17:20"];
  const comDias = (ds: number[]) => Object.fromEntries(ds.map((d) => [d, valor.dias[d] ?? base]));
  const escolher = (id: Familia) => {
    if (id === f) return;
    setPorDia(false); setOutro(false);
    const novo = comTipo(valor, id === "plantao" ? "12x36" : id === "rodizio" ? "4x2" : "");
    aoMudar(id === "fixo" ? { ...novo, variavel: false, dias: Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, novo.dias[d]])) } : novo);
  };
  const horario = (ds: number[], k: 0 | 1, h: string) => {
    if (!h) return;
    if (f === "plantao") return aoMudar(comTipo(valor, valor.tipo, h));
    const dias = { ...valor.dias };
    for (const d of ds) dias[d] = k === 0 ? [h, dias[d][1]] : [dias[d][0], h];
    aoMudar({ ...valor, dias });
  };
  const campos = (ds: number[], rotulo: string) => (
    <span className="flex items-center gap-1.5">
      <Input type="time" aria-label={`Entrada ${rotulo}`} className="h-8 w-26" value={valor.dias[ds[0]][0]} onChange={(e) => horario(ds, 0, e.target.value)} />
      às
      {f === "plantao" ? <b className="font-medium tabular-nums">{valor.dias[ds[0]][1]}{valor.tipo.startsWith("24") && " do dia seguinte"}</b>
        : <Input type="time" aria-label={`Saída ${rotulo}`} className="h-8 w-26" value={valor.dias[ds[0]][1]} onChange={(e) => horario(ds, 1, e.target.value)} />}
      <span className="text-xs text-muted-foreground">{duracao(valor.dias[ds[0]], valor.intervalo)}</span>
    </span>
  );
  const [a, n] = valor.tipo ? volta(valor.tipo) : [5, 7];
  const domingo = avisoDomingo(valor);
  const numero = (rotulo: string, v: number, mudar: (v: number) => void) => (
    <Input type="number" min={1} max={14} aria-label={rotulo} className="h-8 w-15" value={v} onChange={(e) => { const x = Math.round(Number(e.target.value)); if (x >= 1 && x <= 14) mudar(x); }} />
  );
  return (
    <div className="space-y-3 text-sm">
      <div role="radiogroup" aria-label="Tipo de escala" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FAMILIAS.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={f === t.id} onClick={() => escolher(t.id)}
            className={cn("rounded-lg border p-2.5 text-left", f === t.id ? "border-marca bg-accent" : "hover:bg-muted")}>
            <span className="flex items-center gap-1.5 font-medium"><t.icone className="size-4 shrink-0 text-marca-escura" />{t.nome}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{t.sub}</span>
          </button>
        ))}
      </div>
      {f === "semana" && <Segmentado rotulo="Folgas por semana" valor={valor.tipo} aoMudar={(t) => aoMudar({ ...valor, tipo: t })} opcoes={[...SEMANAS, ...(SEMANAS.some(([v]) => v === valor.tipo) ? [] : [[valor.tipo, valor.tipo]])].map(([v, r]) => ({ valor: v, rotulo: `${r} · ${7 - Number(r[0])} folgas por semana` }))} />}
      {f === "plantao" && <Segmentado rotulo="Plantão" valor={valor.tipo} aoMudar={(t) => aoMudar(comTipo(valor, t))} opcoes={[...new Set([...PLANTOES, valor.tipo])].map((t) => ({ valor: t, rotulo: t }))} />}
      {f === "rodizio" && <div className="flex flex-wrap items-center gap-3">
        <Segmentado rotulo="Rodízio" valor={outro ? OUTRO : valor.tipo} aoMudar={(t) => { setOutro(t === OUTRO); if (t !== OUTRO) aoMudar(comTipo(valor, t)); }} opcoes={[...RODIZIOS, OUTRO].map((t) => ({ valor: t, rotulo: t === OUTRO ? "Outro" : t }))} />
        {outro && <span className="flex items-center gap-1.5">Trabalha {numero("Dias de trabalho", a, (x) => aoMudar(comTipo(valor, `${x}x${n - a}`)))} e folga {numero("Dias de folga", n - a, (x) => aoMudar(comTipo(valor, `${a}x${x}`)))} dias</span>}
        {outro && n === 7 && <span className="text-xs text-muted-foreground">Soma 7 dias: o sistema escolhe as folgas da semana.</span>}
      </div>}
      {f === "fixo" && <div className="flex items-center gap-3">Trabalha em <DiasSemana grande rotulo="Dias de trabalho" valor={marcados} aoMudar={(ds) => ds.length && ds.length < 7 && aoMudar({ ...valor, dias: comDias(ds) })} /></div>}
      <Ritmo turno={valor} className="max-w-md" />
      {domingo && <p role="status" className="flex items-start gap-1.5 text-xs text-amber-800"><TriangleAlert className="mt-px size-3.5 shrink-0" />{domingo}</p>}
      {porDia
        ? <div className="space-y-1.5">{marcados.map((d) => <div key={d} className="flex items-center gap-3"><span className="w-9">{DIAS[d]}</span>{campos([d], DIAS[d])}</div>)}</div>
        : <div className="flex items-center gap-3">Das {campos(marcados, "")}</div>}
      {outros.length > 0 && <div className="space-y-1.5">
        {outros.map((h, i) => (
          <div key={i} className="flex items-center gap-1.5"><span className="mr-1.5">Depois</span>
            <Input type="time" aria-label={`Entrada do ${i + 2}º horário`} className="h-8 w-26" value={h[0]} onChange={(e) => trocarOutro(i, 0, e.target.value)} />
            às
            <Input type="time" aria-label={`Saída do ${i + 2}º horário`} className="h-8 w-26" value={h[1]} onChange={(e) => trocarOutro(i, 1, e.target.value)} />
            <span className="text-xs text-muted-foreground">{duracao(h, valor.intervalo)}</span>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Tirar o ${i + 2}º horário`} onClick={() => aoMudar({ ...valor, outros: outros.filter((_, j) => j !== i) })}><X /></Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">Troca a cada
          <Input type="number" min={1} max={12} aria-label="Troca a cada quantas semanas" className="h-8 w-15" value={valor.semanas ?? 1} onChange={(e) => { const x = Math.round(Number(e.target.value)); if (x >= 1 && x <= 12) aoMudar({ ...valor, semanas: x }); }} />
          {(valor.semanas ?? 1) === 1 ? "semana" : "semanas"}
          {outros.length < 5 && <Button type="button" size="sm" variant="ghost" onClick={() => aoMudar({ ...valor, outros: [...outros, proximo()] })}><Plus /> Horário</Button>}</div>
      </div>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {(f === "semana" || f === "fixo") && !porDia && <label className="flex items-center gap-2"><Checkbox checked={outros.length > 0} onCheckedChange={(on) => aoMudar({ ...valor, outros: on ? [proximo()] : undefined })} /> Reveza o horário</label>}
        {f !== "plantao" && !outros.length && <label className="flex items-center gap-2"><Checkbox checked={porDia} onCheckedChange={(on) => {
          setPorDia(!!on);
          if (!on && trechos(valor.dias).length) aoMudar({ ...valor, dias: Object.fromEntries(marcados.map((d) => [d, base])) });
        }} /> Horário muda conforme o dia</label>}
        <label className="flex items-center gap-2">Intervalo
          <Input type="number" min={0} max={180} step={5} className="h-8 w-16" value={valor.intervalo} onChange={(e) => aoMudar({ ...valor, intervalo: Math.min(180, Math.max(0, Number(e.target.value))) })} /> min</label>
      </div>
    </div>
  );
}

/** Com várias pessoas no rodízio: cada uma começa num horário, para o setor nunca ficar todo no mesmo. */
export function Turmas({ turno, n, valor, aoMudar }: { turno: Turno; n: number; valor: boolean; aoMudar: (v: boolean) => void }) {
  if (!turno.outros?.length || n < 2) return null;
  return <label className="flex items-center gap-2 text-sm"><Checkbox checked={valor} onCheckedChange={(on) => aoMudar(!!on)} /> Dividir cada setor em {turno.outros.length + 1} turmas, uma em cada horário</label>;
}
