"use client";

import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type Opcao<T extends string> = { valor: T; rotulo: React.ReactNode; dica?: string; desabilitado?: boolean };

/** Grupo de opções exclusivas (ex.: 42h | 40h, Pessoas | Pedidos, unidades). Uma sempre fica marcada. */
export function Segmentado<T extends string>({ valor, opcoes, aoMudar, desabilitado, className, rotulo }: {
  valor: T; opcoes: Opcao<T>[]; aoMudar: (v: T) => void; desabilitado?: boolean; className?: string; rotulo?: string;
}) {
  return (
    <ToggleGroup
      aria-label={rotulo}
      // o prefixo deixa uma opção ter valor vazio ("todas", "padrão"): o Toggle ignora value=""
      value={[`=${valor}`]}
      onValueChange={(v) => { if (v[0] && v[0] !== `=${valor}`) aoMudar(v[0].slice(1) as T); }}
      disabled={desabilitado}
      className={cn("inline-flex shrink-0 items-center rounded-md bg-muted p-0.5", className)}
    >
      {opcoes.map((o) => {
        const botao = (
          <Toggle key={o.valor} value={`=${o.valor}`} disabled={o.desabilitado}
            className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[5px] px-2.5 text-[0.8rem] font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[pressed]:bg-background data-[pressed]:text-foreground data-[pressed]:shadow-sm">
            {o.rotulo}
          </Toggle>
        );
        return o.dica ? (
          <Tooltip key={o.valor}><TooltipTrigger render={botao} /><TooltipContent>{o.dica}</TooltipContent></Tooltip>
        ) : botao;
      })}
    </ToggleGroup>
  );
}

const LETRAS = ["S", "T", "Q", "Q", "S", "S", "D"];
const NOMES = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

/** [4, 5] → "sexta e sábado" */
export const listaDias = (dias: number[]) => new Intl.ListFormat("pt-BR").format(dias.map((d) => NOMES[d]));

/** [0, 1, 2, 3] → "segunda a quinta"; dias soltos: "segunda e quarta" */
export const faixaDias = (dias: number[]) => dias.length > 2 && dias[dias.length - 1] - dias[0] === dias.length - 1
  ? `${NOMES[dias[0]]} a ${NOMES[dias[dias.length - 1]]}` : listaDias(dias);

/** Dias da semana marcáveis (0 = segunda). Nenhum, um ou vários. */
export function DiasSemana({ valor, aoMudar, rotulo, grande }: { valor: number[]; aoMudar: (v: number[]) => void; rotulo: string; grande?: boolean }) {
  return (
    <ToggleGroup multiple aria-label={rotulo} value={valor.map(String)} onValueChange={(v) => aoMudar(v.map(Number).sort())}
      className="inline-flex items-center gap-0.5">
      {LETRAS.map((l, k) => (
        <Toggle key={k} value={String(k)} aria-label={NOMES[k]} title={NOMES[k]}
          className={cn("rounded font-medium text-muted-foreground ring-1 ring-border transition-colors hover:text-foreground data-[pressed]:bg-primary data-[pressed]:text-primary-foreground data-[pressed]:ring-primary",
            grande ? "size-7 text-xs" : "size-5 text-[11px]")}>
          {l}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
