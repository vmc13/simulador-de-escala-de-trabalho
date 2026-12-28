"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, MapPin, Search } from "lucide-react";
import { cn } from "cn";
import { AosPoucos } from "@/components/aos-poucos";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { plural, type Unidade } from "@/lib/api";
import { achaUnidade } from "@/lib/unidades";

export function BuscaUnidade({ valor, aoMudar, ...props }: { valor: string; aoMudar: (v: string) => void } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange">) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
      <Input aria-label="Buscar unidade" placeholder="Nome, código, CNPJ ou cidade" className="h-8 pl-8" value={valor} onChange={(e) => aoMudar(e.target.value)} {...props} />
    </div>
  );
}

/** Escolhe uma unidade numa janela com busca e os dados de cada uma: serve para 2 ou para 200.
 *  `todas`: rótulo da opção sem unidade (valor ""). `nota`: observação curta ao lado do nome. */
export function SeletorUnidade({ unidades, valor, aoMudar, todas, nota, rotulo = "Unidade", className }: {
  unidades: Unidade[]; valor: string; aoMudar: (nome: string) => void; todas?: string; nota?: (u: Unidade) => string | undefined; rotulo?: string; className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const lista = unidades.filter((u) => achaUnidade(u, busca));
  const mudarAberto = (a: boolean) => { setAberto(a); if (a) setBusca(""); };  // limpa ao abrir: ao fechar, a lista piscaria inteira
  const escolher = (nome: string) => { mudarAberto(false); if (nome !== valor) aoMudar(nome); };
  const linha = "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`${rotulo}: ${valor || todas || "escolher"}`} onClick={() => mudarAberto(true)}
        className={cn("flex h-8 min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-left text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", className)}>
        <MapPin className="size-4 shrink-0 text-marca-escura" />
        <span className={cn("min-w-0 flex-1 truncate", !valor && !todas && "font-normal text-muted-foreground")}>{valor || todas || "Escolha a unidade"}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      <Dialog open={aberto} onOpenChange={mudarAberto}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>{rotulo === "Unidade" ? "Escolha a unidade" : rotulo}</DialogTitle></DialogHeader>
          <BuscaUnidade autoFocus valor={busca} aoMudar={setBusca} onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (busca.trim() && lista.length) escolher(lista[0].nome);
          }} />
          <ul aria-label="Unidades" className="-mx-2 max-h-[60vh] overflow-y-auto px-2">
            {todas && !busca && <li><button type="button" aria-current={!valor || undefined} onClick={() => escolher("")} className={cn(linha, !valor && "bg-accent")}>
              <span className="flex-1 font-medium">{todas}</span>{!valor && <Check className="size-4 text-marca-escura" />}</button></li>}
            <AosPoucos itens={lista} chave={busca}>{(parte) => parte.map((u) => {
              const obs = nota?.(u);
              const dados = [u.cnpj, u.cidade].filter(Boolean).join(" · ");
              return (
                <li key={u.nome}><button type="button" aria-current={u.nome === valor || undefined} onClick={() => escolher(u.nome)} className={cn(linha, u.nome === valor && "bg-accent")}>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5 font-medium">{u.nome}
                      {u.codigo && <Badge variant="outline" className="font-normal tabular-nums">{u.codigo}</Badge>}
                      {u.ativa === 0 && <Badge variant="outline">desligada</Badge>}
                      {obs && <span className="text-xs font-normal text-muted-foreground">{obs}</span>}</span>
                    {u.razao_social && <span className="block text-xs text-muted-foreground">{u.razao_social}</span>}
                    {dados && <span className="block text-xs text-muted-foreground tabular-nums">{dados}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{plural(u.colaboradores, "pessoa", "pessoas")}</span>
                  <Check className={cn("size-4 shrink-0 text-marca-escura", u.nome !== valor && "invisible")} />
                </button></li>
              );
            })}</AosPoucos>
          </ul>
          <p role="status" className="text-xs text-muted-foreground">{!lista.length ? "Nenhuma unidade com essa busca." : busca ? `${lista.length} de ${unidades.length}` : plural(unidades.length, "unidade", "unidades")}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
