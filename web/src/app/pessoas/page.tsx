"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Search, Upload, UserMinus } from "lucide-react";
import { Carregando, Falha, Vazio } from "@/components/blocos";
import { EditorTurno, Turmas } from "@/components/editor-turno";
import { Escolha } from "@/components/escolha";
import { Segmentado } from "@/components/segmentado";
import { SeletorUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, plural, type Colaborador } from "@/lib/api";
import { useAcao } from "@/lib/config";
import { resumoTurno, turnoDe, TURNO_NOVO, turnoEmTexto, type Turno } from "@/lib/turno";

const TODOS = "-";
/** O que falta na pessoa e o que isso causa na escala. */
const FALTAS: [string, (c: Colaborador) => boolean, string][] = [
  ["turno", (c) => !c.dias, "Sem turno, fica fora da escala."],
  ["setor", (c) => !c.setor, "Sem setor, não conta no mínimo de pessoas."],
  ["sexo", (c) => !c.sexo, "Sem sexo, segue a regra de domingo das mulheres (folga a cada 2 semanas)."],
];
const faltas = (c: Colaborador) => FALTAS.filter(([, f]) => f(c));
const opcoes = (xs: (string | null)[], todos: string) => [{ valor: TODOS, rotulo: todos }, ...unicos(xs).map((x) => ({ valor: x, rotulo: x }))];
const unicos = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));

const PAGINA = 100;  // linhas por vez: mil pessoas de uma vez travam o navegador

export default function PaginaPessoas() {
  const { usuario, todasUnidades } = useSelecao();
  const { ocupado, rodar } = useAcao();
  const [mostrar, setMostrar] = useState(PAGINA);
  const [lista, setLista] = useState<Colaborador[] | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [unidade, setUnidade] = useState("");
  const [setor, setSetor] = useState(TODOS);
  const [soFaltas, setSoFaltas] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [editando, setEditando] = useState<Colaborador | "nova" | null>(null);
  const [lote, setLote] = useState<"turno" | "unidade" | "setor" | "remover" | null>(null);
  const ler = useCallback(() => api<Colaborador[]>("/colaboradores").then((l) => { setLista(l); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => {
    ler();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vem do aviso de pendências do menu
    if (new URLSearchParams(location.search).get("pendencias")) setSoFaltas(true);
  }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!lista) return <Carregando />;

  const edita = !!usuario && usuario.papel !== "gestora";
  const incompletas = lista.filter((c) => faltas(c).length);
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const visiveis = lista.filter((c) => (!unidade || c.unidade === unidade) && (setor === TODOS || c.setor === setor)
    && (!soFaltas || faltas(c).length) && norm(`${c.nome} ${c.cargo ?? ""}`).includes(norm(busca)));
  const escolhidos = visiveis.filter((c) => marcados.includes(c.id)).map((c) => c.id);
  const gravar = async (f: () => Promise<unknown>, ok: string) => {
    if (!(await rodar(f, ok))) return;
    setEditando(null); setLote(null); setMarcados([]);
    ler();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 pb-16">
      <Topo acao={edita && <>
        {usuario.papel === "admin" && <Button variant="outline" nativeButton={false} render={<Link href="/importar" />}><Upload /> Importar planilha</Button>}
        <Button onClick={() => setEditando("nova")}><Plus /> Adicionar pessoa</Button>
      </>} />
      {!lista.length ? <SemEquipe /> : <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input aria-label="Buscar pessoa" placeholder="Nome ou cargo" value={busca} onChange={(e) => setBusca(e.target.value)} className="h-8 pl-8" />
          </div>
          <SeletorUnidade className="w-52" unidades={todasUnidades} valor={unidade} aoMudar={(u) => { setUnidade(u); setMostrar(PAGINA); }} todas="Todas as unidades" />
          <Escolha rotulo="Setor" className="w-44" valor={setor} aoMudar={setSetor} opcoes={opcoes(lista.map((c) => c.setor), "Todos os setores")} />
          {(incompletas.length > 0 || soFaltas) && <Segmentado rotulo="Quem mostrar" valor={soFaltas ? "faltas" : "todas"} aoMudar={(v) => setSoFaltas(v === "faltas")}
            opcoes={[{ valor: "todas", rotulo: "Todas" }, { valor: "faltas", rotulo: `Dados faltando (${incompletas.length})` }]} />}
        </div>
        {escolhidos.length > 0 && (
          <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-marca bg-accent px-3 py-2 text-sm">
            <b className="mr-auto font-medium">{plural(escolhidos.length, "pessoa marcada", "pessoas marcadas")}</b>
            <Button size="sm" variant="outline" onClick={() => setLote("turno")}>Mudar turno</Button>
            <Button size="sm" variant="outline" onClick={() => setLote("setor")}>Mudar setor</Button>
            <Button size="sm" variant="outline" onClick={() => setLote("unidade")}>Mudar unidade</Button>
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => setLote("remover")}><UserMinus /> Remover</Button>
          </div>
        )}
        {!visiveis.length ? <Vazio icone={Search} texto={soFaltas ? "Ninguém com dados faltando." : "Ninguém com esse filtro."} /> : (
          <Card className="overflow-x-auto py-0">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  {edita && <th className="w-10 pl-4"><Checkbox aria-label="Marcar todas" checked={escolhidos.length === visiveis.length} indeterminate={escolhidos.length > 0 && escolhidos.length < visiveis.length}
                    onCheckedChange={(on) => setMarcados(on ? visiveis.map((c) => c.id) : [])} /></th>}
                  <th className="px-3 py-2 font-medium">Pessoa</th><th className="px-3 font-medium max-md:hidden">Unidade</th><th className="px-3 font-medium max-md:hidden">Setor</th><th className="px-3 font-medium max-md:hidden">Turno</th>
                  {edita && <th className="w-12"><span className="sr-only">Editar</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {visiveis.slice(0, mostrar).map((c) => (
                  <tr key={c.id} className="hover:bg-muted/40">
                    {edita && <td className="pl-4"><Checkbox aria-label={`Marcar ${c.nome}`} checked={marcados.includes(c.id)} onCheckedChange={(on) => setMarcados(on ? [...marcados, c.id] : marcados.filter((x) => x !== c.id))} /></td>}
                    <td className="px-3 py-2"><span className="font-medium">{c.nome}</span>{c.cargo && <span className="block text-xs text-muted-foreground">{c.cargo}</span>}
                      <span className="block text-xs text-muted-foreground md:hidden">{[c.unidade, c.setor, c.dias && resumoTurno(c)].filter(Boolean).join(" · ")}</span>
                      {faltas(c).map(([f, , porque]) => <Badge key={f} variant="outline" title={porque} className="mr-1 border-amber-300 bg-amber-50 text-amber-900">falta {f}</Badge>)}</td>
                    <td className="px-3 max-md:hidden">{c.unidade}</td><td className="px-3 max-md:hidden">{c.setor ?? "—"}</td>
                    <td className="px-3 whitespace-nowrap tabular-nums max-md:hidden">{resumoTurno(c)}</td>
                    {edita && <td className="pr-3"><Button size="icon-sm" variant="ghost" aria-label={`Editar ${c.nome}`} onClick={() => setEditando(c)}><Pencil /></Button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        {visiveis.length > mostrar && <Button variant="outline" className="w-full" onClick={() => setMostrar(mostrar + PAGINA)}>Mostrar mais {Math.min(PAGINA, visiveis.length - mostrar)}</Button>}
        <p className="text-xs text-muted-foreground">{visiveis.length === lista.length ? plural(lista.length, "pessoa", "pessoas") : `${visiveis.length} de ${plural(lista.length, "pessoa", "pessoas")}`}</p>
      </>}
      {editando && <FormPessoa key={editando === "nova" ? "" : editando.id} c={editando === "nova" ? null : editando} lista={lista} ocupado={ocupado} fechar={() => setEditando(null)}
        salvar={(campos) => gravar(() => (editando === "nova" ? api("/pessoas", { corpo: campos }) : api("/pessoas", { metodo: "PUT", corpo: { ids: [editando.id], campos } })), "Pessoa salva")}
        remover={() => editando !== "nova" && gravar(() => api("/pessoas/remover", { corpo: { ids: [editando.id] } }), "Pessoa removida da equipe")} />}
      {lote && <FormLote tipo={lote} n={escolhidos.length} lista={lista} ocupado={ocupado} fechar={() => setLote(null)}
        salvar={(campos, dividir) => gravar(() => (campos ? api("/pessoas", { metodo: "PUT", corpo: { ids: escolhidos, campos, dividir } }) : api("/pessoas/remover", { corpo: { ids: escolhidos } })),
          campos ? "Equipe atualizada" : "Pessoas removidas da equipe")} />}
    </div>
  );
}

const Campo = ({ rotulo, children }: { rotulo: string; children: React.ReactNode }) => <label className="space-y-1 text-sm"><span className="font-medium">{rotulo}</span>{children}</label>;

/** Escolhe um nome que já existe ou escreve um novo. */
function ComSugestao({ id, opcoes: ops, ...props }: { id: string; opcoes: string[] } & React.ComponentProps<typeof Input>) {
  return <><Input list={id} autoComplete="off" {...props} /><datalist id={id}>{ops.map((o) => <option key={o} value={o} />)}</datalist></>;
}

function FormPessoa({ c, lista, ocupado, fechar, salvar, remover }: {
  c: Colaborador | null; lista: Colaborador[]; ocupado: boolean; fechar: () => void; salvar: (campos: object) => void; remover: () => void;
}) {
  const [turno, setTurno] = useState<Turno>(c ? turnoDe(c) : TURNO_NOVO);
  const [sexo, setSexo] = useState(c?.sexo ?? "");
  const [confirmar, setConfirmar] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{c ? c.nome : "Adicionar pessoa"}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
          salvar({ ...f, sexo, turno: turnoEmTexto(turno), intervalo: turno.intervalo });
        }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Nome"><Input name="nome" required defaultValue={c?.nome} /></Campo>
            <Campo rotulo="Cargo (opcional)"><Input name="cargo" defaultValue={c?.cargo ?? ""} /></Campo>
            <Campo rotulo="Unidade"><ComSugestao id="l-unidade" name="unidade" required defaultValue={c?.unidade} opcoes={unicos(lista.map((x) => x.unidade))} /></Campo>
            <Campo rotulo="Setor"><ComSugestao id="l-setor" name="setor" required defaultValue={c?.setor ?? ""} opcoes={unicos(lista.map((x) => x.setor))} /></Campo>
          </div>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">Turno</legend><EditorTurno valor={turno} aoMudar={setTurno} /></fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 text-sm"><span className="block font-medium">Sexo</span>
              <Segmentado rotulo="Sexo" valor={sexo} aoMudar={setSexo} opcoes={[{ valor: "F", rotulo: "Mulher" }, { valor: "M", rotulo: "Homem" }, { valor: "", rotulo: "Não informado" }]} />
              <span className="block text-xs text-muted-foreground">Define a folga de domingo na lei.</span></div>
            <Campo rotulo="Admissão (opcional)"><Input name="admissao" type="date" defaultValue={c?.admissao ?? ""} /></Campo>
            {!c && <Campo rotulo="Matrícula (opcional)"><Input name="matricula" /></Campo>}
          </div>
          <DialogFooter>
            {c && <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={ocupado} onBlur={() => setConfirmar(false)}
              onClick={() => (confirmar ? remover() : setConfirmar(true))}>{confirmar ? "Confirmar: remover da equipe" : "Remover da equipe"}</Button>}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FormLote({ tipo, n, lista, ocupado, fechar, salvar }: {
  tipo: "turno" | "unidade" | "setor" | "remover"; n: number; lista: Colaborador[]; ocupado: boolean; fechar: () => void; salvar: (campos: object | null, dividir?: boolean) => void;
}) {
  const [turno, setTurno] = useState<Turno>(TURNO_NOVO);
  const [dividir, setDividir] = useState(true);
  const [nome, setNome] = useState("");
  const pessoas = plural(n, "pessoa", "pessoas");
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{tipo === "remover" ? `Remover ${pessoas} da equipe?` : `Mudar ${tipo} de ${pessoas}`}</DialogTitle>
          {tipo === "remover" && <DialogDescription>Saem das próximas escalas. As escalas já salvas não mudam.</DialogDescription>}</DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); salvar(tipo === "remover" ? null : tipo === "turno" ? { turno: turnoEmTexto(turno), intervalo: turno.intervalo } : { [tipo]: nome }, tipo === "turno" && dividir); }}>
          {tipo === "turno" ? <><EditorTurno valor={turno} aoMudar={setTurno} /><Turmas turno={turno} n={n} valor={dividir} aoMudar={setDividir} /></>
            : tipo !== "remover" && <ComSugestao id="l-lote" aria-label={`Novo ${tipo}`} required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Escolha ou escreva um nome novo" opcoes={unicos(lista.map((x) => x[tipo]))} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" variant={tipo === "remover" ? "destructive" : "default"} disabled={ocupado}>{tipo === "remover" ? "Remover" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
