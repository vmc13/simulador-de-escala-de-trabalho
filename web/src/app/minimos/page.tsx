"use client";

import { useState } from "react";
import Link from "next/link";
import { Carregando, Falha } from "@/components/blocos";
import { Minimos } from "@/components/minimos";
import { Escolha } from "@/components/escolha";
import { Segmentado } from "@/components/segmentado";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { useConfig } from "@/lib/config";
import { MUITAS } from "@/lib/unidades";

export default function PaginaMinimos() {
  const { todasUnidades } = useSelecao();
  const { cfg, erro, ler, gravar } = useConfig();
  const [turno, setTurno] = useState("");
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!cfg) return <Carregando />;
  // Um turno de unidade pode ter o mesmo id do geral (copiado dele): aparece uma vez só.
  const turnos = Object.values(Object.fromEntries([...Object.values(cfg.turnos_dia_loja).flat(), ...cfg.turnos_dia_geral].map((t) => [t.id, t])));
  const atual = turnos.find((t) => t.id === turno);
  /** Turno que só algumas unidades têm: as outras não entram no quadro. */
  const usam = (id: string) => todasUnidades.filter((u) => (cfg.turnos_dia_loja[u.nome] ?? cfg.turnos_dia_geral).some((t) => t.id === id));
  const partes = [{ valor: "", rotulo: "Dia inteiro" }, ...turnos.map((t) => ({ valor: t.id, rotulo: `${t.nome} ${t.inicio}–${t.fim}` }))];
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo />
      {!cfg.setores.length ? <SemEquipe />
        : <>
          {turnos.length > MUITAS ? <Escolha rotulo="Parte do dia" className="sm:w-72" valor={turno} aoMudar={setTurno} opcoes={partes} />
            : turnos.length > 0 ? <div className="overflow-x-auto"><Segmentado rotulo="Parte do dia" valor={turno} aoMudar={setTurno} opcoes={partes} /></div>
            : <p className="text-sm text-muted-foreground">Precisa de gente em cada parte do dia? <Link href="/turnos" className="font-medium text-primary underline-offset-4 hover:underline">Crie os turnos do dia</Link>.</p>}
          {atual
            ? <Minimos key={atual.id} turno={atual.nome} geral={cfg.minimos_turno[atual.id].geral} porUnidade={cfg.minimos_turno[atual.id].loja} unidades={usam(atual.id)}
              salvar={(c) => gravar({ minimos_turno: { [atual.id]: { geral: c.minimos_geral, loja: c.minimos_loja } } }, `Mínimos do turno ${atual.nome} salvos`)} />
            : <Minimos geral={cfg.minimos_geral} porUnidade={cfg.minimos_loja} unidades={todasUnidades} salvar={(corpo) => gravar(corpo, "Mínimos salvos")} />}
        </>}
    </div>
  );
}
