"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Upload, X } from "lucide-react";
import { cn } from "cn";
import { Marca, NOME } from "@/components/marca";
import { useSelecao } from "@/components/shell";
import { Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, type Aparencia } from "@/lib/api";
import { useAcao } from "@/lib/config";

const CORES: [string, string, string][] = [["azul", "Azul", "oklch(0.45 0.105 247)"], ["petroleo", "Petróleo", "oklch(0.45 0.075 200)"], ["verde", "Verde", "oklch(0.45 0.09 155)"],
  ["roxo", "Roxo", "oklch(0.45 0.13 300)"], ["rosa", "Rosa", "oklch(0.45 0.14 355)"], ["vinho", "Vinho", "oklch(0.45 0.12 15)"], ["grafite", "Grafite", "oklch(0.45 0.015 245)"]];
const PALAVRAS = ["movimento", "pedidos", "atendimentos", "clientes", "consultas", "hóspedes", "produção"];
const lerImagem = (f: File) => new Promise<string>((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = falha; r.readAsDataURL(f); });

const Secao = ({ titulo, sub, children }: { titulo: string; sub: string; children: React.ReactNode }) => (
  <section className="grid gap-3 py-5 first:pt-0 last:pb-0 md:grid-cols-[15rem_1fr] md:gap-8"><div><h2 className="text-sm font-semibold">{titulo}</h2><p className="text-sm text-muted-foreground">{sub}</p></div><div className="space-y-3">{children}</div></section>
);

export default function PaginaPersonalizar() {
  const { aparencia, status } = useSelecao();
  return <div className="mx-auto max-w-4xl space-y-4 pb-16"><Topo />{status && <Formulario inicial={aparencia} />}</div>;
}

function Formulario({ inicial }: { inicial: Aparencia }) {
  const { ocupado, rodar } = useAcao();
  const [a, setA] = useState(inicial);
  const [salva, setSalva] = useState(inicial);
  const [tipo, setTipo] = useState("");
  const mudou = JSON.stringify(a) !== JSON.stringify(salva);
  const mudar = (x: Partial<Aparencia>) => setA({ ...a, ...x });
  const adicionar = () => { const t = tipo.trim(); if (t && !a.tipos_ausencia.includes(t)) mudar({ tipos_ausencia: [...a.tipos_ausencia, t] }); setTipo(""); };
  const escolher = async (f?: File) => {
    if (!f) return;
    if (f.size > 290_000) return toast.error("Use uma imagem de até 290 KB.");
    mudar({ logo: await lerImagem(f) });
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); rodar(async () => { const r = await api<Aparencia>("/aparencia", { metodo: "PUT", corpo: a }); setA(r); setSalva(r); }, "Personalização salva"); }}>
      <Card><CardContent className="divide-y">
        <Secao titulo="Sua marca" sub="Aparece no menu e na escala impressa.">
          <Input aria-label="Nome da empresa" placeholder="Nome da empresa" maxLength={60} value={a.empresa} onChange={(e) => mudar({ empresa: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-12 min-w-40 items-center rounded-lg border px-3" data-cor={a.cor}><Marca aparencia={a} /></span>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-sm font-medium focus-within:ring-2 focus-within:ring-ring hover:bg-muted"><Upload className="size-4" /> {a.logo ? "Trocar logo" : "Enviar logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ""; }} /></label>
            {a.logo && <Button type="button" size="sm" variant="ghost" onClick={() => mudar({ logo: null })}><X /> Tirar logo</Button>}
          </div>
          {!a.empresa && !a.logo && <p className="text-xs text-muted-foreground">Em branco, fica {NOME}.</p>}
        </Secao>
        <Secao titulo="Cor" sub="Botões, menu e destaques.">
          <div role="radiogroup" aria-label="Cor" className="flex flex-wrap gap-2">
            {CORES.map(([id, nome, cor]) => (
              <button key={id} type="button" role="radio" aria-checked={a.cor === id} onClick={() => mudar({ cor: id })} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", a.cor === id ? "border-foreground font-medium" : "hover:bg-muted")}>
                <span className="size-4 rounded-full" style={{ backgroundColor: cor }} />{nome}</button>
            ))}
          </div>
        </Secao>
        <Secao titulo="O que você conta por dia" sub="Serve para prever os dias fortes e pedir mais gente neles.">
          <label className="flex items-center gap-2 text-sm"><Switch checked={a.usa_movimento} onCheckedChange={(v) => mudar({ usa_movimento: v })} /> {a.usa_movimento ? "Usar previsão" : "Não uso: a escala segue só o mínimo de pessoas"}</label>
          {a.usa_movimento && <>
            <div className="flex flex-wrap gap-1.5">{PALAVRAS.map((p) => <Button key={p} type="button" size="sm" variant={a.movimento === p ? "default" : "outline"} aria-pressed={a.movimento === p} onClick={() => mudar({ movimento: p })}>{p}</Button>)}</div>
            <Input aria-label="Outra palavra" placeholder="ou escreva a sua" maxLength={30} value={a.movimento} onChange={(e) => mudar({ movimento: e.target.value })} className="max-w-60" />
            <p className="text-xs text-muted-foreground">O menu mostra: <b className="font-medium text-foreground">Previsão de {a.movimento || "movimento"}</b></p>
          </>}
        </Secao>
        <Secao titulo="Motivos de ausência" sub="Além de férias, atestado, afastamento e licença.">
          <div className="flex gap-2"><Input aria-label="Novo motivo" placeholder="Curso, banco de horas…" maxLength={40} value={tipo} onChange={(e) => setTipo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionar(); } }} className="max-w-60" />
            <Button type="button" variant="outline" disabled={!tipo.trim()} onClick={adicionar}><Plus /> Adicionar</Button></div>
          {a.tipos_ausencia.length > 0 && <ul className="flex flex-wrap gap-1.5">{a.tipos_ausencia.map((t) => <li key={t} className="flex items-center gap-1 rounded-full border py-1 pr-1.5 pl-3 text-sm">{t}
            <button type="button" aria-label={`Tirar ${t}`} className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => mudar({ tipos_ausencia: a.tipos_ausencia.filter((x) => x !== t) })}><X className="size-3.5" /></button></li>)}</ul>}
        </Secao>
      </CardContent></Card>
      <div className="sticky bottom-16 flex justify-end gap-2 md:bottom-4">{mudou && <Button type="button" variant="outline" className="bg-background" onClick={() => setA(salva)}>Descartar</Button>}<Button type="submit" disabled={!mudou || ocupado}>Salvar</Button></div>
    </form>
  );
}
