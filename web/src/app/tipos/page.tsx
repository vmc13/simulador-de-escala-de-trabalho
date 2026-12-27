"use client";

import { useCallback, useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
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

export default function PaginaTipos() {
  const { ocupado, rodar } = useAcao();
  const [equipe, setEquipe] = useState<Colaborador[] | null>(null);
  const [mudando, setMudando] = useState<{ ids: string[]; turno: Turno } | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => api<Colaborador[]>("/colaboradores").then((e) => { setEquipe(e); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!equipe) return <Carregando />;
  const grupos = unicos(equipe.map((c) => c.unidade)).flatMap((u) => unicos(equipe.filter((c) => c.unidade === u).map((c) => c.setor ?? "")).map((s) => ({ u, s, ps: equipe.filter((c) => c.unidade === u && (c.setor ?? "") === s) })));
  const usados = unicos(equipe.map(tipoDe));
  const proprios = usados.filter((t) => t !== SEM_TURNO && !TIPOS.some((x) => x.nome === t)).map((nome) => ({ nome, turno: comTipo(TURNO_NOVO, nome), sub: "Tipo criado pela sua empresa.", atencao: undefined }));
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16">
      <Topo />
      {!equipe.length ? <SemEquipe /> : <>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Como cada setor trabalha</h2>
          <Card className="py-0">
            <ul className="divide-y">
              {grupos.map(({ u, s, ps }) => (
                <li key={`${u}|${s}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <div className="min-w-0 flex-1"><span className="font-medium">{s || "Sem setor"}</span><span className="block text-xs text-muted-foreground">{u} · {plural(ps.length, "pessoa", "pessoas")}</span></div>
                  <div className="flex flex-wrap gap-1.5 max-sm:justify-end sm:flex-1">{unicos(ps.map(tipoDe)).map((t, _, ts) => <Badge key={t} variant="outline">{t}{ts.length > 1 && ` · ${ps.filter((c) => tipoDe(c) === t).length}`}</Badge>)}</div>
                  <Button size="sm" variant="outline" aria-label={`Mudar tipo de ${s}, ${u}`} onClick={() => setMudando({ ids: ps.map((c) => c.id), turno: turnoDe(ps[0]) })}>Mudar</Button>
                </li>
              ))}
            </ul>
          </Card>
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

function Mudar({ inicial, grupos, ocupado, fechar, salvar }: {
  inicial: { ids: string[]; turno: Turno }; grupos: { u: string; s: string; ps: Colaborador[] }[]; ocupado: boolean; fechar: () => void; salvar: (ids: string[], t: Turno, dividir: boolean) => void;
}) {
  const [turno, setTurno] = useState(inicial.turno);
  const [ids, setIds] = useState(inicial.ids);
  const [dividir, setDividir] = useState(true);
  const marcados = new Set(ids);
  const trocar = (xs: string[], on: boolean) => setIds(on ? [...new Set([...ids, ...xs])] : ids.filter((x) => !xs.includes(x)));
  // Vindo de um setor, ele aparece primeiro.
  const ordem = [...grupos].sort((a, b) => Number(b.ps.some((c) => inicial.ids.includes(c.id))) - Number(a.ps.some((c) => inicial.ids.includes(c.id))));
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Tipo de escala</DialogTitle></DialogHeader>
        <EditorTurno valor={turno} aoMudar={setTurno} />
        <Turmas turno={turno} n={ids.length} valor={dividir} aoMudar={setDividir} />
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">Quem faz</h3>
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {ordem.map(({ u, s, ps }) => (
              <Grupo key={`${u}|${s}`} nome={`${s || "Sem setor"} · ${u}`} ids={ps.map((c) => c.id)} marcados={marcados} trocar={trocar}>
                {ps.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                    <Checkbox checked={marcados.has(c.id)} onCheckedChange={(on) => trocar([c.id], !!on)} /><span className="flex-1 truncate">{c.nome}</span><span className="text-xs text-muted-foreground">{tipoDe(c)}</span>
                  </label>
                ))}
              </Grupo>
            ))}
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={fechar}>Cancelar</Button>
          <Button disabled={ocupado || !ids.length} onClick={() => salvar(ids, turno, dividir)}>{ids.length ? `Salvar para ${plural(ids.length, "pessoa", "pessoas")}` : "Escolha quem faz"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
