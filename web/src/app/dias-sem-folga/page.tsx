"use client";

import { Carregando, Falha } from "@/components/blocos";
import { ModelosFolga } from "@/components/modelos-folga";
import { useSelecao } from "@/components/shell";
import { Topo } from "@/components/topo";
import { useConfig } from "@/lib/config";

export default function PaginaDiasSemFolga() {
  const { todasUnidades } = useSelecao();
  const { cfg, erro, ler, gravar } = useConfig();
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!cfg) return <Carregando />;
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo />
      <ModelosFolga modelos={cfg.modelos_folga} unidades={todasUnidades.map((u) => u.nome)} regras={cfg.regras}
        salvar={(modelos_folga) => gravar({ modelos_folga }, "Modelos salvos")} />
    </div>
  );
}
