"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { Carregando, Falha } from "@/components/blocos";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, plural, textoMinimo, type Colaborador } from "@/lib/api";
import { useAcao, type Config } from "@/lib/config";
import { MUITAS, resumoNomes, semAcento } from "@/lib/unidades";

export default function PaginaSetores() {
  const { usuario } = useSelecao();
  const { ocupado, rodar } = useAcao();
  const [dados, setDados] = useState<{ equipe: Colaborador[]; cfg: Config } | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const ler = useCallback(() => Promise.all([api<Colaborador[]>("/colaboradores"), api<Config>("/config")])
    .then(([equipe, cfg]) => { setDados({ equipe, cfg }); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!dados) return <Carregando />;
  const { equipe, cfg } = dados;
  const doSetor = Map.groupBy(equipe, (c) => c.setor);
  const visiveis = cfg.setores.filter((s) => semAcento(s).includes(semAcento(busca).trim()));
  const junta = !!nome.trim() && nome.trim() !== editando && cfg.setores.includes(nome.trim());
  const minimo = (s: string) => textoMinimo(cfg.minimos_geral[s]) || (Object.values(cfg.minimos_loja).some((m) => m[s]?.some(Boolean)) ? "por unidade" : "");
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo />
      {!cfg.setores.length ? <SemEquipe /> : <>
        {cfg.setores.length > MUITAS && <BuscaUnidade aria-label="Buscar setor" placeholder="Nome do setor" valor={busca} aoMudar={setBusca} />}
        {!visiveis.length && <p className="text-sm text-muted-foreground">Nenhum setor com essa busca.</p>}
        <AosPoucos itens={visiveis} chave={busca}>{(parte) => parte.length > 0 && <Card className="overflow-x-auto py-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Setor</th><th className="px-3 font-medium">Pessoas</th><th className="px-3 font-medium max-sm:hidden">Onde</th><th className="px-3 font-medium">Mínimo de pessoas</th><th /></tr></thead>
            <tbody className="divide-y">
              {parte.map((s) => {
                const ps = doSetor.get(s) ?? [];
                const onde = [...new Set(ps.map((c) => c.unidade))].filter(Boolean).sort((a, b) => a.localeCompare(b));
                return (
                  <tr key={s}>
                    <td className="px-4 py-2.5 font-medium">{s}<span className="block text-xs font-normal text-muted-foreground sm:hidden">{resumoNomes(onde)}</span></td><td className="px-3 tabular-nums">{ps.length}</td>
                    <td className="px-3 text-muted-foreground max-sm:hidden" title={onde.join(", ")}>{resumoNomes(onde)}</td>
                    <td className="px-3">{minimo(s) || (usuario?.papel === "admin"
                      ? <Link href="/minimos"><Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">definir</Badge></Link> : "—")}</td>
                    <td className="pr-3 text-right"><Button size="sm" variant="ghost" aria-label={`Renomear ${s}`} onClick={() => { setEditando(s); setNome(s); }}><Pencil /> <span className="max-sm:hidden">Renomear</span></Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>}</AosPoucos>
      </>}
      <p className="text-xs text-muted-foreground">Para criar um setor, escreva o nome dele em uma pessoa.</p>
      <Dialog open={editando !== null} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Renomear {editando}</DialogTitle><DialogDescription>Muda nas pessoas, nos mínimos e na produtividade. As escalas já salvas ficam como estão.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await rodar(() => api("/setores", { metodo: "PUT", corpo: { de: editando, para: nome } }), "Setor renomeado")) { setEditando(null); ler(); } }}>
            <Input aria-label="Novo nome" required autoFocus value={nome} onChange={(e) => setNome(e.target.value)} />
            {junta && <p role="status" className="text-sm text-amber-800">{nome.trim()} já existe: {plural(equipe.filter((c) => c.setor === editando).length, "pessoa passa", "pessoas passam")} para ele.</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setEditando(null)}>Cancelar</Button><Button type="submit" disabled={ocupado || nome.trim() === editando}>{junta ? "Juntar" : "Renomear"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
