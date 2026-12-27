import { Marca } from "@/components/marca";

/** Moldura das telas sem login (entrar, criar senha): cartão central com o logo. */
export function TelaAcesso({ titulo, sub, children }: { titulo: string; sub?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm space-y-6 rounded-xl border border-t-[6px] border-t-marca bg-background p-7 shadow-sm">
        <Marca />
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">{titulo}</h1>
          {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}
