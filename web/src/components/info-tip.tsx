"use client";

import { Info } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Ícone (i) com a explicação sob demanda. Texto curto: tooltip ao passar o mouse.
 *  `popover`: abre ao clicar, para textos longos, listas ou links. */
export function InfoTip({ children, popover, rotulo = "Saiba mais", className }: {
  children: React.ReactNode; popover?: boolean; rotulo?: string; className?: string;
}) {
  const icone = (
    <button type="button" aria-label={rotulo}
      className={cn("inline-flex size-5 items-center justify-center rounded-full text-muted-foreground align-middle hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none", className)}>
      <Info className="size-3.5" />
    </button>
  );
  if (popover) {
    return (
      <Popover>
        <PopoverTrigger render={icone} />
        <PopoverContent className="w-80 space-y-2 text-sm leading-relaxed">{children}</PopoverContent>
      </Popover>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger render={icone} />
      <TooltipContent className="max-w-xs leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}
