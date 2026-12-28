"use client";

import { useState } from "react";
import Link from "next/link";
import { Pencil, Upload } from "lucide-react";
import { AosPoucos } from "@/components/aos-poucos";
import { Escolha } from "@/components/escolha";
import { InfoTip } from "@/components/info-tip";
import { DiasSemana } from "@/components/segmentado";
import { BuscaUnidade, SeletorUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, plural, type Unidade } from "@/lib/api";
import { useAcao } from "@/lib/config";
import { achaUnidade, MUITAS } from "@/lib/unidades";

const CAMPOS = [["codigo", "Código", 20, "014"], ["razao_social", "Razão social", 120, "Empresa Comércio Ltda"], ["cnpj", "CNPJ", 18, "00.000.000/0000-00"], ["cidade", "Cidade", 80, "Campinas/SP"]] as const;
const Linha = ({ rotulo, dica, children }: { rotulo: string; dica: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2 text-sm"><span className="flex items-center gap-1">{rotulo}<InfoTip>{dica}</InfoTip></span>{children}</div>
);

export default function PaginaUnidades() {
  const { todasUnidades: unidades, aparencia } = useSelecao();
  const { ocupado, rodar } = useAcao();
  const [busca, setBusca] = useState("");
  const visiveis = unidades.filter((u) => achaUnidade(u, busca));
  const [editando, setEditando] = useState<Unidade | null>(null);
  const editar = (u: Unidade, campos: object) => rodar(() => api(`/unidades/${encodeURIComponent(u.nome)}`, { metodo: "PUT", corpo: campos }), `${u.nome} atualizada`);
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo acao={unidades.length > 0 && <Button variant="outline" nativeButton={false} render={<Link href="/importar?o=unidades" />}><Upload /> Importar dados das unidades</Button>} />
      {unidades.length > MUITAS && <BuscaUnidade valor={busca} aoMudar={setBusca} />}
      {!unidades.length ? <SemEquipe /> : !visiveis.length ? <p className="text-sm text-muted-foreground">Nenhuma unidade com essa busca.</p> : <AosPoucos itens={visiveis} chave={busca} por={50}>{(parte) => (
        <div className="grid gap-3 md:grid-cols-2">
          {parte.map((u) => (
            <Card key={u.nome} size="sm">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base">{u.nome} <span className="text-sm font-normal text-muted-foreground">{plural(u.colaboradores, "pessoa", "pessoas")}</span></CardTitle>
                <label className="flex items-center gap-2 text-sm">{u.ativa !== 0 ? "Ativa" : "Desligada"}
                  <Switch aria-label={`${u.nome} ativa`} checked={u.ativa !== 0} disabled={ocupado} onCheckedChange={(ativa) => editar(u, { ativa })} /></label>
              </CardHeader>
              <CardContent className="divide-y">
                <div className="flex items-start justify-between gap-3 pb-2 text-sm">
                  <dl className="min-w-0 space-y-0.5 text-muted-foreground">
                    {CAMPOS.filter(([c]) => u[c]).map(([c, rot]) => <div key={c}><dt className="inline">{rot}: </dt><dd className="inline text-foreground tabular-nums">{u[c]}</dd></div>)}
                    {!CAMPOS.some(([c]) => u[c]) && <div>Sem código, razão social ou CNPJ.</div>}
                  </dl>
                  <Button size="sm" variant="outline" aria-label={`Editar dados de ${u.nome}`} onClick={() => setEditando(u)}><Pencil /> Dados</Button>
                </div>
                <Linha rotulo="Dias fechados" dica="Dias da semana em que ninguém trabalha nesta unidade. Exemplo: escritório fecha sábado e domingo.">
                  <DiasSemana grande rotulo={`Dias fechados de ${u.nome}`} valor={u.folga_fixa ?? []} aoMudar={(v) => editar(u, { folga_fixa: v })} />
                </Linha>
                {aparencia.usa_movimento && <Linha rotulo="Planejar por" dica={`“${aparencia.movimento}”: a quantidade de gente acompanha a previsão. “Só o mínimo”: para depósito, escritório e áreas que não dependem disso.`}>
                  <Escolha rotulo="Planejar por" className="w-44" valor={u.tipo} aoMudar={(v) => editar(u, { tipo: v })} opcoes={[{ valor: "loja", rotulo: `Previsão e mínimo` }, { valor: "outro", rotulo: "Só o mínimo" }]} />
                </Linha>}
                {aparencia.usa_movimento && u.tipo === "loja" && !u.tem_movimento && unidades.some((x) => x.tem_movimento) && (
                  <Linha rotulo="Copiar a previsão de" dica="Unidade nova, ainda sem histórico, pode usar a previsão de outra parecida. O fator ajusta o tamanho: 0,5 é metade do movimento.">
                    <span className="flex items-center gap-1.5">
                      <SeletorUnidade rotulo="Copiar a previsão de" className="w-40" unidades={unidades.filter((x) => x.tem_movimento)} valor={u.referencia ?? ""} aoMudar={(v) => editar(u, { referencia: v || null })} todas="Nenhuma" />
                      ×<Input type="number" step="0.05" min={0.05} aria-label="Fator" className="h-8 w-18" defaultValue={u.fator_referencia}
                        onBlur={(e) => +e.target.value > 0 && +e.target.value !== u.fator_referencia && editar(u, { fator_referencia: +e.target.value })} />
                    </span>
                  </Linha>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}</AosPoucos>}
      <p className="text-xs text-muted-foreground">Para criar uma unidade, escreva o nome dela em uma pessoa. Desligada, ela some das escalas, mas os dados ficam guardados.</p>
      {editando && (
        <Dialog open onOpenChange={(o) => !o && setEditando(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader><DialogTitle>Dados de {editando.nome}</DialogTitle></DialogHeader>
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault();
              if (await editar(editando, Object.fromEntries(new FormData(e.currentTarget)))) setEditando(null);
            }}>
              {CAMPOS.map(([c, rot, max, ex]) => (
                <label key={c} className="grid gap-1 text-sm font-medium">{rot}<Input name={c} maxLength={max} placeholder={ex} defaultValue={editando[c] ?? ""} /></label>
              ))}
              <p className="text-xs text-muted-foreground">Tudo opcional. Serve para achar a unidade certa quando há muitas.</p>
              <DialogFooter><Button type="button" variant="outline" onClick={() => setEditando(null)}>Cancelar</Button><Button type="submit" disabled={ocupado}>Salvar</Button></DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
