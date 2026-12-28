"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { useSelecao } from "@/components/shell";
import { Aviso } from "@/components/aviso";
import { Vazio } from "@/components/blocos";
import { InfoTip } from "@/components/info-tip";
import { MarcarUnidades, NomesUnidades } from "@/components/marcar-unidades";
import { DiasSemana, listaDias } from "@/components/segmentado";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ModeloFolga, Regras } from "@/lib/api";
import { achaUnidade, MUITAS, semAcento } from "@/lib/unidades";

const QUEM = [["todos", "Todos"], ["M", "Homens"], ["F", "Mulheres"]] as const;
const NOVO: ModeloFolga = { nome: "", todos: [], M: [], F: [], unidades: [] };

/** "Todos: sexta e sábado · Mulheres: segunda" */
export const resumoModelo = (m: ModeloFolga) => QUEM.filter(([k]) => m[k].length).map(([k, rot]) => `${rot}: ${listaDias(m[k])}`).join(" · ");

/** Modelos de "dias sem folga": cada um tem nome, dias por grupo e as unidades em que vale. `salvar` grava a lista toda. */
export function ModelosFolga({ modelos, unidades, regras, salvar }: {
  modelos: ModeloFolga[]; unidades: string[]; regras: Regras; salvar: (m: ModeloFolga[]) => Promise<boolean>;
}) {
  const [editando, setEditando] = useState<number | null>(null);  // índice; modelos.length = novo
  const { todasUnidades } = useSelecao();
  const [busca, setBusca] = useState("");
  const daBusca = new Set(busca.trim() ? todasUnidades.filter((u) => achaUnidade(u, busca)).map((u) => u.nome) : []);
  // guarda a posição na lista inteira: é por ela que se edita
  const achados = modelos.map((m, i) => ({ m, i })).filter(({ m }) => semAcento(m.nome).includes(semAcento(busca).trim()) || m.unidades.some((u) => daBusca.has(u)));
  const fechar = () => setEditando(null);
  return (
    <Card size="sm">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-1 text-sm">Modelos
          <InfoTip>Dias em que a unidade não quer ninguém de folga. Crie um modelo e aplique a quantas unidades quiser: vale para todas as escalas geradas daqui para frente. A folga só cai nesses dias quando uma regra trabalhista ou o mínimo do setor obriga, e a escala avisa.</InfoTip>
        </CardTitle>
        <Button size="sm" onClick={() => setEditando(modelos.length)}><Plus /> Novo modelo</Button>
      </CardHeader>
      <CardContent>
        {modelos.length === 0
          ? <Vazio texto="Nenhum modelo ainda. Exemplo: “Sem folga sexta e sábado”, aplicado às unidades Centro e Norte." />
          : <div className="space-y-3">
            {modelos.length > MUITAS && <BuscaUnidade aria-label="Buscar modelo ou unidade" placeholder="Modelo ou unidade" valor={busca} aoMudar={setBusca} />}
            {!achados.length && <p className="text-sm text-muted-foreground">Nenhum modelo com essa busca.</p>}
            <AosPoucos itens={achados} chave={busca} por={50}>{(parte) => <ul className="divide-y">
            {parte.map(({ m, i }) => (
              <li key={m.nome} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-medium">{m.nome}</div>
                  <div className="text-sm text-muted-foreground">{resumoModelo(m)}</div>
                  <div className="flex flex-wrap gap-1">
                    {m.unidades.length ? <NomesUnidades nomes={m.unidades} />
                      : <span className="text-xs text-muted-foreground">Nenhuma unidade usa este modelo</span>}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setEditando(i)}>Editar</Button>
              </li>
            ))}
          </ul>}</AosPoucos></div>}
      </CardContent>
      {editando !== null && (
        <Editor key={editando} inicial={modelos[editando] ?? NOVO} outros={modelos.filter((_, i) => i !== editando)} unidades={unidades} regras={regras} fechar={fechar}
          excluir={modelos[editando] && (async () => { if (await salvar(modelos.filter((_, i) => i !== editando))) fechar(); })}
          salvar={async (m) => {
            // Cada unidade usa um modelo só: marcar aqui tira a unidade do outro.
            const lista = modelos.map((x) => ({ ...x, unidades: x.unidades.filter((u) => !m.unidades.includes(u)) }));
            lista[editando] = m;
            if (await salvar(lista)) fechar();
          }} />
      )}
    </Card>
  );
}

function Editor({ inicial, outros, unidades, regras, salvar, excluir, fechar }: {
  inicial: ModeloFolga; outros: ModeloFolga[]; unidades: string[]; regras: Regras;
  salvar: (m: ModeloFolga) => Promise<void>; excluir?: () => Promise<void>; fechar: () => void;
}) {
  const [m, setM] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const rodar = async (f: () => Promise<void>) => { setOcupado(true); await f(); setOcupado(false); };
  const usa = (dia: number) => QUEM.some(([k]) => m[k].includes(dia));
  const limites = [
    usa(6) && `Domingo: homens ainda folgam 1 a cada ${regras.domingo_a_cada} semanas e mulheres 1 a cada ${regras.domingo_mulher_a_cada}, por lei.`,
  ].filter(Boolean) as string[];
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{inicial.nome ? "Editar modelo" : "Novo modelo"}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); rodar(() => salvar(m)); }}>
          <div className="space-y-1.5">
            <Label htmlFor="nome-modelo">Nome</Label>
            <Input id="nome-modelo" required maxLength={60} placeholder="Ex.: Sem folga sexta e sábado" value={m.nome} onChange={(e) => setM({ ...m, nome: e.target.value })} />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium">Não folgam em</legend>
            {QUEM.map(([k, rot]) => (
              <div key={k} className="flex items-center gap-3 text-sm">
                <span className="w-18">{rot}</span>
                <DiasSemana grande rotulo={`${rot}: dias sem folga`} valor={m[k]} aoMudar={(v) => setM({ ...m, [k]: v })} />
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">{listaDias(m[k])}</span>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Quem está sem sexo no cadastro segue a linha das mulheres.</p>
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Unidades que usam este modelo</legend>
            <MarcarUnidades nomes={unidades} valor={m.unidades} aoMudar={(v) => setM({ ...m, unidades: v })}
              nota={(u) => { const o = outros.find((x) => x.unidades.includes(u)); return o && `hoje usa ${o.nome}`; }} />
          </fieldset>
          {limites.length > 0 && <Aviso tipo="info" itens={limites} />}
          <DialogFooter>
            {excluir && (
              <Button type="button" variant="ghost" className="mr-auto text-destructive" disabled={ocupado} onClick={() => confirmar ? rodar(excluir) : setConfirmar(true)}>
                {confirmar ? "Confirmar exclusão" : "Excluir"}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado}>Salvar modelo</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
