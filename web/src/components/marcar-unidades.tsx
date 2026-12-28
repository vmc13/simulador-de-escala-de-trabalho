"use client";

import { useState } from "react";
import { cn } from "cn";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { achaUnidade, MUITAS } from "@/lib/unidades";

/** Marca uma ou várias unidades. Com muitas, ganha busca, rolagem e "marcar todas". */
export function MarcarUnidades({ nomes, valor, aoMudar, nota }: { nomes: string[]; valor: string[]; aoMudar: (v: string[]) => void; nota?: (nome: string) => string | undefined }) {
  const { todasUnidades } = useSelecao();
  const [busca, setBusca] = useState("");
  const muitas = nomes.length > MUITAS;
  const porNome = new Map(todasUnidades.map((u) => [u.nome, u])), marcadas = new Set(valor);
  const visiveis = nomes.filter((n) => achaUnidade(porNome.get(n) ?? { nome: n }, busca));
  const faltam = visiveis.filter((n) => !marcadas.has(n));
  return (
    <div className="space-y-2">
      {muitas && <>
        <BuscaUnidade valor={busca} aoMudar={setBusca} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span role="status" className="mr-auto">{valor.length} de {nomes.length} marcadas</span>
          <Button type="button" size="xs" variant="ghost" disabled={!faltam.length} onClick={() => aoMudar([...valor, ...faltam])}>{busca ? "Marcar as encontradas" : "Marcar todas"}</Button>
          <Button type="button" size="xs" variant="ghost" disabled={!valor.length} onClick={() => aoMudar([])}>Desmarcar todas</Button>
        </div>
      </>}
      <div className={cn("flex flex-wrap gap-1.5", muitas && "max-h-48 overflow-y-auto rounded-lg border p-2")}>
        <AosPoucos itens={visiveis} chave={busca}>{(parte) => parte.map((n) => {
          const on = marcadas.has(n), obs = nota?.(n);
          return (
            <button key={n} type="button" aria-pressed={on} onClick={() => aoMudar(on ? valor.filter((x) => x !== n) : [...valor, n])}
              className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
              {n}{obs && !on && <span className="text-xs text-muted-foreground"> · {obs}</span>}
            </button>
          );
        })}</AosPoucos>
        {!visiveis.length && <span className="text-sm text-muted-foreground">Nenhuma unidade com essa busca.</span>}
      </div>
    </div>
  );
}

/** Nomes em etiquetas; com muitos, mostra os primeiros e um botão para ver o resto. */
export function NomesUnidades({ nomes }: { nomes: string[] }) {
  const [todos, setTodos] = useState(false);
  const visiveis = todos || nomes.length <= MUITAS ? nomes : nomes.slice(0, MUITAS - 1);
  return <>
    {visiveis.map((n) => <Badge key={n} variant="outline">{n}</Badge>)}
    {nomes.length > MUITAS && <Button type="button" size="xs" variant="ghost" aria-expanded={todos} onClick={() => setTodos(!todos)}>{todos ? "Mostrar menos" : `mais ${nomes.length - visiveis.length}`}</Button>}
  </>;
}
