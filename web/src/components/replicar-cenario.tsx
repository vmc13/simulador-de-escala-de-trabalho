"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2 } from "lucide-react";
import { Aviso } from "@/components/aviso";
import { useSelecao } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, CENARIO_VAZIO, MESES, type Escala } from "@/lib/api";
import { resumoDe, type CenarioSalvo } from "@/lib/cenarios";
import { guardarRascunho, ITENS_REPLICAR, itensReplicaveis, replicar, temAlteracoes, type ItemReplicar } from "@/lib/rascunho";

type Colab = { id: string; unidade: string; setor: string };

/** Copia um cenário salvo para a pasta de outras unidades, no mesmo mês, já com a escala de cada uma gerada.
 *  A cópia guarda a origem (`cenario.origem`), que aparece como "Réplica de …". */
export function ReplicarDialog({ salvo, fechar, pronto }: { salvo: CenarioSalvo; fechar: () => void; pronto: (unidades: string[]) => void }) {
  const { unidades } = useSelecao();
  const [colabs, setColabs] = useState<Colab[] | null>(null);
  const [destinos, setDestinos] = useState<string[]>([]);
  const [semItem, setSemItem] = useState<ItemReplicar[]>([]);
  const [gerando, setGerando] = useState("");
  const [erro, setErro] = useState("");
  useEffect(() => { api<Colab[]>("/colaboradores").then(setColabs).catch((e) => setErro((e as Error).message)); }, []);
  const cenario = { ...CENARIO_VAZIO, ...salvo.cenario };
  const de = (u: string) => (colabs ?? []).filter((c) => c.unidade === u);
  const itens = itensReplicaveis(cenario, de(salvo.unidade));
  const levar = itens.filter((i) => !semItem.includes(i));
  const mes = `${MESES[salvo.mes - 1].toLowerCase()} de ${salvo.ano}`;

  async function confirmar() {
    const tipo = (u: string) => unidades.find((x) => x.nome === u)?.tipo;
    const origem = cenario.origem ?? { unidade: salvo.unidade, nome: salvo.nome, ano: salvo.ano, mes: salvo.mes };
    const feitas: string[] = [], naPasta: string[] = [];
    setErro("");
    try {
      for (const u of destinos) {
        setGerando(u);
        const onde = { unidade: u, ano: salvo.ano, mes: salvo.mes };
        const aceita = (s: string) => tipo(u) === tipo(salvo.unidade) || de(u).some((c) => c.setor === s);
        const novo = { ...replicar(cenario, levar, de(salvo.unidade), CENARIO_VAZIO, de(u), aceita), origem };
        const esc = await api<Escala>("/escala/gerar", { corpo: { ...onde, cenario: novo } });
        await api("/simulacoes", { corpo: { ...onde, nome: `${u} — ${MESES[salvo.mes - 1]} de ${salvo.ano}`, cenario: novo, celulas: esc.celulas, resumo: resumoDe(esc) } });
        feitas.push(u);
        // Já deixa a réplica na Escala do mês da unidade, menos se houver alterações lá: essas não se perdem.
        if (temAlteracoes(u, salvo.ano, salvo.mes)) naPasta.push(u);
        else guardarRascunho(u, salvo.ano, salvo.mes, { cenario: novo, celulas: esc.celulas, aberta: true, intacta: true });
      }
      toast.success(`Cenário replicado para ${feitas.join(", ")}.`, { duration: 8000,
        description: naPasta.length ? `${naPasta.join(", ")} já tinha alterações na escala, que foram mantidas: abra a réplica pela pasta.` : undefined });
      pronto(feitas);
    } catch (e) {
      setErro(`${(e as Error).message}${feitas.length ? ` Já replicado: ${feitas.join(", ")}.` : ""}`);
      setDestinos(destinos.filter((u) => !feitas.includes(u)));  // tentar de novo não duplica as que deram certo
    } finally {
      setGerando("");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !gerando && fechar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Replicar “{salvo.nome}”</DialogTitle></DialogHeader>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {!colabs ? !erro && <p className="text-muted-foreground">Carregando…</p> : !itens.length ? (
          <Aviso>Este cenário não tem nada que sirva para outra unidade. Só vão jornada de 40h, contratações, mínimos e 12x36 de departamentos inteiros. Folgas da grade e remanejamentos são de pessoas de {salvo.unidade}.</Aviso>
        ) : <>
          <fieldset className="space-y-2" disabled={!!gerando}>
            <legend className="mb-2 font-medium">Para quais unidades?</legend>
            <div className="grid grid-cols-2 gap-2">
              {unidades.filter((u) => u.nome !== salvo.unidade).map((u) => (
                <label key={u.nome} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 hover:bg-muted/50">
                  <Checkbox checked={destinos.includes(u.nome)} onCheckedChange={(on) => setDestinos(on ? [...destinos, u.nome] : destinos.filter((x) => x !== u.nome))} />{u.nome}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={!!gerando}>
            <legend className="mb-2 font-medium">O que levar?</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {itens.map((i) => (
                <label key={i} className="flex cursor-pointer items-center gap-2">
                  <Checkbox checked={!semItem.includes(i)} onCheckedChange={(on) => setSemItem(on ? semItem.filter((x) => x !== i) : [...semItem, i])} />{ITENS_REPLICAR[i]}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-muted-foreground">Cada unidade recebe uma cópia na pasta dela, em {mes}, com as folgas montadas para a própria equipe. Mudar a cópia não altera a original.</p>
        </>}
        <DialogFooter>
          <Button variant="ghost" disabled={!!gerando} onClick={fechar}>{itens.length ? "Cancelar" : "Fechar"}</Button>
          {itens.length > 0 && <Button disabled={!!gerando || !destinos.length || !levar.length} onClick={confirmar}>
            {gerando ? <><Loader2 className="animate-spin" /> Montando {gerando}…</> : <><Copy /> Replicar</>}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
