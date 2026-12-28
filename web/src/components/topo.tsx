"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import { Carregando, Vazio } from "@/components/blocos";
import { Cabecalho } from "@/components/cabecalho";
import { useSelecao } from "@/components/shell";
import { Button } from "@/components/ui/button";

/** Topo da página: título e frase vêm do menu (lib/menu.ts), para o nome ser sempre o mesmo nos dois lugares. */
export function Topo({ sub, ...resto }: Omit<React.ComponentProps<typeof Cabecalho>, "titulo">) {
  const { pagina } = useSelecao();
  return <Cabecalho titulo={pagina?.rotulo ?? ""} sub={sub ?? pagina?.sub} {...resto} />;
}

/** Páginas que dependem da equipe, quando ela ainda não existe. */
export function SemEquipe() {
  const { usuario, prontas } = useSelecao();
  if (!prontas) return <Carregando texto="Carregando…" />;  // ainda não dá para dizer que está vazia
  return <Vazio icone={Users} texto="Esta página usa a sua equipe, que ainda está vazia."
    acao={usuario?.papel === "admin" && <Button nativeButton={false} render={<Link href="/importar" />}>Trazer a equipe</Button>} />;
}
