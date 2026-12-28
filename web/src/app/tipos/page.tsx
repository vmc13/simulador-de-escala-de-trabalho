"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { Carregando, Falha } from "@/components/blocos";
import { EditorTurno, Turmas } from "@/components/editor-turno";
import { Grupo } from "@/components/escala-12x36";
import { Ritmo } from "@/components/ritmo";
import { SemEquipe, Topo } from "@/components/topo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, plural, type Colaborador } from "@/lib/api";
import { useAcao } from "@/lib/config";
import { achaUnidade, MUITAS, semAcento } from "@/lib/unidades";
import { avisoDomingo, comTipo, DIAS_FIXOS, nomeDoTipo, SEM_TURNO, turnoDe, TURNO_NOVO, turnoEmTexto, type Turno } from "@/lib/turno";

const FIXO: Turno = { ...TURNO_NOVO, variavel: false, dias: Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, ["08:00", "17:00"]])) };
/** Os tipos prontos. Qualquer outro "AxB" também vale: o botão Outro abre o editor. */
const TIPOS: { nome: string; turno: Turno; sub: string; atencao?: string }[] = [
  { nome: "5x2", turno: TURNO_NOVO, sub: "2 folgas por semana, em dias que mudam. Loja, restaurante, hotel." },
  { nome: DIAS_FIXOS, turno: FIXO, sub: "Sempre os mesmos dias. Escritório, clínica." },
  { nome: "4x3", turno: comTipo(TURNO_NOVO, "4x3"), sub: "3 folgas por semana, em dias que mudam." },
  { nome: "12x36", turno: comTipo(TURNO_NOVO, "12x36", "07:00"), sub: "Dia sim, dia não. Portaria, saúde, segurança.", atencao: "Precisa de acordo escrito ou convenção." },
  { nome: "24x72", turno: comTipo(TURNO_NOVO, "24x72", "08:00"), sub: "Um plantão de 24h a cada 4 dias.", atencao: "Precisa de convenção. A partir de 16/12/2027 passa das 40h." },
  { nome: "24x48", turno: comTipo(TURNO_NOVO, "24x48", "08:00"), sub: "Um plantão de 24h a cada 3 dias.", atencao: "Dá 56h por semana: acima do limite legal." },
  { nome: "4x2", turno: comTipo(TURNO_NOVO, "4x2"), sub: "4 dias de trabalho, 2 de folga, sem olhar a semana. Indústria." },
];
const tipoDe = (c: Colaborador) => (c.dias ? nomeDoTipo(c) : SEM_TURNO);
const unicos = (xs: string[]) => [...new Set(xs)].sort((a, b) => a.localeCompare(b));

/** Um setor de uma unidade. */
type Equipe = { u: string; s: string; ps: Colaborador[] };
const porSetorEUnidade = (equipe: Colaborador[]): Equipe[] => [...Map.groupBy(equipe, (c) => JSON.stringify([c.setor ?? "", c.unidade])).values()]
  .map((ps) => ({ u: ps[0].unidade, s: ps[0].setor ?? "", ps })).sort((a, b) => a.s.localeCompare(b.s) || a.u.localeCompare(b.u));

/** Busca por setor ou por unidade (nome, código, CNPJ, cidade). */
function useAcha() {
  const { todasUnidades } = useSelecao();
  return (g: Equipe, busca: string) => semAcento(g.s).includes(semAcento(busca).trim()) || achaUnidade(todasUnidades.find((x) => x.nome === g.u) ?? { nome: g.u ?? "" }, busca);
}

export default function PaginaTipos() {
  const acha = useAcha();
  const [busca, setBusca] = useState("");
  const { ocupado, rodar } = useAcao();
  const [equipe, setEquipe] = useState<Colaborador[] | null>(null);
  const [mudando, setMudando] = useState<{ ids: string[]; turno: Turno } | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => api<Colaborador[]>("/colaboradores").then((e) => { setEquipe(e); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!equipe) return <Carregando />;
  const grupos = porSetorEUnidade(equipe);
  const achados = busca.trim() ? grupos.filter((g) => acha(g, busca)) : grupos;
  const setores = [...Map.groupBy(achados, (g) => g.s).values()];
  const mudar = (ps: Colaborador[]) => setMudando({ ids: ps.map((c) => c.id), turno: turnoDe(ps[0]) });
  const usados = unicos(equipe.map(tipoDe));
  const proprios = usados.filter((t) => t !== SEM_TURNO && !TIPOS.some((x) => x.nome === t)).map((nome) => ({ nome, turno: comTipo(TURNO_NOVO, nome), sub: "Tipo criado pela sua empresa.", atencao: undefined }));
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <Topo />
      {!equipe.length ? <SemEquipe /> : <>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Como cada setor trabalha</h2>
          {grupos.length > MUITAS && <BuscaUnidade aria-label="Buscar setor ou unidade" placeholder="Setor ou unidade" valor={busca} aoMudar={setBusca} />}
          {!setores.length && <p className="text-sm text-muted-foreground">Nada com essa busca.</p>}
          <AosPoucos itens={setores} chave={busca} por={30}>{(parte) => parte.length > 0 && <Card className="py-0">
            <ul className="divide-y">{parte.map((gs) => <LinhaSetor key={`${gs[0].s}|${busca.trim() ? "b" : ""}`} grupos={gs} abrir={!!busca.trim() && gs.length <= MUITAS} mudar={mudar} />)}</ul>
          </Card>}</AosPoucos>
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Tipos que você pode usar</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[...TIPOS, ...proprios].map((t) => ({ ...t, atencao: t.atencao ?? avisoDomingo(t.turno) })).map((t) => (
              <Card key={t.nome} className="gap-2.5 p-4 text-sm">
                <div className="flex items-center justify-between gap-2"><h3 className="text-base font-semibold">{t.nome}</h3>
                  {usados.includes(t.nome) && <span className="text-xs text-muted-foreground">{plural(equipe.filter((c) => tipoDe(c) === t.nome).length, "pessoa", "pessoas")}</span>}</div>
                <Ritmo turno={t.turno} />
                <p className="text-muted-foreground">{t.sub}</p>
                {t.atencao && <p className="flex items-start gap-1.5 text-xs text-amber-800"><TriangleAlert className="mt-px size-3.5 shrink-0" />{t.atencao}</p>}
                <Button size="sm" variant="outline" className="mt-auto" aria-label={`Usar ${t.nome}`} onClick={() => setMudando({ ids: [], turno: t.turno })}>Usar</Button>
              </Card>
            ))}
            <Card className="justify-center gap-2.5 border-dashed p-4 text-sm">
              <h3 className="text-base font-semibold">Outro</h3>
              <p className="text-muted-foreground">Diga quantos dias trabalha e quantos folga: 2x2, 3x3, 5x3…</p>
              <Button size="sm" variant="outline" className="mt-auto" onClick={() => setMudando({ ids: [], turno: comTipo(TURNO_NOVO, "2x2") })}>Criar</Button>
            </Card>
          </div>
          <p className="text-xs text-muted-foreground">6x1 e 5x1 não aparecem: não dão as 2 folgas por semana que a lei pede desde 16/12/2026.</p>
        </section>
      </>}
      {mudando && <Mudar inicial={mudando} grupos={grupos} ocupado={ocupado} fechar={() => setMudando(null)} salvar={async (ids, t, dividir) => {
        if (await rodar(() => api("/pessoas", { metodo: "PUT", corpo: { ids, dividir, campos: { turno: turnoEmTexto(t), intervalo: t.intervalo } } }), "Tipo de escala salvo. Vale nas próximas escalas geradas.")) { setMudando(null); ler(); }
      }} />}
    </div>
  );
}

const Tipos = ({ ps }: { ps: Colaborador[] }) => {
  const n = [...Map.groupBy(ps, tipoDe)].sort((a, b) => b[1].length - a[1].length);
  return <div className="flex flex-wrap gap-1.5 max-sm:justify-end sm:flex-1">{n.map(([t, cs]) => <Badge key={t} variant="outline">{t}{n.length > 1 && ` · ${cs.length}`}</Badge>)}</div>;
};

/** Um setor: numa unidade só, uma linha; em várias, a linha abre e mostra cada unidade. */
function LinhaSetor({ grupos, abrir, mudar }: { grupos: Equipe[]; abrir: boolean; mudar: (ps: Colaborador[]) => void }) {
  const [aberto, setAberto] = useState(abrir);
  const ps = grupos.flatMap((g) => g.ps), s = grupos[0].s || "Sem setor", varias = grupos.length > 1;
  const nome = <><span className="font-medium">{s}</span><span className="block text-xs text-muted-foreground">{varias ? `${grupos.length} unidades` : grupos[0].u} · {plural(ps.length, "pessoa", "pessoas")}</span></>;
  return (
    <li className="text-sm">
      <div className="flex items-center gap-3 px-4 py-2.5">
        {varias ? <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", aberto && "rotate-90")} /><span className="min-w-0">{nome}</span></button>
          : <div className="min-w-0 flex-1">{nome}</div>}
        <Tipos ps={ps} />
        <Button size="sm" variant="outline" aria-label={`Mudar tipo de ${s}${varias ? " em todas as unidades" : `, ${grupos[0].u}`}`} onClick={() => mudar(ps)}>{varias ? "Mudar todas" : "Mudar"}</Button>
      </div>
      {aberto && varias && <div className="space-y-2 border-t bg-muted/30 py-1 pr-4 pl-10"><AosPoucos itens={grupos} por={50}>{(parte) => <ul className="divide-y">
        {parte.map((g) => (
          <li key={g.u} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">{g.u}<span className="block text-xs text-muted-foreground">{plural(g.ps.length, "pessoa", "pessoas")}</span></div>
            <Tipos ps={g.ps} />
            <Button size="sm" variant="ghost" aria-label={`Mudar tipo de ${s}, ${g.u}`} onClick={() => mudar(g.ps)}>Mudar</Button>
          </li>
        ))}</ul>}</AosPoucos></div>}
    </li>
  );
}

function Mudar({ inicial, grupos, ocupado, fechar, salvar }: {
  inicial: { ids: string[]; turno: Turno }; grupos: Equipe[]; ocupado: boolean; fechar: () => void; salvar: (ids: string[], t: Turno, dividir: boolean) => void;
}) {
  const [turno, setTurno] = useState(inicial.turno);
  const [ids, setIds] = useState(inicial.ids);
  const [dividir, setDividir] = useState(true);
  const acha = useAcha();
  const [busca, setBusca] = useState("");
  const marcados = new Set(ids);
  const trocar = (xs: string[], on: boolean) => { const n = new Set(ids); for (const x of xs) if (on) n.add(x); else n.delete(x); setIds([...n]); };
  // Vindo de um setor, ele aparece primeiro.
  const [vieram] = useState(() => new Set(inicial.ids));
  const vem = (g: Equipe) => Number(g.ps.some((c) => vieram.has(c.id)));
  const visiveis = grupos.filter((g) => !busca.trim() || acha(g, busca)).sort((a, b) => vem(b) - vem(a));
  const achados = visiveis.flatMap((g) => g.ps.map((c) => c.id));
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Tipo de escala</DialogTitle></DialogHeader>
        <EditorTurno valor={turno} aoMudar={setTurno} />
        <Turmas turno={turno} n={ids.length} valor={dividir} aoMudar={setDividir} />
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">Quem faz</h3>
          {grupos.length > MUITAS && <>
            <BuscaUnidade aria-label="Buscar setor ou unidade" placeholder="Setor ou unidade" valor={busca} aoMudar={setBusca} />
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span role="status" className="mr-auto">{plural(ids.length, "pessoa marcada", "pessoas marcadas")}</span>
              <Button type="button" size="xs" variant="ghost" disabled={achados.every((x) => marcados.has(x))} onClick={() => trocar(achados, true)}>{busca.trim() ? "Marcar as encontradas" : "Marcar todas"}</Button>
              <Button type="button" size="xs" variant="ghost" disabled={!ids.length} onClick={() => setIds([])}>Desmarcar todas</Button>
            </div>
          </>}
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {!visiveis.length && <p className="text-sm text-muted-foreground">Nada com essa busca.</p>}
            <AosPoucos itens={visiveis} chave={busca} por={50}>{(parte) => parte.map(({ u, s, ps }) => (
              <Grupo key={`${u}|${s}`} nome={`${s || "Sem setor"} · ${u}`} ids={ps.map((c) => c.id)} marcados={marcados} trocar={trocar}>
                {ps.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                    <Checkbox checked={marcados.has(c.id)} onCheckedChange={(on) => trocar([c.id], !!on)} /><span className="flex-1 truncate">{c.nome}</span><span className="text-xs text-muted-foreground">{tipoDe(c)}</span>
                  </label>
                ))}
              </Grupo>
            ))}</AosPoucos>
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button disabled={ocupado || !ids.length} onClick={() => salvar(ids, turno, dividir)}>{ids.length ? `Salvar para ${plural(ids.length, "pessoa", "pessoas")}` : "Escolha quem faz"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
