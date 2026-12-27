"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type PorSetor = Record<string, number | null | undefined>;
export const decimal = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR"));
export const lerProdutividade = (setores: string[], f: FormData): PorSetor => Object.fromEntries(setores.map((s) => [s, f.get(`prod|${s}`) ? Number(f.get(`prod|${s}`)) : null]));

/** Movimento por pessoa por dia, um campo por setor. Vazio = `segue` (em cinza) ou, sem ele, só o mínimo do setor. `historico`: a sugestão pelos últimos 90 dias. */
export function CamposProdutividade({ setores, valores, segue = {}, historico }: { setores: string[]; valores: PorSetor; segue?: PorSetor; historico?: PorSetor }) {
  const ref = useRef<HTMLDivElement>(null);
  const usarHistorico = () => ref.current?.querySelectorAll("input").forEach((x) => { const v = historico?.[x.name.slice(5)]; if (v != null) x.value = String(v); });
  return (
    <div ref={ref} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {setores.map((s) => (
          <label key={s} className="space-y-1 text-sm">
            <span className="font-medium">{s}</span>
            <Input name={`prod|${s}`} type="number" step="0.1" min={0.1} max={1000} placeholder={segue[s] == null ? "" : String(segue[s])} defaultValue={valores[s] ?? ""} />
            <span className="block text-xs text-muted-foreground">por pessoa por dia</span>
            {historico?.[s] != null && <span className="block text-xs text-muted-foreground">Sugestão: {decimal(historico[s])}</span>}
          </label>
        ))}
      </div>
      {historico && Object.keys(historico).length > 0 && <Button type="button" size="sm" variant="outline" onClick={usarHistorico}>Usar a sugestão</Button>}
    </div>
  );
}
