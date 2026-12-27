"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Aviso } from "@/components/aviso";
import { Grupo } from "@/components/escala-12x36";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api, dataBR, DIAS, plural, type Unidade } from "@/lib/api";

type Data = { data: string; nome: string | null; feriado: boolean; unidades: string[] };
/** Mudanças ainda não salvas: {data: unidades sem expediente}; null apaga a marcação. */
export type Expediente = Record<string, string[] | null>;

const diaSemana = (iso: string) => DIAS[(new Date(`${iso}T12:00`).getDay() + 6) % 7];

/** Datas do mês em que uma, várias ou todas as unidades não têm expediente. Os feriados já vêm listados. */
export function SeletorExpediente({ ini, fim, unidades, valor, aoMudar }: {
  ini: string; fim: string; unidades: Unidade[]; valor: Expediente; aoMudar: (v: Expediente) => void;
}) {
  const [datas, setDatas] = useState<Data[] | null>(null);
  const [erro, setErro] = useState("");
  const [nova, setNova] = useState("");
  useEffect(() => {
    api<Data[]>(`/expediente?ano=${Number(ini.slice(0, 4))}&mes=${Number(ini.slice(5, 7))}`).then(setDatas).catch((e) => setErro((e as Error).message));
  }, [ini]);
  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!datas) return <p className="text-sm text-muted-foreground">Carregando datas…</p>;

  const ativas = unidades.filter((u) => u.ativa !== 0).map((u) => u.nome);
  const linhas = [...datas, ...Object.keys(valor).filter((d) => !datas.some((x) => x.data === d)).map((data) => ({ data, nome: null, feriado: false, unidades: [] }))]
    .sort((a, b) => a.data.localeCompare(b.data));
  const invalida = !nova || nova < ini || nova > fim || linhas.some((l) => l.data === nova);
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1 text-xs text-muted-foreground">Marque as unidades que não vão abrir em cada data
        <InfoTip popover rotulo="Como funciona">
          <p>Na data marcada ninguém é escalado na unidade e o movimento previsto fica zerado. Fica salvo e vale para todas as escalas das unidades marcadas, não só para esta simulação.</p>
          <p>Em feriado, o fechamento não conta como folga da semana. Em dia comum, conta.</p>
        </InfoTip>
      </p>
      {linhas.map((l) => {
        const fechadas = valor[l.data] ?? (l.data in valor ? [] : l.unidades);
        const n = ativas.filter((u) => fechadas.includes(u)).length;
        const gravar = (us: string[]) => aoMudar({ ...valor, [l.data]: us.length || l.nome ? us : null });
        // "Todas" inclui as unidades inativas, para valer também quando forem ativadas.
        const todas = (on: boolean) => gravar(on ? unidades.map((u) => u.nome) : []);
        return (
          <Grupo key={l.data} nome={`${dataBR(l.data)} ${diaSemana(l.data)} · ${l.nome ?? "Data adicionada"}`} ids={ativas} marcados={new Set(fechadas)}
            aberto={!l.nome} resumo={!n ? "Todas abrem" : n === ativas.length ? "Nenhuma abre" : plural(n, "não abre", "não abrem")}
            trocar={(_, on) => todas(on)}>
            <label className="flex cursor-pointer items-center gap-2 rounded border-b px-2 py-1 text-sm font-medium hover:bg-muted/50">
              <Checkbox checked={n === ativas.length} indeterminate={n > 0 && n < ativas.length} onCheckedChange={() => todas(n < ativas.length)} />
              Todas as unidades
            </label>
            {ativas.map((u) => (
              <label key={u} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                <Checkbox checked={fechadas.includes(u)} onCheckedChange={(on) => gravar(on ? [...fechadas, u] : fechadas.filter((x) => x !== u))} />
                {u}
              </label>
            ))}
          </Grupo>
        );
      })}
      {!linhas.length && <p className="text-sm text-muted-foreground">Nenhum feriado neste mês.</p>}
      <div className="flex gap-2">
        <Input type="date" aria-label="Outra data sem expediente" min={ini} max={fim} value={nova} onChange={(e) => setNova(e.target.value)} />
        <Button variant="outline" disabled={invalida} onClick={() => { aoMudar({ ...valor, [nova]: [] }); setNova(""); }}><Plus /> Adicionar data</Button>
      </div>
    </div>
  );
}
