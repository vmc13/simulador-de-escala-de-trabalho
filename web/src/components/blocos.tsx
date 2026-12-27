import { CloudAlert, Inbox, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function Kpi({ rotulo, valor, sub }: { rotulo: string; valor: React.ReactNode; sub?: string }) {
  return (
    <Card size="sm">
      <CardContent>
        <div className="text-xs text-muted-foreground">{rotulo}</div>
        <div className="text-2xl font-semibold tabular-nums">{valor}</div>
        {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

/** Estado vazio: ícone, uma frase curta e, se fizer sentido, uma ação. */
export function Vazio({ texto, icone: Icone = Inbox, acao }: { texto: string; icone?: React.ComponentType<{ className?: string }>; acao?: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center text-sm text-muted-foreground">
        <Icone className="size-8 text-muted-foreground/50" />
        <p className="max-w-md">{texto}</p>
        {acao}
      </CardContent>
    </Card>
  );
}

/** A página não carregou: o motivo e como sair dali. Erro de uma ação (salvar, enviar) usa toast ou Aviso, sem trocar a tela. */
export function Falha({ erro, denovo }: { erro: string; denovo: () => void }) {
  return <div role="alert"><Vazio icone={CloudAlert} texto={erro} acao={<Button variant="outline" onClick={denovo}><RotateCw /> Tentar de novo</Button>} /></div>;
}

function Pilula({ texto }: { texto: string }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded-full bg-background px-4 py-2 text-sm shadow-sm ring-1 ring-border">
      <Loader2 className="size-4 animate-spin text-primary" />{texto}
    </div>
  );
}

/** Carregando. `esqueleto`: rascunho cinza de uma grade por trás; `sobreposto`: por cima do conteúdo que já está na tela. */
export function Carregando({ texto = "Carregando…", esqueleto, sobreposto }: { texto?: string; esqueleto?: boolean; sobreposto?: boolean }) {
  if (sobreposto) {
    return <div className="absolute inset-0 z-40 flex items-start justify-center rounded-xl bg-background/60 pt-24 backdrop-blur-[1px]"><Pilula texto={texto} /></div>;
  }
  if (!esqueleto) return <div className="flex justify-center py-16"><Pilula texto={texto} /></div>;
  return (
    <Card className="relative overflow-hidden py-0">
      <div className="space-y-2 p-4" aria-hidden>
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex gap-1.5">
            <div className="h-6 w-48 shrink-0 animate-pulse rounded bg-muted" />
            {Array.from({ length: 20 }, (_, j) => <div key={j} className="h-6 flex-1 animate-pulse rounded bg-muted/60" style={{ animationDelay: `${(i + j) * 40}ms` }} />)}
          </div>
        ))}
      </div>
      <div className="absolute inset-0 flex items-center justify-center"><Pilula texto={texto} /></div>
    </Card>
  );
}
