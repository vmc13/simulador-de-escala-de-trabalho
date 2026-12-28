"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarHeart, Plus, Trash2, TreePalm } from "lucide-react";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade, SeletorUnidade } from "@/components/seletor-unidade";
import { Carregando, Falha, Vazio } from "@/components/blocos";
import { Escolha } from "@/components/escolha";
import { SeletorColaborador, type Colab } from "@/components/seletor-colaborador";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, dataBR } from "@/lib/api";
import { useAcao } from "@/lib/config";
import { achaPessoa, distintivo, repetidos } from "@/lib/pessoas";
import { MUITAS } from "@/lib/unidades";

const PEDIDO = "Pedido de folga";
type Ausencia = { id: number; colaborador: string; nome: string; unidade: string; setor: string; inicio: string; fim: string; tipo: string; fonte: string };

/** Férias e afastamentos ou, com `pedidos`, os pedidos de folga. O formulário fica em cima e a lista embaixo. */
export function PaginaAusencias({ pedidos }: { pedidos?: boolean }) {
  const { usuario, todasUnidades } = useSelecao();
  const [busca, setBusca] = useState("");
  const [unidade, setUnidade] = useState("");
  const { ocupado, rodar } = useAcao();
  const [dados, setDados] = useState<{ itens: Ausencia[]; tipos: string[]; colabs: Colab[] } | null>(null);
  const [nova, setNova] = useState({ colaborador: "", tipo: pedidos ? PEDIDO : "Férias", inicio: "", fim: "" });
  const [confirmar, setConfirmar] = useState<number | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => Promise.all([api<{ itens: Ausencia[]; tipos: string[] }>("/indisponibilidades"), api<Colab[]>("/colaboradores")])
    .then(([r, colabs]) => { setDados({ ...r, colabs }); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!dados) return <Carregando />;
  const lista = dados.itens.filter((a) => (a.fonte === "pedido") === !!pedidos);
  const visiveis = lista.filter((a) => (!unidade || a.unidade === unidade) && achaPessoa({ ...a, id: a.colaborador }, busca));
  const rep = repetidos(dados.colabs);
  const lanca = pedidos || usuario?.papel !== "gestora";
  const Icone = pedidos ? CalendarHeart : TreePalm;
  const periodo = (a: Ausencia) => (a.inicio === a.fim ? dataBR(a.inicio) : `${dataBR(a.inicio)} a ${dataBR(a.fim)}`);

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo />
      {!dados.colabs.length ? <SemEquipe /> : <>
        {lanca && (
          <Card size="sm">
            <CardContent>
              <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
                e.preventDefault();
                if (await rodar(() => api("/indisponibilidades", { corpo: { ...nova, fim: nova.fim || nova.inicio } }), "Lançamento salvo")) { setNova({ ...nova, colaborador: "" }); ler(); }
              }}>
                <div className="grid min-w-52 flex-1 gap-1"><span className="text-sm font-medium">Quem</span><SeletorColaborador colabs={dados.colabs} valor={nova.colaborador} aoMudar={(v) => setNova({ ...nova, colaborador: v })} /></div>
                {!pedidos && <div className="grid w-40 gap-1"><span className="text-sm font-medium">Motivo</span><Escolha rotulo="Motivo" valor={nova.tipo} aoMudar={(v) => setNova({ ...nova, tipo: v })} opcoes={dados.tipos.filter((t) => t !== PEDIDO).map((x) => ({ valor: x, rotulo: x }))} /></div>}
                <label className="grid gap-1 text-sm font-medium">De<Input type="date" required className="h-8 w-38" value={nova.inicio} onChange={(e) => setNova({ ...nova, inicio: e.target.value, fim: nova.fim && nova.fim < e.target.value ? e.target.value : nova.fim })} /></label>
                <label className="grid gap-1 text-sm font-medium">Até<Input type="date" className="h-8 w-38" min={nova.inicio} value={nova.fim || nova.inicio} onChange={(e) => setNova({ ...nova, fim: e.target.value })} /></label>
                <Button type="submit" className="h-8" disabled={ocupado || !nova.colaborador || !nova.inicio}><Plus /> Lançar</Button>
              </form>
              {pedidos && <p className="mt-3 text-xs text-muted-foreground">O sistema tenta atender. Se o setor for ficar descoberto, a pessoa trabalha e a escala avisa.</p>}
            </CardContent>
          </Card>
        )}
        {!lista.length ? <Vazio icone={Icone} texto={pedidos ? "Nenhum pedido de folga." : "Ninguém de férias ou afastado."} /> : <>
          {lista.length > MUITAS && <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-48 flex-1"><BuscaUnidade aria-label="Buscar pessoa" placeholder="Nome, matrícula ou setor" valor={busca} aoMudar={setBusca} /></div>
            {todasUnidades.length > 1 && <SeletorUnidade className="w-52" unidades={todasUnidades} valor={unidade} aoMudar={setUnidade} todas="Todas as unidades" />}
          </div>}
          {!visiveis.length && <p className="text-sm text-muted-foreground">Ninguém com esse filtro.</p>}
          <AosPoucos itens={visiveis} chave={`${busca}|${unidade}`}>{(parte) => parte.length > 0 && <Card className="py-0">
            <ul className="divide-y">
              {parte.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <Icone className="size-4 shrink-0 text-marca-escura" />
                  <div className="min-w-0 flex-1"><div className="font-medium">{a.nome}</div><div className="text-xs text-muted-foreground">{[rep.has(a.nome) && distintivo(a.colaborador), a.unidade, a.setor].filter(Boolean).join(" · ")}</div></div>
                  <div className="text-right"><div className="tabular-nums">{periodo(a)}</div>{!pedidos && <div className="text-xs text-muted-foreground">{a.tipo}</div>}</div>
                  {lanca && <Button size="sm" variant="ghost" aria-label={`Remover lançamento de ${a.nome}`} className={confirmar === a.id ? "text-destructive" : "text-muted-foreground"} disabled={ocupado} onBlur={() => setConfirmar(null)}
                    onClick={async () => { if (confirmar !== a.id) return setConfirmar(a.id); if (await rodar(() => api(`/indisponibilidades/${a.id}`, { metodo: "DELETE" }), "Lançamento removido")) ler(); }}>
                    <Trash2 />{confirmar === a.id && "Confirmar"}</Button>}
                </li>
              ))}
            </ul>
          </Card>}</AosPoucos>
        </>}
      </>}
    </div>
  );
}
