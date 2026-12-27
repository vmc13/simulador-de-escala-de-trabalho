"use client";

import { Ellipsis } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type ItemMenu = { rotulo: string; icone?: React.ComponentType<{ className?: string }>; aoClicar: () => void; desabilitado?: boolean; perigo?: boolean; separar?: boolean };

/** Topo de cada tela: título, frase, controles e ação principal. `menu`: as outras ações, em botões à vista no computador e no "⋯" do celular. */
export function Cabecalho({ titulo, info, sub, extra, acao, menu }: {
  titulo: string; info?: React.ReactNode; sub?: React.ReactNode; extra?: React.ReactNode; acao?: React.ReactNode; menu?: ItemMenu[];
}) {
  return (
    <div className="space-y-2">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="flex items-center gap-1 text-xl font-semibold">{titulo}{info && <span className="contents print:hidden">{info}</span>}</h1>
        {sub && <p className="text-sm text-muted-foreground md:truncate">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:[&>button]:h-10 max-md:[&>button]:grow print:hidden">
        {extra}
        {acao}
        {menu && menu.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Mais ações" className="w-10 grow-0! md:hidden"><Ellipsis /></Button>} />
            <DropdownMenuContent align="end" className="min-w-48">
              {menu.map((m) => [
                m.separar && <DropdownMenuSeparator key={`s-${m.rotulo}`} />,
                <DropdownMenuItem key={m.rotulo} disabled={m.desabilitado} variant={m.perigo ? "destructive" : "default"} onClick={m.aoClicar}>
                  {m.icone && <m.icone />}{m.rotulo}
                </DropdownMenuItem>,
              ])}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
    {menu && menu.length > 0 && (
      <div className="-ml-2 flex flex-wrap gap-x-1 max-md:hidden print:hidden">
        {menu.map((m) => <Button key={m.rotulo} size="sm" variant="ghost" disabled={m.desabilitado} className={m.perigo ? "text-destructive" : "text-muted-foreground"} onClick={m.aoClicar}>{m.icone && <m.icone />}{m.rotulo}</Button>)}
      </div>
    )}
    </div>
  );
}
