"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { NomesUnidades } from "@/components/marcar-unidades";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade, SeletorUnidade } from "@/components/seletor-unidade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Unidade } from "@/lib/api";
import { achaUnidade, MUITAS } from "@/lib/unidades";

export type Diferenca = { nome: string; valor: string; padrao: string };

/** Ajustes próprios de cada unidade, por cima do padrão: um quadro por unidade só com o que é diferente, e um pop-up para criar ou editar.
 *  `diferencas` vazio = a unidade segue o padrão. `salvar(nome, null)` volta ao padrão. */
export function PorUnidade({ unidades, diferencas, campos, salvar }: {
  unidades: Unidade[]; diferencas: (nome: string) => Diferenca[]; campos: (nome: string) => React.ReactNode;
  salvar: (nome: string, f: FormData | null) => Promise<boolean>;
}) {
  const [alvo, setAlvo] = useState<string | null>(null);  // "" = criar (ainda sem unidade escolhida)
  const proprias = unidades.filter((u) => diferencas(u.nome).length > 0);
  const [busca, setBusca] = useState("");
  const achadas = proprias.filter((u) => achaUnidade(u, busca));
  const livres = unidades.filter((u) => !diferencas(u.nome).length);
  return (
    <section className="space-y-3 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Ajustes por unidade</h2>
          <p className="text-sm text-muted-foreground">Uma unidade funciona diferente? Crie um ajuste só para ela. O que você não mudar continua seguindo o padrão.</p>
        </div>
        <Button size="sm" disabled={!livres.length} onClick={() => setAlvo("")}><Plus /> Ajustar uma unidade</Button>
      </div>
      {proprias.length > MUITAS && <BuscaUnidade valor={busca} aoMudar={setBusca} />}
      {proprias.length > 0 && !achadas.length && <p className="text-sm text-muted-foreground">Nenhuma unidade com essa busca.</p>}
      <AosPoucos itens={achadas} chave={busca} por={50}>{(parte) => parte.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {parte.map((u) => (
            <Card key={u.nome} size="sm">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">{u.nome}{u.ativa === 0 && <Badge variant="outline">inativa</Badge>}</CardTitle>
                <Button size="sm" variant="outline" aria-label={`Editar ${u.nome}`} onClick={() => setAlvo(u.nome)}>Editar</Button>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {diferencas(u.nome).map((d) => (
                    <li key={d.nome} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                      <span>{d.nome}</span>
                      <span><b className="font-semibold">{d.valor}</b> <span className="text-xs text-muted-foreground">padrão: {d.padrao}</span></span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}</AosPoucos>
      {livres.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Seguem o padrão:</span>
          <NomesUnidades nomes={livres.map((u) => u.nome)} />
        </div>
      )}
      {alvo !== null && <Editor inicial={alvo} livres={livres} campos={campos} salvar={salvar} fechar={() => setAlvo(null)} />}
    </section>
  );
}

function Editor({ inicial, livres, campos, salvar, fechar }: {
  inicial: string; livres: Unidade[]; campos: (nome: string) => React.ReactNode; salvar: (nome: string, f: FormData | null) => Promise<boolean>; fechar: () => void;
}) {
  const [nome, setNome] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const gravar = async (f: FormData | null) => { setOcupado(true); if (await salvar(nome, f)) fechar(); else setOcupado(false); };
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{nome ? `Ajustes de ${nome}` : "Ajustar uma unidade"}</DialogTitle>
          <DialogDescription>Mude só o que for diferente{nome ? ` em ${nome}` : ""}. O resto segue o padrão, mesmo que ele mude depois.</DialogDescription>
        </DialogHeader>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); gravar(new FormData(e.currentTarget)); }}>
          {!inicial && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Qual unidade?</legend>
              <SeletorUnidade className="h-9 w-full" unidades={livres} valor={nome} aoMudar={setNome} />
            </fieldset>
          )}
          {/* a chave recarrega os campos ao trocar de unidade */}
          {nome && <div key={nome}>{campos(nome)}</div>}
          <DialogFooter>
            {inicial && (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={ocupado} onClick={() => (confirmar ? gravar(null) : setConfirmar(true))}>
                {confirmar ? "Confirmar: voltar ao padrão" : "Voltar ao padrão"}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado || !nome}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
