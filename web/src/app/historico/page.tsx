"use client";

import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Carregando, Falha, Kpi, Vazio } from "@/components/blocos";
import { Topo } from "@/components/topo";
import { useSelecao } from "@/components/shell";
import { api, dataBR, DIAS, MESES, num, plural, type Dia, type Unidade } from "@/lib/api";

type Historico = { unidade: Unidade; dias: (Dia & { faturamento: number | null })[] };

export default function PaginaHistorico() {
  const { unidade, ano, mes, aparencia: { movimento } } = useSelecao();
  const [h, setH] = useState<Historico | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => api<Historico>(`/historico?unidade=${encodeURIComponent(unidade)}&ano=${ano}&mes=${mes}`)
    .then((x) => { setH(x); setErro(""); }).catch((e) => setErro((e as Error).message)), [unidade, ano, mes]);
  useEffect(() => { ler(); }, [ler]);

  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!h) return <Carregando texto="Carregando histórico…" />;
  const dias = h.dias.filter((d) => d.pedidos != null);
  const total = dias.reduce((s, d) => s + (d.pedidos ?? 0), 0);
  const valor = dias.reduce((s, d) => s + (d.faturamento ?? 0), 0);
  const top = dias.toSorted((a, b) => (b.pedidos ?? 0) - (a.pedidos ?? 0)).slice(0, 5);
  const semDado = h.dias.length - dias.length;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Topo sub={`${unidade} — ${MESES[mes - 1]} de ${ano}`} />
      {!dias.length ? <Vazio texto={h.unidade.tem_movimento ? "Sem movimento registrado neste mês." : `${unidade} ainda não tem movimento importado. É opcional: um administrador importa em Importar planilhas.`} /> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi rotulo={`Total de ${movimento} no mês`} valor={num(total)} sub={`${plural(dias.length, "dia", "dias")} com registro${semDado ? ` · ${semDado} sem` : ""}`} />
          <Kpi rotulo="Média por dia" valor={num(total / dias.length)} />
          <Kpi rotulo="Melhor dia" valor={num(top[0].pedidos)} sub={`${dataBR(top[0].data)} (${DIAS[top[0].dsem]})`} />
          {valor > 0 && <Kpi rotulo="Valor" valor={valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })} />}
        </div>
        <Card size="sm">
          <CardHeader><CardTitle className="text-sm">{movimento[0].toUpperCase() + movimento.slice(1)} por dia</CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer>
              <BarChart data={h.dias.map((d) => ({ dia: d.data.slice(8), quantidade: d.pedidos }))}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="dia" tickLine={false} fontSize={11} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} width={36} />
                <Tooltip formatter={(v) => num(Number(v))} labelFormatter={(l) => `Dia ${l}`} />
                <Bar dataKey="quantidade" name={movimento} fill="var(--marca)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader><CardTitle className="text-sm">Dias mais fortes</CardTitle></CardHeader>
          <CardContent>
            <ol className="divide-y text-sm">
              {top.map((d) => (
                <li key={d.data} className="flex items-baseline gap-2 py-1.5">
                  <span className="tabular-nums">{dataBR(d.data)}</span><span className="text-xs text-muted-foreground">{DIAS[d.dsem]}</span>
                  <span className="truncate text-xs text-marca-escura">{d.data_especial ?? ""}</span>
                  <span className="ml-auto font-semibold tabular-nums">{num(d.pedidos)}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </>}
    </div>
  );
}
