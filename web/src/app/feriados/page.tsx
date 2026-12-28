"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Pencil, Plus } from "lucide-react";
import { cn } from "cn";
import { Carregando, Falha } from "@/components/blocos";
import { MarcarUnidades } from "@/components/marcar-unidades";
import { Segmentado } from "@/components/segmentado";
import { MUITAS, resumoNomes } from "@/lib/unidades";
import { useSelecao } from "@/components/shell";
import { Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api, DIAS, MESES, plural } from "@/lib/api";
import { useAcao } from "@/lib/config";

type Dia = { data: string; nome: string | null; tipo: string | null; feriado: boolean; unidades: string[] };
/** Data cadastrada pela empresa. `unidades` vazio = todas. */
type Propria = { data: string; nome: string; tipo: string; repete: boolean; fecha: boolean; unidades: string[] };
const TIPOS: Record<string, string> = { feriado_nacional: "Feriado nacional", feriado_estadual: "Feriado estadual", feriado_municipal: "Feriado municipal", ponto_facultativo: "Ponto facultativo", comercial: "Data especial" };
const PADRAO_ANO = new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0);

export default function PaginaFeriados() {
  const { todasUnidades } = useSelecao();
  const { ocupado, rodar } = useAcao();
  const [ano, setAno] = useState(PADRAO_ANO);
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [proprias, setProprias] = useState<Propria[]>([]);
  const [editando, setEditando] = useState<number | null>(null);  // índice em `proprias`; proprias.length = nova
  const [erro, setErro] = useState("");
  const ler = useCallback(() => Promise.all([api<Dia[]>(`/expediente?ano=${ano}`), api<Propria[]>("/datas")])
    .then(([d, p]) => { setDias(d); setProprias(p); setErro(""); }).catch((e) => setErro((e as Error).message)), [ano]);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!dias) return <Carregando />;

  const nomes = todasUnidades.filter((u) => u.ativa !== 0).map((u) => u.nome);
  const fechar = async (d: Dia, us: string[]) => { if (await rodar(() => api("/expediente", { metodo: "PUT", corpo: { [d.data]: us.length || d.nome ? us : null } }))) ler(); };
  const gravar = async (lista: Propria[], solta?: string) => {
    if (await rodar(async () => {
      // Quem abre e quem fecha volta a seguir a data: marcações feitas antes nela deixam de valer.
      await api("/datas", { metodo: "PUT", corpo: lista });
      if (solta) await api("/expediente", { metodo: "PUT", corpo: { [solta]: null } });
    }, "Calendário salvo")) { setEditando(null); ler(); }
  };
  const meses = [...new Set(dias.map((d) => Number(d.data.slice(5, 7))))];

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-16">
      <Topo acao={<Button onClick={() => setEditando(proprias.length)}><Plus /> Adicionar data</Button>} extra={
        <div className="flex h-9 items-center rounded-md border bg-background">
          <Button variant="ghost" size="icon-sm" aria-label="Ano anterior" disabled={ano <= PADRAO_ANO - 2} onClick={() => setAno(ano - 1)}><ChevronLeft /></Button>
          <span className="px-2 text-sm font-medium tabular-nums">{ano}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Próximo ano" disabled={ano >= PADRAO_ANO + 5} onClick={() => setAno(ano + 1)}><ChevronRight /></Button>
        </div>} />
      <p className="text-sm text-muted-foreground">Os feriados nacionais já vêm prontos. Adicione os da sua cidade e do seu estado.</p>
      {meses.map((m) => (
        <section key={m} className="space-y-1.5">
          <h2 className="text-sm font-semibold">{MESES[m - 1]}</h2>
          <Card className="py-0">
            <ul className="divide-y">
              {dias.filter((d) => Number(d.data.slice(5, 7)) === m).map((d) => {
                const i = proprias.findIndex((p) => (p.repete ? p.data.slice(5) === d.data.slice(5) : p.data === d.data));
                const fechadas = nomes.filter((n) => d.unidades.includes(n));
                const so = i >= 0 && proprias[i].unidades.length ? ` · só ${resumoNomes(proprias[i].unidades)}` : "";
                return (
                  <li key={d.data} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                    <span className="w-16 font-medium tabular-nums">{d.data.slice(8)} <span className="font-normal text-muted-foreground">{DIAS[(new Date(`${d.data}T12:00`).getDay() + 6) % 7].toLowerCase()}</span></span>
                    <span className="min-w-40 flex-1">{d.nome ?? "Dia fechado"}<span className={cn("block text-xs", d.feriado ? "text-violet-700" : "text-muted-foreground")}>{d.tipo ? TIPOS[d.tipo] : ""}{so}</span></span>
                    {i >= 0 && <Button size="sm" variant="ghost" onClick={() => setEditando(i)}><Pencil /> Editar</Button>}
                    {nomes.length > 0 && <Popover>
                      <PopoverTrigger render={<Button size="sm" variant="outline" className={cn("w-32 justify-between", fechadas.length > 0 && "border-red-200 bg-red-50 text-red-800")}>
                        {!fechadas.length ? "Abre" : fechadas.length === nomes.length ? "Fecha" : plural(fechadas.length, "fecha", "fecham")}<ChevronDown /></Button>} />
                      <PopoverContent align="end" data-muitas={nomes.length > MUITAS} className="max-h-96 w-60 gap-0.5 data-[muitas=true]:w-80 overflow-y-auto text-sm">
                        <p className="pb-1 text-xs text-muted-foreground">Quem fecha neste dia</p>
                        {nomes.length > 1 && nomes.length <= MUITAS && <label className="flex items-center gap-2 border-b px-1 py-1.5 font-medium"><Checkbox disabled={ocupado} checked={fechadas.length === nomes.length} indeterminate={fechadas.length > 0 && fechadas.length < nomes.length}
                          onCheckedChange={() => fechar(d, fechadas.length === nomes.length ? [] : todasUnidades.map((u) => u.nome))} />Todas</label>}
                        {nomes.length > MUITAS
                          ? <fieldset disabled={ocupado} className="pt-1.5"><MarcarUnidades nomes={nomes} valor={fechadas} aoMudar={(v) => fechar(d, [...d.unidades.filter((x) => !nomes.includes(x)), ...v])} /></fieldset>
                          : nomes.map((n) => <label key={n} className="flex items-center gap-2 px-1 py-1.5"><Checkbox disabled={ocupado} checked={fechadas.includes(n)} onCheckedChange={(on) => fechar(d, on ? [...d.unidades, n] : d.unidades.filter((x) => x !== n))} />{n}</label>)}
                      </PopoverContent>
                    </Popover>}
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      ))}
      {editando !== null && <FormularioData inicial={proprias[editando] ?? null} ano={ano} unidades={nomes} ocupado={ocupado} fechar={() => setEditando(null)}
        salvar={(p) => gravar(editando < proprias.length ? proprias.map((x, i) => (i === editando ? p : x)) : [...proprias, p], `${p.repete ? ano : p.data.slice(0, 4)}${p.data.slice(4)}`)}
        remover={() => gravar(proprias.filter((_, i) => i !== editando), `${proprias[editando].repete ? ano : proprias[editando].data.slice(0, 4)}${proprias[editando].data.slice(4)}`)} />}
    </div>
  );
}

function FormularioData({ inicial, ano, unidades, ocupado, fechar, salvar, remover }: {
  inicial: Propria | null; ano: number; unidades: string[]; ocupado: boolean; fechar: () => void; salvar: (p: Propria) => void; remover: () => void;
}) {
  const [p, setP] = useState<Propria>(inicial ?? { data: "", nome: "", tipo: "feriado_municipal", repete: true, fecha: false, unidades: [] });
  const [algumas, setAlgumas] = useState(p.unidades.length > 0);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{inicial ? "Editar data" : "Adicionar data"}</DialogTitle></DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); salvar(p); }}>
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <label className="grid gap-1 font-medium">Nome<Input required maxLength={60} placeholder="Aniversário da cidade" value={p.nome} onChange={(e) => setP({ ...p, nome: e.target.value })} /></label>
            <label className="grid gap-1 font-medium">Data<Input type="date" required min={`${ano - 3}-01-01`} value={p.data} onChange={(e) => setP({ ...p, data: e.target.value })} /></label>
          </div>
          <Segmentado rotulo="Tipo" valor={p.tipo} aoMudar={(tipo) => setP({ ...p, tipo })} opcoes={[{ valor: "feriado_municipal", rotulo: "Feriado municipal" }, { valor: "feriado_estadual", rotulo: "Feriado estadual" }, { valor: "comercial", rotulo: "Data especial" }]} />
          <label className="flex items-center gap-2"><Checkbox checked={p.repete} onCheckedChange={(v) => setP({ ...p, repete: !!v })} /> Todo ano, no mesmo dia</label>
          <label className="flex items-center gap-2"><Checkbox checked={p.fecha} onCheckedChange={(v) => setP({ ...p, fecha: !!v })} /> Ninguém trabalha neste dia</label>
          {unidades.length > 1 && <fieldset className="space-y-1.5"><legend className="font-medium">Onde vale</legend>
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant={algumas ? "outline" : "default"} aria-pressed={!algumas} onClick={() => { setAlgumas(false); setP({ ...p, unidades: [] }); }}>Todas</Button>
              <Button type="button" size="sm" variant={algumas ? "default" : "outline"} aria-pressed={algumas} onClick={() => setAlgumas(true)}>Só algumas</Button>
            </div>
            {algumas && <MarcarUnidades nomes={unidades} valor={p.unidades} aoMudar={(v) => setP({ ...p, unidades: v })} />}</fieldset>}
          <DialogFooter>
            {inicial && <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={ocupado} onClick={remover}>Apagar data</Button>}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado || (algumas && !p.unidades.length)}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
