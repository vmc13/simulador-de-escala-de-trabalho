"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useSelecao } from "@/components/shell";
import { Button } from "@/components/ui/button";
import type { AvisoEscala } from "@/lib/api";
import { menu, pode } from "@/lib/menu";
import { SOLUCAO } from "@/lib/regras";

/** Botão para a página que resolve um aviso ou irregularidade (SOLUCAO). Não aparece para quem não tem acesso a ela. */
export function Resolver({ tipo }: { tipo: string }) {
  const { usuario, aparencia } = useSelecao();
  const s = SOLUCAO[tipo];
  const pagina = s && menu(aparencia).flatMap((g) => g.itens).find((i) => i.href === s.href.split("?")[0]);
  if (!pagina || !pode(pagina, usuario?.papel)) return null;
  return <Button size="sm" variant="outline" className="shrink-0 bg-background text-foreground" nativeButton={false} render={<Link href={s.href} />}>{s.botao ?? `Abrir ${pagina.rotulo}`} <ArrowRight /></Button>;
}

/** Um aviso da escala com o botão ao lado. `acao` troca o botão padrão do tipo. */
export function AvisoComSolucao({ aviso, acao }: { aviso: AvisoEscala; acao?: React.ReactNode }) {
  return <span className="flex flex-wrap items-center gap-x-3 gap-y-2"><span className="min-w-48 flex-1">{aviso.texto}</span>{acao || <Resolver tipo={aviso.tipo} />}</span>;
}
