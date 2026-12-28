"use client";

import { useState } from "react";
import { ArrowRight, Undo2 } from "lucide-react";
import { Vazio } from "@/components/blocos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dataBR, plural, type Cenario, type Escala } from "@/lib/api";
import { listarEdicoes, type Edicao } from "@/lib/edicoes";
import { distintivo, repetidos } from "@/lib/pessoas";
import { ESTADO, type Destaque } from "@/lib/grade";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
const Estado = ({ e }: { e: string }) => <Badge variant="outline" className={ESTADO[e]?.classe}>{ESTADO[e]?.nome ?? e}</Badge>;

/** O que foi trocado à mão na grade: ver onde, desfazer uma ou todas. Sempre pergunta antes de desfazer. */
export function HistoricoEdicoes({ cenario, esc, fechar, mostrar, desfazer }: {
  cenario: Cenario; esc: Escala; fechar: () => void; mostrar: (d: Destaque) => void; desfazer: (es: Edicao[]) => void;
}) {
  const [confirmar, setConfirmar] = useState<Edicao[] | null>(null);
  const lista = listarEdicoes(cenario);
  const rep = repetidos(esc.pessoas);
  const nome = (pid: string) => { const n = esc.pessoas.find((p) => p.id === pid)?.nome; return n && rep.has(n) ? [n, distintivo(pid)].filter(Boolean).join(" · ") : n; };
  const refaz = confirmar?.some((e) => e.de === undefined);
  if (confirmar) {
    const [e] = confirmar, uma = confirmar.length === 1;
    return (
      <Dialog open onOpenChange={(o) => !o && setConfirmar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{uma ? "Desfazer esta edição?" : `Desfazer as ${confirmar.length} edições?`}</DialogTitle>
            <DialogDescription>
              {uma ? `${nome(e.pid) ?? "Pessoa fora da equipe"}, ${dataBR(e.data)}. ` : ""}
              {refaz ? "O sistema não guardou como estava antes: a escala será gerada de novo e outras folgas podem mudar." : uma ? "O dia volta a ser como o sistema tinha montado." : "Esses dias voltam a ser como o sistema tinha montado."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmar(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={() => { desfazer(confirmar); setConfirmar(null); }}><Undo2 /> Sim, desfazer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Histórico de edições</DialogTitle>
          <DialogDescription>{lista.length ? `${plural(lista.length, "dia trocado", "dias trocados")} à mão neste mês. Gerar escala mantém essas trocas.` : "Dias trocados à mão neste mês."}</DialogDescription>
        </DialogHeader>
        {!lista.length ? <Vazio texto="Nenhuma edição. Clique num dia da grade para trocar entre trabalho, folga e convocação." /> : (
          <ul className="max-h-[55vh] divide-y overflow-y-auto text-sm">
            {lista.map((e) => {
              const quem = nome(e.pid);
              return (
                <li key={`${e.pid}|${e.data}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
                  <div className="min-w-40 flex-1"><span className="font-medium">{quem ?? "Pessoa fora da equipe"}</span>
                    <span className="block text-xs text-muted-foreground">Dia {dataBR(e.data)}{e.em && ` · trocado em ${quando(e.em)}`}</span></div>
                  <span className="flex items-center gap-1.5">{e.de && <><Estado e={e.de} /><ArrowRight aria-label="para" className="size-3.5 text-muted-foreground" /></>}<Estado e={e.para} /></span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="ghost" disabled={!quem} aria-label={`Ver ${quem ?? ""}, ${dataBR(e.data)}`} onClick={() => quem && mostrar({ id: e.pid, data: e.data })}>Ver</Button>
                    <Button size="sm" variant="outline" aria-label={`Desfazer ${quem ?? ""}, ${dataBR(e.data)}`} onClick={() => setConfirmar([e])}>Desfazer</Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <DialogFooter>
          {lista.length > 1 && <Button variant="outline" className="text-destructive sm:mr-auto" onClick={() => setConfirmar(lista)}><Undo2 /> Desfazer todas</Button>}
          <Button variant={lista.length > 1 ? "default" : "outline"} onClick={fechar}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
