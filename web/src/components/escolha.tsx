"use client";

import { cn } from "cn";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";

export type Opcao = { valor: string; rotulo: string; grupo?: string };

/** Select do shadcn (Base UI) a partir de uma lista de opções, com grupos opcionais. */
export function Escolha({ valor, aoMudar, opcoes, rotulo, vazio, className, desabilitado }: { valor: string; aoMudar: (v: string) => void; opcoes: Opcao[]; rotulo: string; vazio?: string; className?: string; desabilitado?: boolean }) {
  const grupos = [...new Set(opcoes.map((o) => o.grupo ?? ""))];
  return (
    <Select value={valor} disabled={desabilitado} onValueChange={(v) => aoMudar(String(v ?? ""))} items={Object.fromEntries(opcoes.map((o) => [o.valor, o.rotulo]))}>
      <SelectTrigger aria-label={rotulo} className={cn("w-full min-w-0", className)}><SelectValue placeholder={vazio} /></SelectTrigger>
      <SelectContent>
        {grupos.map((g) => (
          <SelectGroup key={g}>
            {g && <SelectLabel>{g}</SelectLabel>}
            {opcoes.filter((o) => (o.grupo ?? "") === g).map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
