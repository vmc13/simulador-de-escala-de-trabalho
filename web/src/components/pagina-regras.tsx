"use client";

import { useState } from "react";
import { Carregando, Falha } from "@/components/blocos";
import { PorUnidade } from "@/components/por-unidade";
import { CamposRegras, diferencas, juntar, lerRegras, mudouDoPadrao, type Grupo } from "@/components/regra";
import { useSelecao } from "@/components/shell";
import { Topo } from "@/components/topo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useConfig } from "@/lib/config";

/** Barra que aparece quando há algo por salvar no formulário `form`. */
export function BarraSalvar({ form, ocupado, descartar }: { form: string; ocupado: boolean; descartar: () => void }) {
  return (
    <div className="sticky bottom-16 z-30 flex items-center gap-3 rounded-lg border bg-background px-4 py-2.5 shadow-sm md:bottom-4">
      <span className="flex items-center gap-2 text-sm"><span className="size-2 rounded-full bg-amber-500" />Alterações não salvas</span>
      <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={descartar}>Descartar</Button>
      <Button size="sm" type="submit" form={form} disabled={ocupado}>Salvar</Button>
    </div>
  );
}

/** Página de regras: o padrão da empresa e, embaixo, o que cada unidade tem de diferente. */
export function PaginaRegras({ grupos }: { grupos: Grupo[] }) {
  const { todasUnidades: unidades } = useSelecao();
  const { cfg, erro, ler, ocupado, gravar } = useConfig();
  const [sujo, setSujo] = useState(false);
  const [versao, setVersao] = useState(0);  // trocar a versão recarrega os campos
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!cfg) return <Carregando />;
  const limpar = () => { setSujo(false); setVersao((v) => v + 1); };
  const salvar = async (regras: object) => { if (await gravar({ regras }, "Regras salvas")) limpar(); };
  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Topo extra={mudouDoPadrao(grupos, cfg.regras, cfg.regras_padrao) && (
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => salvar(juntar(grupos, cfg.regras, {}))}>Voltar ao original</Button>
      )} />
      <Card size="sm">
        <CardContent>
          <form id="form-regras" key={versao} onChange={() => setSujo(true)} onSubmit={(e) => {
            e.preventDefault();
            salvar(juntar(grupos, cfg.regras, lerRegras(grupos, new FormData(e.currentTarget))));
          }}>
            <CamposRegras grupos={grupos} valores={cfg.regras} referencia={cfg.regras_padrao} legal={cfg.regras_padrao} aoMudar={() => setSujo(true)} />
          </form>
        </CardContent>
      </Card>
      {unidades.length > 1 && <PorUnidade unidades={unidades} diferencas={(n) => diferencas(grupos, cfg.regras_loja[n] ?? {}, cfg.regras)}
        campos={(n) => <CamposRegras grupos={grupos} valores={{ ...cfg.regras, ...cfg.regras_loja[n] }} referencia={cfg.regras} legal={cfg.regras_padrao} />}
        salvar={(n, f) => gravar({ regras_loja: { [n]: juntar(grupos, cfg.regras_loja[n] ?? {}, f ? lerRegras(grupos, f) : {}) } }, `${n}: regras salvas`)} />}
      {sujo && <BarraSalvar form="form-regras" ocupado={ocupado} descartar={limpar} />}
    </div>
  );
}
