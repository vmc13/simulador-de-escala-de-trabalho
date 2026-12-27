"use client";

import { useState } from "react";
import { ChevronDown, CircleAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { plural } from "@/lib/api";

// Borda (não ring): ring é sombra e some quando o aviso encosta no topo de uma área com rolagem.
const ESTILO = {
  aviso: "bg-amber-50 text-amber-900 border-amber-200",
  erro: "bg-red-50 text-red-800 border-red-200",
  info: "bg-sky-50 text-sky-900 border-sky-200",
};
const ICONE = { aviso: TriangleAlert, erro: CircleAlert, info: ShieldCheck };

/** Aviso âmbar, erro vermelho ou nota azul (info). Com mais de um item, fica recolhido em "N avisos ▾". */
export function Aviso({ tipo = "aviso", itens, children }: {
  tipo?: keyof typeof ESTILO; itens?: React.ReactNode[]; children?: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const Icone = ICONE[tipo];
  const lista = itens ?? (children ? [children] : []);
  if (!lista.length) return null;
  if (lista.length === 1) {
    return (
      <div role={tipo === "erro" ? "alert" : tipo === "info" ? "note" : "status"} className={cn("flex items-start gap-2 rounded-md border px-3 py-2 text-sm", ESTILO[tipo])}>
        <Icone className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 flex-1">{lista[0]}</div>
      </div>
    );
  }
  return (
    <div className={cn("rounded-md border text-sm", ESTILO[tipo])}>
      <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto}
        className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium">
        <Icone className="size-4 shrink-0" />
        {plural(lista.length, tipo === "erro" ? "erro" : "aviso", tipo === "erro" ? "erros" : "avisos")}
        <ChevronDown className={cn("ml-auto size-4 transition-transform", aberto && "rotate-180")} />
      </button>
      {aberto && <ul className="space-y-1 px-3 pb-2 pl-9">{lista.map((x, i) => <li key={i} className="list-disc">{x}</li>)}</ul>}
    </div>
  );
}
