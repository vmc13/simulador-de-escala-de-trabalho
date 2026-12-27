"use client";

import { useEffect, useState } from "react";
import { ChevronRight, CircleCheck } from "lucide-react";
import { cn } from "cn";
import { api, plural } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoTip } from "@/components/info-tip";

type Grupo = { problema: string; efeito: string; pessoas: { id: string; nome: string; unidade: string | null; setor: string | null }[] };

/** O que falta no cadastro e muda a escala. */
export function Pendencias() {
  const [grupos, setGrupos] = useState<Grupo[] | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  useEffect(() => { api<Grupo[]>("/pendencias").then(setGrupos); }, []);
  if (!grupos) return null;
  return (
    <Card size="sm" id="pendencias">
      <CardHeader>
        <CardTitle className="flex items-center gap-1 text-sm">Pendências do cadastro
          <InfoTip>Corrija na planilha de pessoas e importe de novo.</InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {!grupos.length && <p className="flex items-center gap-1.5 text-sm text-emerald-700"><CircleCheck className="size-4" /> Nada pendente.</p>}
        {grupos.map((g) => (
          <div key={g.problema} className="rounded-md border">
            <button type="button" onClick={() => setAberto(aberto === g.problema ? null : g.problema)} aria-expanded={aberto === g.problema}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
              <ChevronRight className={cn("size-4 text-muted-foreground transition-transform", aberto === g.problema && "rotate-90")} />
              <span className="font-medium">{plural(g.pessoas.length, "pessoa", "pessoas")} {g.problema}</span>
              <span className="truncate text-xs text-muted-foreground">{g.efeito}</span>
            </button>
            {aberto === g.problema && (
              <ul className="border-t px-3 py-1.5 text-sm">
                {g.pessoas.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2 py-0.5">
                    <span>{p.nome}</span><span className="text-xs text-muted-foreground">{[p.unidade, p.setor].filter(Boolean).join(" · ") || "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
