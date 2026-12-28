"use client";

import { useEffect, useState } from "react";
import { AosPoucos } from "@/components/aos-poucos";
import { Aviso } from "@/components/aviso";
import { Vazio } from "@/components/blocos";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, MESES } from "@/lib/api";
import { salvoEm } from "@/lib/cenarios";

type Registro = { quando: string; quem: string; email: string | null; acao: "gerou" | "salvou" | "aprovou" | "excluiu"; cenario: string | null; detalhe: string | null };
const COR = { gerou: "bg-slate-400", salvou: "bg-sky-500", aprovou: "bg-emerald-500", excluiu: "bg-red-500" };

/** Auditoria da escala de uma unidade no mês: quem gerou, salvou, aprovou ou excluiu, do mais novo ao mais antigo. */
export function HistoricoEscala({ unidade, ano, mes, fechar }: { unidade: string; ano: number; mes: number; fechar: () => void }) {
  const [lista, setLista] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    api<Registro[]>(`/auditoria?unidade=${encodeURIComponent(unidade)}&ano=${ano}&mes=${mes}`).then(setLista).catch((e) => setErro((e as Error).message));
  }, [unidade, ano, mes]);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quem fez o quê</DialogTitle>
          <DialogDescription>{unidade}, {MESES[mes - 1].toLowerCase()} de {ano}. Este registro não pode ser apagado.</DialogDescription>
        </DialogHeader>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {!lista ? !erro && <p className="text-sm text-muted-foreground">Carregando…</p>
          : !lista.length ? <Vazio texto="Nada registrado neste mês. O que foi feito antes de o registro existir não aparece." />
          : <div className="max-h-[60vh] overflow-y-auto"><AosPoucos itens={lista}>{(parte) => <ul className="divide-y text-sm">
            {parte.map((r, i) => (
              <li key={i} className="flex gap-2.5 py-2">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${COR[r.acao]}`} />
                <div className="min-w-0">
                  <div><b className="font-medium" title={r.email ?? undefined}>{r.quem}</b> {r.acao} {r.cenario ? `“${r.cenario}”` : "a escala"}{r.detalhe && <span className="text-muted-foreground"> ({r.detalhe})</span>}</div>
                  <div className="text-xs text-muted-foreground">{salvoEm(r.quando)}</div>
                </div>
              </li>
            ))}
          </ul>}</AosPoucos></div>}
      </DialogContent>
    </Dialog>
  );
}
