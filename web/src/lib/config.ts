import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useSelecao } from "@/components/shell";
import type { PorSetor } from "@/components/produtividade";
import { api, type ModeloFolga, type Regras, type TurnoDia } from "@/lib/api";

export type Config = {
  setores: string[];
  regras: Regras; regras_padrao: Regras;
  regras_loja: Record<string, Partial<Regras>>;  // só o que a unidade tem de diferente
  /** O que vale no padrão; `_geral` = só o que foi digitado; `_calculada` = pelos últimos 90 dias. */
  produtividade: PorSetor; produtividade_geral: PorSetor; produtividade_calculada: PorSetor;
  produtividade_loja: Record<string, PorSetor>; produtividade_calculada_loja: Record<string, PorSetor>;
  minimos_geral: Record<string, number[]>;
  minimos_loja: Record<string, Record<string, (number | null)[]>>;
  turnos_dia_geral: TurnoDia[];
  turnos_dia_loja: Record<string, TurnoDia[]>;  // só as unidades que têm os próprios
  minimos_turno: Record<string, { geral: Record<string, number[]>; loja: Record<string, Record<string, (number | null)[]>> }>;  // por id do turno
  modelos_folga: ModeloFolga[];
};

/** Roda uma ação mostrando o resultado e recarrega o que o menu usa. Devolve se deu certo. */
export function useAcao() {
  const { recarregar } = useSelecao();
  const [ocupado, setOcupado] = useState(false);
  const rodar = async (f: () => Promise<unknown>, ok?: string) => {
    setOcupado(true);
    try {
      await f();
      if (ok) toast.success(ok);
      recarregar();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  };
  return { ocupado, rodar };
}

/** As regras da empresa, usadas por todas as páginas de regras. Sem `cfg` e com `erro`: mostrar <Falha>. */
export function useConfig() {
  const { ocupado, rodar } = useAcao();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => api<Config>("/config").then((c) => { setCfg(c); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler]);
  const gravar = (corpo: object, ok: string) => rodar(async () => setCfg(await api<Config>("/config", { metodo: "PUT", corpo })), ok);
  return { cfg, erro, ler, ocupado, gravar };
}
