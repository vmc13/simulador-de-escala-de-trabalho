"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Copy, Folder, FolderOpen, History, Star, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Aviso } from "@/components/aviso";
import { Carregando, Vazio } from "@/components/blocos";
import { Cabecalho } from "@/components/cabecalho";
import { InfoTip } from "@/components/info-tip";
import { HistoricoEscala } from "@/components/historico-escala";
import { ReplicarDialog } from "@/components/replicar-cenario";
import { abreNaEscala, useSelecao } from "@/components/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, CENARIO_VAZIO, MESES, plural, type Cenario, type Escala } from "@/lib/api";
import { descreverCenario, salvoEm, type CenarioSalvo, type ResumoSalvo } from "@/lib/cenarios";
import { guardarRascunho, temAlteracoes } from "@/lib/rascunho";

type Salvo = { nome: string; dados: { cenario?: Cenario; celulas: Escala["celulas"]; resumo?: Partial<ResumoSalvo> } };

/** Cenários salvos em pastas: unidade → mês. Dali se abre na escala, replica para outras unidades, aprova, compara ou exclui. */
export default function PaginaCenarios() {
  const { unidade, unidades, usuario, definir } = useSelecao();
  const router = useRouter();
  const [lista, setLista] = useState<CenarioSalvo[] | null>(null);
  const [erro, setErro] = useState("");
  const [abertas, setAbertas] = useState(() => new Set([unidade]));
  const [marcados, setMarcados] = useState<number[]>([]);
  const [comparar, setComparar] = useState<Salvo[]>([]);
  const [excluir, setExcluir] = useState<CenarioSalvo | null>(null);
  const [replicar, setReplicar] = useState<CenarioSalvo | null>(null);
  const [historico, setHistorico] = useState<{ unidade: string; ano: number; mes: number } | null>(null);
  const [trocar, setTrocar] = useState<CenarioSalvo | null>(null);
  const atualizar = useCallback(() => api<CenarioSalvo[]>("/simulacoes").then(setLista).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { atualizar(); }, [atualizar]);
  const edita = !!usuario && usuario.papel !== "gestora";
  const tentar = (f: () => Promise<void>) => f().catch((e) => { toast.error((e as Error).message); });

  // Abrir = virar o que está na tela da Escala do mês, do jeito que foi salvo.
  const abrir = (s: CenarioSalvo) => tentar(async () => {
    const { dados } = await api<Salvo>(`/simulacoes/${s.id}`);
    if (!guardarRascunho(s.unidade, s.ano, s.mes, { cenario: { ...CENARIO_VAZIO, ...dados.cenario }, celulas: dados.celulas, aberta: true, intacta: true })) throw new Error("O navegador não conseguiu abrir o cenário.");
    definir({ unidade: s.unidade, ano: s.ano, mes: s.mes });
    router.push("/escala");
  });
  const aprovar = (s: CenarioSalvo) => tentar(async () => {
    await api(`/simulacoes/${s.id}/base`, { metodo: "POST" });
    await atualizar();
    toast.success("Escala aprovada para o mês");
  });
  const confirmarExclusao = () => tentar(async () => {
    if (!excluir) return;
    await api(`/simulacoes/${excluir.id}`, { metodo: "DELETE" });
    setMarcados(marcados.filter((x) => x !== excluir.id));
    setExcluir(null);
    await atualizar();
    toast.success("Cenário excluído");
  });

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!lista) return <Carregando texto="Carregando cenários…" />;
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Cabecalho titulo="Cenários salvos" sub="Cada unidade tem a sua pasta, separada por mês."
        info={<InfoTip>Um cenário salvo guarda a configuração e a grade daquele mês. Para criar um, monte em Escala do mês e use Salvar em Cenários.</InfoTip>}
        extra={<Button variant="outline" disabled={marcados.length < 2} title="Marque 2 ou 3 cenários para comparar"
          onClick={() => tentar(async () => setComparar(await Promise.all(marcados.map((id) => api<Salvo>(`/simulacoes/${id}`)))))}>Comparar{marcados.length > 0 && ` (${marcados.length})`}</Button>} />
      {!lista.length && <Vazio icone={FolderOpen} texto="Nenhum cenário salvo ainda. Monte a escala de uma unidade e clique em Salvar em Cenários: ela aparece aqui." />}
      <div className="space-y-3">
        {unidades.map((u) => {
          const daqui = lista.filter((s) => s.unidade === u.nome);
          const aberta = abertas.has(u.nome);
          const meses = [...new Set(daqui.map((s) => s.ano * 12 + s.mes - 1))].sort((a, b) => b - a);
          return (
            <Card key={u.nome} className="gap-0 overflow-hidden py-0">
              <button type="button" aria-expanded={aberta} className="flex w-full items-center gap-2.5 px-4 py-3 text-left hover:bg-muted/50"
                onClick={() => setAbertas((a) => { const n = new Set(a); if (!n.delete(u.nome)) n.add(u.nome); return n; })}>
                <ChevronRight className={cn("size-4 text-muted-foreground transition-transform", aberta && "rotate-90")} />
                {aberta ? <FolderOpen className="size-5 text-marca" /> : <Folder className="size-5 text-marca" />}
                <span className="flex-1 font-medium">{u.nome}</span>
                <span className="text-sm text-muted-foreground">{daqui.length ? plural(daqui.length, "cenário", "cenários") : "vazia"}</span>
              </button>
              {aberta && (
                <div className="space-y-4 border-t px-4 py-3">
                  {!meses.length && <p className="text-sm text-muted-foreground">Nenhum cenário salvo para {u.nome}.</p>}
                  {meses.map((m) => (
                    <section key={m}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <h2 className="text-sm font-medium text-muted-foreground">{MESES[m % 12]} de {Math.floor(m / 12)}</h2>
                        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setHistorico({ unidade: u.nome, ano: Math.floor(m / 12), mes: (m % 12) + 1 })}><History /> Quem fez o quê</Button>
                      </div>
                      <ul className="divide-y">
                        {daqui.filter((s) => s.ano * 12 + s.mes - 1 === m).map((s) => {
                          const passado = !abreNaEscala(s.ano, s.mes);
                          return (
                            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2.5">
                              <Checkbox aria-label={`Comparar ${s.nome}`} checked={marcados.includes(s.id)}
                                onCheckedChange={(v) => setMarcados(v ? [...marcados, s.id].slice(-3) : marcados.filter((x) => x !== s.id))} />
                              <div className="min-w-52 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">{s.nome}
                                  {s.base === 1 && <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800"><Star /> Aprovada</Badge>}
                                  {s.cenario?.origem && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-900" title={`Original: “${s.cenario.origem.nome}”`}><Copy /> Réplica de {s.cenario.origem.unidade}</Badge>}
                                </div>
                                <div className="text-xs text-muted-foreground">{descreverCenario(s.cenario) || "Sem alterações no cenário"}</div>
                                <div className="text-xs text-muted-foreground">Salvo por <b className="font-medium text-foreground">{s.criada_por ?? "autor não registrado"}</b> em {salvoEm(s.criada_em)}
                                  {s.base === 1 && s.aprovada_em && <> · aprovado por <b className="font-medium text-foreground">{s.aprovada_por ?? "autor não registrado"}</b> em {salvoEm(s.aprovada_em)}</>}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {edita && s.base !== 1 && <Button size="sm" variant="ghost" onClick={() => aprovar(s)}>Aprovar</Button>}
                                {edita && <Button size="sm" variant="outline" onClick={() => setReplicar(s)}><Copy /> Replicar</Button>}
                                <Button size="sm" variant="outline" disabled={passado} title={passado ? "A Escala do mês só abre do mês que vem em diante" : undefined}
                                  onClick={() => (temAlteracoes(s.unidade, s.ano, s.mes) ? setTrocar(s) : abrir(s))}>Abrir</Button>
                                {edita && <Button size="icon-sm" variant="ghost" aria-label={`Excluir ${s.nome}`} className="text-muted-foreground hover:text-destructive" onClick={() => setExcluir(s)}><Trash2 /></Button>}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {replicar && <ReplicarDialog key={replicar.id} salvo={replicar} fechar={() => setReplicar(null)}
        pronto={(us) => { setReplicar(null); setAbertas((a) => new Set([...a, ...us])); atualizar(); }} />}
      {historico && <HistoricoEscala {...historico} fechar={() => setHistorico(null)} />}
      <Comparacao itens={comparar} fechar={() => setComparar([])} />
      <Dialog open={!!trocar} onOpenChange={(o) => !o && setTrocar(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Abrir “{trocar?.nome}”?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">{trocar?.unidade} já tem um rascunho em {trocar && MESES[trocar.mes - 1].toLowerCase()} de {trocar?.ano} neste navegador. Abrir este cenário troca o que está lá. Se quiser guardar, abra a escala e use Salvar em Cenários antes.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTrocar(null)}>Cancelar</Button>
            <Button onClick={() => trocar && abrir(trocar)}>Abrir e trocar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!excluir} onOpenChange={(o) => !o && setExcluir(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Excluir “{excluir?.nome}”?</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">O cenário some do sistema e não dá para desfazer. Réplicas dele em outras unidades continuam.{excluir?.base === 1 && " Ele é a escala aprovada do mês: o mês seguinte deixa de emendar nela."}</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setExcluir(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={confirmarExclusao}>Excluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const falta = (r: Partial<ResumoSalvo>, k: "abaixo_do_minimo" | "abaixo_da_demanda") => (r.deficit ? Object.values(r.deficit).reduce((s, d) => s + d[k], 0) : "—");
const LINHAS: [string, (r: Partial<ResumoSalvo>) => number | string | undefined][] = [
  ["Pessoas", (r) => r.pessoas], ["Irregularidades", (r) => r.erros], ["Avisos", (r) => r.avisos],
  ["Faltam no pior dia (mínimo)", (r) => falta(r, "abaixo_do_minimo")], ["Faltam no pior dia (demanda)", (r) => falta(r, "abaixo_da_demanda")],
  ["Pagas em dobro", (r) => r.pagas_em_dobro], ["Horas noturnas", (r) => r.horas_noturnas], ["Folgas em fim de semana", (r) => r.folgas_fim_de_semana],
];

function Comparacao({ itens, fechar }: { itens: Salvo[]; fechar: () => void }) {
  return (
    <Dialog open={itens.length > 0} onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader><DialogTitle>Comparar cenários</DialogTitle></DialogHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th />{itens.map((c, i) => <th key={i} className="px-2 py-1 font-medium">{c.nome}</th>)}</tr></thead>
            <tbody className="divide-y">
              {LINHAS.map(([rot, f]) => (
                <tr key={rot}><td className="py-1.5 text-muted-foreground">{rot}</td>{itens.map((c, i) => <td key={i} className="px-2 tabular-nums">{f(c.dados.resumo ?? {}) ?? "—"}</td>)}</tr>
              ))}
              <tr><td className="py-1.5 text-muted-foreground">Cenário</td>{itens.map((c, i) => <td key={i} className="px-2 text-xs">{descreverCenario(c.dados.cenario ?? null) || "—"}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
