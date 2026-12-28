"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Mostra uma lista longa em partes, com "Mostrar mais". `chave`: a busca e os filtros; quando muda, volta ao começo. */
export function AosPoucos<T>({ itens, chave = "", por = 100, children }: { itens: T[]; chave?: string; por?: number; children: (parte: T[]) => React.ReactNode }) {
  const [visto, setVisto] = useState({ chave, n: por });
  const n = visto.chave === chave ? visto.n : por;
  const resto = itens.length - n;
  return <>
    {children(resto > 0 ? itens.slice(0, n) : itens)}
    {resto > 0 && <Button type="button" variant="outline" className="w-full" onClick={() => setVisto({ chave, n: n + por })}>Mostrar mais {Math.min(por, resto)} <span className="font-normal text-muted-foreground">(faltam {resto})</span></Button>}
  </>;
}
