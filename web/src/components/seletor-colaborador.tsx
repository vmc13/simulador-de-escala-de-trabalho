"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Search } from "lucide-react";
import { cn } from "cn";
import { AosPoucos } from "@/components/aos-poucos";
import { achaPessoa, distintivo } from "@/lib/pessoas";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type Colab = { id: string; nome: string; unidade: string; setor: string | null; cargo?: string | null };

/** Escolhe um colaborador: busca por nome, matrícula, cargo ou setor, ou abre a unidade (todas começam fechadas). */
export function SeletorColaborador({ colabs, valor, aoMudar }: { colabs: Colab[]; valor: string; aoMudar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const filtrados = busca ? colabs.filter((c) => achaPessoa(c, busca)) : colabs;
  const SEM_UN = "Sem unidade";
  const un = (c: Colab) => c.unidade || SEM_UN;
  const grupos = [...new Set(filtrados.map(un))].sort((a, b) => Number(a === SEM_UN) - Number(b === SEM_UN) || a.localeCompare(b));
  const escolhido = colabs.find((c) => c.id === valor);
  const alternar = (u: string) => setAbertas((a) => { const n = new Set(a); if (n.has(u)) n.delete(u); else n.add(u); return n; });
  return (
    <Popover open={aberto} onOpenChange={(a) => { setAberto(a); if (!a) setBusca(""); }}>
      <PopoverTrigger render={
        <button type="button" className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-input px-2.5 text-left text-sm">
          {escolhido ? <span className="truncate">{escolhido.nome} <span className="text-muted-foreground">· {un(escolhido)} · {[escolhido.setor, distintivo(escolhido.id)].filter(Boolean).join(" · ")}</span></span>
            : <span className="text-muted-foreground">Escolha a pessoa</span>}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>} />
      <PopoverContent align="start" className="w-(--anchor-width) min-w-72 gap-0 p-0">
        <div className="flex items-center gap-2 border-b px-2.5">
          <Search className="size-4 text-muted-foreground" />
          <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, matrícula, cargo ou setor"
            className="h-9 flex-1 bg-transparent text-sm outline-none" />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {!grupos.length && <p className="px-2 py-3 text-center text-sm text-muted-foreground">Ninguém com essa busca.</p>}
          <AosPoucos itens={grupos} chave={busca} por={50}>{(parte) => parte.map((u) => {
            const lista = filtrados.filter((c) => un(c) === u);
            const visivel = !!busca || abertas.has(u);
            return (
              <div key={u}>
                <button type="button" onClick={() => alternar(u)} aria-expanded={visivel}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-muted">
                  <ChevronRight className={cn("size-3.5 transition-transform", visivel && "rotate-90")} />
                  {u}<span className="ml-auto text-xs font-normal text-muted-foreground">{lista.length}</span>
                </button>
                {visivel && lista.map((c) => (
                  <button key={c.id} type="button" onClick={() => { aoMudar(c.id); setAberto(false); setBusca(""); }}
                    className={cn("flex w-full items-center gap-2 rounded-md py-1 pr-2 pl-7 text-left text-sm hover:bg-muted", c.id === valor && "bg-muted")}>
                    <span className="min-w-0"><span className="block truncate">{c.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[distintivo(c.id), c.setor, c.cargo].filter(Boolean).join(" · ")}</span></span>
                    {c.id === valor && <Check className="ml-auto size-3.5 shrink-0 text-primary" />}
                  </button>
                ))}
              </div>
            );
          })}</AosPoucos>
        </div>
      </PopoverContent>
    </Popover>
  );
}
