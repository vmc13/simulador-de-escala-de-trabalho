"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { InfoTip } from "@/components/info-tip";
import type { Escala12x36, Pessoa, Regras } from "@/lib/api";

/** Ponto de partida dos Ajustes do mês: o horário vem de Preferências (da unidade, se ela tiver o próprio). */
export const padrao12x36 = (r?: Regras): Escala12x36 => ({ pessoas: [], entrada: r?.entrada_12x36 ?? "11:30", intervalo_min: r?.intervalo_12x36 ?? 60 });

const saida = (entrada: string) => `${String((Number(entrada.slice(0, 2)) + 12) % 24).padStart(2, "0")}${entrada.slice(2)}`;

/** Quem faz 12x36: a unidade inteira, departamentos inteiros ou pessoas específicas. Tudo vira a lista de pessoas. */
export function Seletor12x36({ valor, pessoas, unidade, setores, aoMudar }: {
  valor: Escala12x36; pessoas: Pessoa[]; unidade: string; setores: string[]; aoMudar: (v: Escala12x36) => void;
}) {
  const marcados = new Set(valor.pessoas);
  const trocar = (ids: string[], on: boolean) =>
    aoMudar({ ...valor, pessoas: on ? [...new Set([...valor.pessoas, ...ids])] : valor.pessoas.filter((id) => !ids.includes(id)) });
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1 text-xs text-muted-foreground">12x36 só neste mês. Para deixar fixo, use a página Tipos de escala.
        <InfoTip popover rotulo="Como funciona">
          <p>O sistema divide as pessoas em dois grupos que se revezam e equilibra os grupos dentro de cada departamento. Quem não for marcado continua como está em Pessoas e turnos.</p>
          <p>As 2 folgas por semana, o limite de horas por semana e os dias sem folga não se aplicam. São conferidos o descanso de 36h, o domingo e a média de horas do mês.</p>
          <p>Precisa de acordo escrito ou convenção coletiva (CLT art. 59-A). Validar com o jurídico.</p>
        </InfoTip>
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="entrada-12x36">Das</label>
        <Input id="entrada-12x36" type="time" required className="h-8 w-28" value={valor.entrada} onChange={(e) => e.target.value && aoMudar({ ...valor, entrada: e.target.value })} />
        <span>às <b>{saida(valor.entrada)}</b></span>
        <span className="flex items-center gap-2 whitespace-nowrap">com <Input type="number" min={0} max={180} step={5} aria-label="Minutos de intervalo" className="h-8 w-18" value={valor.intervalo_min}
          onChange={(e) => aoMudar({ ...valor, intervalo_min: Math.min(180, Math.max(0, Math.round(Number(e.target.value)))) })} />
        min de intervalo</span>
      </div>
      <Grupo nome={`${unidade} inteira`} ids={pessoas.map((p) => p.id)} marcados={marcados} trocar={trocar} aberto>
        {setores.map((s) => {
          const ps = pessoas.filter((p) => p.setor === s);
          return ps.length > 0 && (
            <Grupo key={s} nome={s} ids={ps.map((p) => p.id)} marcados={marcados} trocar={trocar}>
              {ps.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                  <Checkbox checked={marcados.has(p.id)} onCheckedChange={(on) => trocar([p.id], on)} />
                  <span className="truncate">{p.nome}</span>
                </label>
              ))}
            </Grupo>
          );
        })}
      </Grupo>
    </div>
  );
}

/** Linha com caixa (marca todos) e seta (abre a lista de dentro). */
export function Grupo({ nome, ids, marcados, trocar, aberto = false, resumo, children }: {
  nome: string; ids: string[]; marcados: Set<string>; trocar: (ids: string[], on: boolean) => void; aberto?: boolean; resumo?: string; children: React.ReactNode;
}) {
  const [aberta, setAberta] = useState(aberto);
  const n = ids.filter((id) => marcados.has(id)).length;
  return (
    <div className="rounded-md border">
      <div className="flex items-center gap-2 px-2">
        <Checkbox aria-label={`Marcar todos: ${nome}`} checked={n > 0 && n === ids.length} indeterminate={n > 0 && n < ids.length}
          onCheckedChange={() => trocar(ids, n < ids.length)} />
        <button type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm">
          <span className="flex-1 truncate font-medium">{nome}</span>
          <span className={cn("text-xs tabular-nums", n ? "font-medium text-primary" : "text-muted-foreground")}>{resumo ?? `${n} de ${ids.length}`}</span>
          <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", aberta && "rotate-180")} />
        </button>
      </div>
      {aberta && <div className="space-y-1 border-t p-1.5">{children}</div>}
    </div>
  );
}
