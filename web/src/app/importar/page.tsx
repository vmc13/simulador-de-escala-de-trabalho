"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarDays, ChartLine, MapPin, Upload, Users } from "lucide-react";
import { cn } from "cn";
import { Importador } from "@/components/importador";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, dataBR, MESES, plural } from "@/lib/api";
import { useAcao } from "@/lib/config";

type Oque = "pessoas" | "unidades" | "movimento" | "escala";

export default function PaginaImportar() {
  const { status, aparencia, todasUnidades } = useSelecao();
  const [oque, setOque] = useState<Oque>("pessoas");
  useEffect(() => {
    const o = new URLSearchParams(location.search).get("o");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vem do botão de um aviso (SOLUCAO)
    if (o === "escala" || o === "movimento" || o === "unidades") setOque(o);
  }, []);
  const n = status?.cadastro.colaboradores ?? 0;
  const comDados = todasUnidades.filter((u) => u.codigo || u.cnpj || u.razao_social).length;
  const itens = [
    { id: "pessoas" as const, icone: Users, nome: "Equipe", estado: n ? plural(n, "pessoa", "pessoas") : "comece por aqui", feito: n > 0 },
    { id: "unidades" as const, icone: MapPin, nome: "Dados das unidades", estado: comDados ? `${comDados} de ${todasUnidades.length}` : "opcional", feito: comDados > 0 },
    ...(aparencia.usa_movimento ? [{ id: "movimento" as const, icone: ChartLine, nome: aparencia.movimento[0].toUpperCase() + aparencia.movimento.slice(1) + " por dia", estado: status?.movimento_ate ? `até ${dataBR(status.movimento_ate)}` : "opcional", feito: !!status?.movimento_ate }] : []),
    { id: "escala" as const, icone: CalendarDays, nome: "Escala que já uso", estado: "opcional", feito: false },
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      <Topo />
      <div role="tablist" aria-label="O que importar" className="flex flex-wrap gap-x-1 border-b">
        {itens.map((i) => (
          <button key={i.id} type="button" role="tab" aria-selected={oque === i.id} onClick={() => setOque(i.id)}
            className={cn("-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-left text-sm", oque === i.id ? "border-marca font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
            <i.icone className="size-4" />{i.nome}<span className={cn("text-xs font-normal", i.feito ? "text-emerald-700" : "text-muted-foreground")}>{i.estado}</span>
          </button>
        ))}
      </div>
      {oque === "escala" ? (n ? <EscalaAtual /> : <SemEquipe />) : oque !== "pessoas" && !n ? <SemEquipe /> : <Importador key={oque} tipo={oque} />}
    </div>
  );
}

/** A escala do mês atual, feita fora daqui: continua a contagem de folgas e domingos. */
function EscalaAtual() {
  const { ocupado, rodar } = useAcao();
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const enviar = (f: File) => rodar(async () => {
    const form = new FormData();
    form.append("arquivo", f);
    const r = await api<{ mes: number; ano: number; unidades: Record<string, number>; sem_cadastro: string[] }>("/importar-escala", { form });
    toast.success(`Escala de ${MESES[r.mes - 1].toLowerCase()} de ${r.ano} importada em ${plural(Object.keys(r.unidades).length, "unidade", "unidades")}.${r.sem_cadastro.length ? ` Fora da equipe: ${r.sem_cadastro.join(", ")}.` : ""}`, { duration: 10000, action: { label: "Ver a escala", onClick: () => router.push("/escala") } });
  });
  return (
    <Card><CardContent className="space-y-4 text-sm">
      <p>Assim, quem já trabalhou os últimos domingos ou está há dias sem folga começa o mês novo com a conta certa.</p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-xs tabular-nums"><caption className="sr-only">Exemplo do formato esperado</caption>
          <thead className="bg-muted/60 text-left"><tr>{["Colaborador", "Local", "01/01/2027", "02/01/2027", "03/01/2027", "…"].map((x) => <th key={x} className="px-3 py-1.5 font-medium">{x}</th>)}</tr></thead>
          <tbody className="divide-y">{[["Ana Exemplo", "Centro", "", "F", "", "…"], ["Bruno Exemplo", "Centro", "F", "", "FER", "…"]].map((l) => <tr key={l[0]}>{l.map((c, i) => <td key={i} className="px-3 py-1.5">{c}</td>)}</tr>)}</tbody></table>
      </div>
      <p className="text-muted-foreground">Excel (.xlsx), com esses títulos de coluna. <b className="font-medium text-foreground">F</b> é folga, <b className="font-medium text-foreground">FER</b> é fechado, vazio é trabalho.</p>
      <input ref={ref} type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ""; }} />
      <Button disabled={ocupado} onClick={() => ref.current?.click()}><Upload /> Enviar escala</Button>
    </CardContent></Card>
  );
}
