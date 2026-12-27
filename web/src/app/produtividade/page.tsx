"use client";

import { useState } from "react";
import { Carregando, Falha } from "@/components/blocos";
import { BarraSalvar } from "@/components/pagina-regras";
import { PorUnidade } from "@/components/por-unidade";
import { CamposProdutividade, decimal, lerProdutividade } from "@/components/produtividade";
import { useSelecao } from "@/components/shell";
import { SemEquipe, Topo } from "@/components/topo";
import { Card, CardContent } from "@/components/ui/card";
import { useConfig } from "@/lib/config";

export default function PaginaProdutividade() {
  const { todasUnidades, aparencia } = useSelecao();
  const { cfg, erro, ler, ocupado, gravar } = useConfig();
  const [sujo, setSujo] = useState(false);
  const [versao, setVersao] = useState(0);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!cfg) return <Carregando />;
  const limpar = () => { setSujo(false); setVersao((v) => v + 1); };
  const lojas = todasUnidades.filter((u) => u.tipo === "loja");
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo />
      {!cfg.setores.length ? <SemEquipe /> : <>
        <Card size="sm">
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Em branco, o setor não depende de {aparencia.movimento}: segue só o mínimo de pessoas.</p>
            <form id="form-produtividade" key={versao} onInput={() => setSujo(true)} onClick={(e) => (e.target as HTMLElement).closest("button") && setSujo(true)} onSubmit={async (e) => {
              e.preventDefault();
              if (await gravar({ produtividade: lerProdutividade(cfg.setores, new FormData(e.currentTarget)) }, "Produtividade salva")) limpar();
            }}>
              <CamposProdutividade setores={cfg.setores} valores={cfg.produtividade_geral} historico={cfg.produtividade_calculada} />
            </form>
          </CardContent>
        </Card>
        {lojas.length > 1 && <PorUnidade unidades={lojas}
          diferencas={(n) => Object.entries(cfg.produtividade_loja[n] ?? {}).map(([s, v]) => ({ nome: s, valor: `${decimal(v)} por pessoa`, padrao: decimal(cfg.produtividade[s]) }))}
          campos={(n) => <CamposProdutividade setores={cfg.setores} valores={cfg.produtividade_loja[n] ?? {}} segue={cfg.produtividade} historico={cfg.produtividade_calculada_loja[n]} />}
          salvar={(n, f) => gravar({ produtividade_loja: { [n]: f ? lerProdutividade(cfg.setores, f) : {} } }, `${n}: produtividade salva`)} />}
      </>}
      {sujo && <BarraSalvar form="form-produtividade" ocupado={ocupado} descartar={limpar} />}
    </div>
  );
}
