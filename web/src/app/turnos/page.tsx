"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { Carregando, Falha } from "@/components/blocos";
import { SeletorUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { TurnoDia } from "@/lib/api";
import { useConfig } from "@/lib/config";
import { duracao } from "@/lib/turno";

type Linha = Omit<TurnoDia, "id"> & { id?: string };
const PRONTOS: [string, Linha[]][] = [
  ["Manhã, tarde e noite", [{ nome: "Manhã", inicio: "06:00", fim: "14:00" }, { nome: "Tarde", inicio: "14:00", fim: "22:00" }, { nome: "Noite", inicio: "22:00", fim: "06:00" }]],
  ["Abertura e fechamento", [{ nome: "Abertura", inicio: "08:00", fim: "15:00" }, { nome: "Fechamento", inicio: "15:00", fim: "22:00" }]],
  ["Dia e noite", [{ nome: "Dia", inicio: "07:00", fim: "19:00" }, { nome: "Noite", inicio: "19:00", fim: "07:00" }]],
];
const GERAL = "";

export default function PaginaTurnos() {
  const { todasUnidades } = useSelecao();
  const { cfg, erro, ler, ocupado, gravar } = useConfig();
  const [unidade, setUnidade] = useState(GERAL);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!cfg) return <Carregando />;
  const proprios = cfg.turnos_dia_loja[unidade];
  const salvar = (lista: Linha[], ok = "Turnos do dia salvos") => gravar(unidade ? { turnos_dia_loja: { [unidade]: lista } } : { turnos_dia_geral: lista }, ok);
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-16">
      <Topo />
      {todasUnidades.length > 1 && <SeletorUnidade className="h-9 w-full max-w-sm" unidades={todasUnidades} valor={unidade} aoMudar={setUnidade} todas="Todas as unidades"
        nota={(u) => (cfg.turnos_dia_loja[u.nome] ? "turnos próprios" : undefined)} />}
      {/* a chave recomeça a edição ao trocar de unidade e depois de salvar */}
      <Lista key={`${unidade}|${JSON.stringify(proprios ?? cfg.turnos_dia_geral)}`} inicial={proprios ?? cfg.turnos_dia_geral} ocupado={ocupado} salvar={salvar}
        nota={!unidade ? undefined : proprios ? "Só esta unidade usa estes turnos." : "Igual a todas as unidades. Se mudar algo, vale só para esta."}
        voltar={unidade && proprios ? () => salvar([], "Voltou a usar os turnos de todas as unidades") : undefined} />
      {cfg.turnos_dia_geral.length + Object.keys(cfg.turnos_dia_loja).length > 0 && (
        <p className="text-sm text-muted-foreground">Próximo passo: <Link href="/minimos" className="font-medium text-primary underline-offset-4 hover:underline">diga quantas pessoas cada turno precisa</Link>.</p>
      )}
    </div>
  );
}

function Lista({ inicial, ocupado, salvar, nota, voltar }: { inicial: Linha[]; ocupado: boolean; salvar: (l: Linha[]) => void; nota?: string; voltar?: () => void }) {
  const [linhas, setLinhas] = useState(inicial);
  const mudar = (i: number, campo: Partial<Linha>) => setLinhas(linhas.map((l, k) => (k === i ? { ...l, ...campo } : l)));
  const mudou = JSON.stringify(linhas) !== JSON.stringify(inicial);
  return (
    <Card className="gap-4 p-4 text-sm">
      {!linhas.length && (
        <div className="space-y-2">
          <p className="text-muted-foreground">Hoje o sistema só confere o total de pessoas por dia. Crie turnos para garantir gente em cada parte do dia.</p>
          <div className="flex flex-wrap gap-2">{PRONTOS.map(([nome, ls]) => <Button key={nome} variant="outline" size="sm" onClick={() => setLinhas(ls)}>{nome}</Button>)}</div>
        </div>
      )}
      <ul className="space-y-2">
        {linhas.map((l, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Nome do turno ${i + 1}`} className="h-8 w-40 max-sm:w-[calc(100%-2.75rem)]" maxLength={20} placeholder="Nome" value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} />
            <span className="flex items-center gap-2 max-sm:order-2"><Input type="time" aria-label={`Início do turno ${i + 1}`} className="h-8 w-26" value={l.inicio} onChange={(e) => mudar(i, { inicio: e.target.value })} />
            às
            <Input type="time" aria-label={`Fim do turno ${i + 1}`} className="h-8 w-26" value={l.fim} onChange={(e) => mudar(i, { fim: e.target.value })} />
            <span className="w-12 text-xs text-muted-foreground">{l.inicio && l.fim ? duracao([l.inicio, l.fim], 0) : ""}</span></span>
            <Button size="icon-sm" variant="ghost" aria-label={`Remover ${l.nome || `turno ${i + 1}`}`} onClick={() => setLinhas(linhas.filter((_, k) => k !== i))}><Trash2 /></Button>
          </li>
        ))}
      </ul>
      {nota && <p className="text-xs text-muted-foreground">{nota}</p>}
      {linhas.length > 0 && <p className="text-xs text-muted-foreground">Conta para o turno quem trabalha pelo menos metade dele.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={linhas.length >= 6} onClick={() => setLinhas([...linhas, { nome: "", inicio: linhas.at(-1)?.fim ?? "08:00", fim: "" }])}><Plus /> Adicionar turno</Button>
        {voltar && <Button size="sm" variant="ghost" disabled={ocupado} onClick={voltar}>Usar os de todas as unidades</Button>}
        <Button size="sm" className="ml-auto" disabled={ocupado || !mudou} onClick={() => salvar(linhas)}>Salvar</Button>
      </div>
    </Card>
  );
}
