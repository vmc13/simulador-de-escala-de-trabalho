"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip as Dica, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Topo } from "@/components/topo";
import { InfoTip } from "@/components/info-tip";
import { useSelecao } from "@/components/shell";
import { Carregando, Falha, Kpi, Vazio } from "@/components/blocos";
import { Aviso } from "@/components/aviso";
import { Segmentado } from "@/components/segmentado";
import { api, dataBR, DIAS, MESES, num, plural, type Dia, type Unidade } from "@/lib/api";

type Cel = { precisa: number; minimo: number; demanda: number | null; escaladas: number | null };
type Pessoas = { dias: Record<string, Record<string, Cel>>; quadro: Record<string, number>; setores: string[] };
type Previsao = { unidade: Unidade; aviso: string | null; dias: Dia[]; escala_base: string | null; pessoas: Pessoas };

export default function PaginaPrevisao() {
  const { unidade, ano, mes, aparencia: { movimento } } = useSelecao();
  const [p, setP] = useState<Previsao | null>(null);
  const [erro, setErro] = useState("");
  const [vista, setVista] = useState<"pessoas" | "pedidos">("pessoas");
  const ler = useCallback(() => api<Previsao>(`/previsao?unidade=${encodeURIComponent(unidade)}&ano=${ano}&mes=${mes}`)
    .then((x) => { setP(x); setErro(""); }).catch((e) => setErro((e as Error).message)), [unidade, ano, mes]);
  useEffect(() => { ler(); }, [ler]);

  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!p) return <Carregando texto="Carregando previsão…" />;
  if (!p.dias.length) {
    // unidade sem movimento importado: só pessoas por setor
    const dias = Object.keys(p.pessoas.dias).map((data) => ({ data, dsem: (new Date(data + "T12:00").getDay() + 6) % 7 }) as Dia);
    if (!dias.length) return <Vazio texto={p.aviso ?? "Esta unidade não tem previsão de movimento."} />;
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <Topo sub={`${unidade} — ${MESES[mes - 1]} de ${ano} · sem movimento importado: só o mínimo por setor`} />
        <ResumoPessoas p={p} />
        <Card size="sm"><CardHeader><CardTitle className="flex items-center gap-1 text-sm">Pessoas por setor em cada dia <ExplicaPessoas p={p} /></CardTitle></CardHeader>
          <CardContent><Calendario dias={dias} p={p} vista="pessoas" /></CardContent></Card>
      </div>
    );
  }

  const total = p.dias.reduce((s, d) => s + (d.pedidos ?? 0), 0);
  const picos = p.dias.filter((d) => d.nivel === "Pico");
  const reais = p.dias.filter((d) => d.real != null);
  const ajuste = p.dias.at(-1)?.ajuste ?? 1;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Topo sub={`${unidade} — ${MESES[mes - 1]} de ${ano}`}
        info={<InfoTip popover rotulo="Como é calculado">
          <p className="font-medium">Como é calculado</p>
          <p>Mediana dos dias comuns do mesmo mês e dia da semana no ano anterior, multiplicada pelo efeito que cada feriado, data comercial, véspera e dia seguinte teve no histórico da própria unidade.</p>
          <p>Com 4 semanas de movimento real no ano, os dias seguintes são corrigidos pelo realizado das últimas 8 semanas{ajuste !== 1 ? ` (correção atual: ${ajuste > 1 ? "+" : ""}${Math.round((ajuste - 1) * 100)}%)` : ""}.</p>
        </InfoTip>}
        extra={<Segmentado rotulo="O que mostrar" valor={vista} aoMudar={setVista}
          opcoes={[{ valor: "pessoas", rotulo: "Pessoas" }, { valor: "pedidos", rotulo: movimento[0].toUpperCase() + movimento.slice(1) }]} />} />
      {p.aviso && <Aviso>{p.aviso}</Aviso>}

      <div className="grid grid-cols-2 gap-3">
        <Kpi rotulo={`Previsão de ${movimento} no mês`} valor={num(total)} sub={reais.length ? `${reais.length} dias já com movimento real` : "nenhum dia realizado ainda"} />
        <Kpi rotulo="Dias de pico" valor={picos.length} sub={picos.slice(0, 4).map((d) => d.data.slice(8)).join(", ")} />
      </div>

      {vista === "pessoas" && <ResumoPessoas p={p} />}

      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-1 text-sm">{vista === "pessoas" ? "Pessoas por setor em cada dia" : `Previsão de ${movimento} em cada dia`}{vista === "pessoas" && <ExplicaPessoas p={p} />}</CardTitle>
        </CardHeader>
        <CardContent><Calendario dias={p.dias} p={p} vista={vista} /></CardContent>
      </Card>

    </div>
  );
}

/** Explica os números da visão Pessoas; sem escala base, leva para a Escala. */
function ExplicaPessoas({ p }: { p: Previsao }) {
  return (
    <InfoTip popover rotulo="Como ler">
      <p><b>Número do setor</b> = quantas pessoas o dia precisa: o maior entre o que o movimento pede e o mínimo do setor.</p>
      {p.escala_base ? (
        <p>A cor compara com a escala aprovada “{p.escala_base}”: <b className="text-emerald-700">verde</b> coberto, <b className="text-amber-700">âmbar</b> abaixo do que precisa, <b className="text-red-700">vermelho</b> abaixo do mínimo.</p>
      ) : (
        <p>Sem escala aprovada no mês, não há cor. <Link href="/escala" className="text-primary underline">Gere e aprove a escala</Link> para ver os buracos.</p>
      )}
      <p className="text-muted-foreground">Clique num dia para ver o detalhe.</p>
    </InfoTip>
  );
}

const corSetor = (c: Cel) => c.escaladas == null ? "text-foreground"
  : c.escaladas < c.minimo ? "bg-red-100 text-red-800" : c.escaladas < c.precisa ? "bg-amber-100 text-amber-900" : "bg-emerald-50 text-emerald-800";

function Calendario({ dias, p, vista }: { dias: Dia[]; p: Previsao; vista: "pessoas" | "pedidos" }) {
  const branco = dias[0]?.dsem ?? 0;
  return (
    <div className="grid grid-cols-7 gap-1.5 text-xs">
      {DIAS.map((d) => <div key={d} className="pb-1 text-center font-medium text-muted-foreground">{d}</div>)}
      {Array.from({ length: branco }, (_, i) => <div key={`b${i}`} />)}
      {dias.map((d) => {
        const pes = p.pessoas.dias[d.data] ?? {};
        const fechado = d.nivel === "Fechado";
        const caixa = (
          <div className={cn("flex min-h-20 w-full flex-col rounded-md border p-1.5 text-left",
            d.nivel === "Pico" && "border-orange-200 bg-orange-50", d.nivel === "Fraco" && "bg-slate-50", fechado && "bg-zinc-100 text-zinc-400",
            vista === "pessoas" && !fechado && "cursor-pointer transition-colors hover:border-foreground/30")}>
            <div className="flex items-center justify-between gap-1">
              <span className="font-semibold">{Number(d.data.slice(8))}</span>
              {vista === "pessoas" && d.pedidos != null && !fechado && <span className="tabular-nums text-muted-foreground">{num(d.pedidos)}</span>}
              {vista === "pedidos" && d.nivel === "Pico" && <span className="rounded bg-marca-escura px-1 text-[9px] font-semibold text-white">PICO</span>}
              {vista === "pedidos" && d.nivel === "Fraco" && <span className="text-[9px] text-slate-500">fraco</span>}
            </div>
            {vista === "pedidos" ? <>
              <div className="mt-1 text-base font-semibold tabular-nums">{fechado ? "fechado" : num(d.pedidos)}</div>
              {d.real != null && <div className="text-[10px] text-emerald-700">real {num(d.real)}</div>}
              {!d.data_especial && d.obs && <div className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-muted-foreground">{d.obs}</div>}
            </> : fechado ? <div className="mt-1">fechado</div> : (
              <div className="mt-1 grid gap-0.5">
                {p.pessoas.setores.filter((s) => pes[s]).map((s) => (
                  <span key={s} title={s} className={cn("flex justify-between gap-1 rounded px-1 text-[10.5px] tabular-nums leading-4", corSetor(pes[s]))}>
                    <span className="truncate opacity-70">{s}</span><b>{pes[s].precisa}</b>
                  </span>
                ))}
              </div>
            )}
            {d.data_especial && <div className="mt-auto line-clamp-2 pt-0.5 text-[10px] leading-tight text-marca-escura">{d.data_especial}</div>}
          </div>
        );
        if (vista !== "pessoas" || fechado) return <div key={d.data} title={d.obs || undefined}>{caixa}</div>;
        return (
          <Popover key={d.data}>
            <PopoverTrigger render={<button type="button" className="block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">{caixa}</button>} />
            <PopoverContent className="w-80 text-xs">
              <div className="font-medium">{dataBR(d.data)} ({DIAS[d.dsem]}){d.pedidos != null && <span className="font-normal text-muted-foreground"> · previsão {num(d.pedidos)}</span>}</div>
              {(d.data_especial || d.obs) && <div className="text-marca-escura">{d.data_especial ?? d.obs}</div>}
              <table className="mt-1 w-full tabular-nums">
                <thead className="text-muted-foreground"><tr className="text-right"><th className="text-left font-normal">Setor</th><th className="font-normal">Precisa</th><th className="font-normal">Mínimo</th>
                  <th className="font-normal">Movimento</th>{p.escala_base && <th className="font-normal">Escala</th>}</tr></thead>
                <tbody>
                  {p.pessoas.setores.filter((s) => pes[s]).map((s) => {
                    const c = pes[s];
                    return (
                      <tr key={s} className="text-right">
                        <td className="py-0.5 text-left">{s}</td><td className="font-semibold">{c.precisa}</td><td>{c.minimo}</td>
                        <td>{c.demanda ?? "—"}</td>
                        {p.escala_base && <td><span className={cn("rounded px-1", corSetor(c))}>{c.escaladas ?? "—"}</span></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </PopoverContent>
          </Popover>
        );
      })}
    </div>
  );
}

/** Por setor no mês: quadro, quanto precisa em média, o pior dia e se a escala base cobre. */
function ResumoPessoas({ p }: { p: Previsao }) {
  const dias = Object.entries(p.pessoas.dias);
  const temEscala = !!p.escala_base;
  const linhas = p.pessoas.setores.map((s) => {
    const cs = dias.map(([data, v]) => ({ data, ...v[s] })).filter((c) => c.precisa != null);
    const abertos = cs.filter((c) => c.precisa > 0);
    const maior = abertos.reduce((a, c) => (c.precisa > (a?.precisa ?? -1) ? c : a), abertos[0]);
    const abaixo = temEscala ? cs.filter((c) => (c.escaladas ?? 0) < c.precisa) : [];
    const pior = abaixo.reduce((a, c) => (c.precisa - (c.escaladas ?? 0) > (a ? a.precisa - (a.escaladas ?? 0) : -1) ? c : a), abaixo[0]);
    const quadro = p.pessoas.quadro[s] ?? 0;
    return { s, quadro, rende: (quadro * 5) / 7, media: abertos.length ? abertos.reduce((x, c) => x + c.precisa, 0) / abertos.length : 0,
      maior, abaixo, pior };
  });
  const dataCurta = (d: string) => `${d.slice(8)}/${d.slice(5, 7)} (${DIAS[(new Date(d + "T12:00").getDay() + 6) % 7]})`;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-1 text-sm">Pessoas por setor no mês
          <InfoTip>No 5x2 cada pessoa trabalha cerca de 5 de 7 dias, então o quadro rende uns 5/7 dele por dia. Passe o mouse no setor para ver quanto rende.</InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="py-1 font-medium">Setor</th><th className="font-medium">Quadro</th><th className="font-medium">Precisa (média)</th>
              <th className="font-medium">Pior dia</th><th className="font-medium">Status</th></tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {linhas.map((l) => {
              const curto = l.rende + 0.01 < l.media;
              return (
                <tr key={l.s}>
                  <td className="py-1.5 font-medium">
                    <Dica>
                      <TooltipTrigger render={<span className="cursor-help underline decoration-dotted decoration-muted-foreground/50 underline-offset-4">{l.s}</span>} />
                      <TooltipContent>Rende {l.rende.toFixed(1)} por dia</TooltipContent>
                    </Dica>
                  </td>
                  <td>{l.quadro}</td>
                  <td>{l.media.toFixed(1)}</td>
                  <td>{l.maior ? <>{l.maior.precisa} <span className="text-xs text-muted-foreground">em {dataCurta(l.maior.data)}</span></> : "—"}</td>
                  <td>
                    {temEscala ? (
                      l.abaixo.length
                        ? <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800" title={`${plural(l.abaixo.length, "dia", "dias")} abaixo · pior ${dataCurta(l.pior.data)}`}>faltam {l.pior.precisa - (l.pior.escaladas ?? 0)}</Badge>
                        : <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800">coberto</Badge>
                    ) : curto
                      ? <Badge variant="outline" className="border-red-300 bg-red-50 text-red-800" title="O quadro rende menos por dia do que o setor precisa em média">quadro curto</Badge>
                      : <Badge variant="outline" className="text-muted-foreground" title="Sem escala aprovada no mês para comparar">sem escala</Badge>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
