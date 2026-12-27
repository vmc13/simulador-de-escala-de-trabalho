"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Store, Upload } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSelecao } from "@/components/shell";
import { Aviso } from "@/components/aviso";
import { Cabecalho } from "@/components/cabecalho";
import { DiasSemana } from "@/components/segmentado";
import { Pendencias } from "@/components/pendencias";
import { Escolha } from "@/components/escolha";
import { InfoTip } from "@/components/info-tip";
import { Minimos } from "@/components/minimos";
import { ModelosFolga } from "@/components/modelos-folga";
import { PorUnidade } from "@/components/por-unidade";
import { CamposProdutividade, decimal, lerProdutividade, type PorSetor } from "@/components/produtividade";
import { CamposRegras, diferencas, GRUPOS_PREFERENCIAS, GRUPOS_REGRAS, juntar, lerRegras, mudouDoPadrao } from "@/components/regra";
import { api, dataBR, plural, quandoFoi, type ModeloFolga, type Regras, type Unidade } from "@/lib/api";

type Config = {
  setores: string[];
  regras: Regras; regras_padrao: Regras;
  regras_loja: Record<string, Partial<Regras>>;  // só o que a unidade tem de diferente
  /** O que vale no padrão; `_geral` = só o que foi digitado; `_calculada` = pelos últimos 90 dias. */
  produtividade: PorSetor; produtividade_geral: PorSetor; produtividade_calculada: PorSetor;
  produtividade_loja: Record<string, PorSetor>; produtividade_calculada_loja: Record<string, PorSetor>;
  minimos_geral: Record<string, number[]>;
  minimos_loja: Record<string, Record<string, (number | null)[]>>;
  modelos_folga: ModeloFolga[];
};

const ABAS = [["dados", "Dados"], ["unidades", "Unidades"], ["regras", "Regras"], ["preferencias", "Preferências"], ["folgas", "Dias sem folga"], ["minimos", "Mínimo de pessoas"], ["produtividade", "Produtividade"]] as const;
/** O que é cada aba e onde vale o que se muda nela. */
const SOBRE: Record<(typeof ABAS)[number][0], { oque: string; alcance: string }> = {
  dados: { oque: "As planilhas que alimentam a escala. Baixe o modelo, preencha e importe.", alcance: "Vale para todas as unidades." },
  unidades: { oque: "Quais unidades aparecem nas telas e como cada uma é planejada.", alcance: "Cada linha vale só para a própria unidade." },
  regras: { oque: "Os limites que a escala precisa respeitar: folgas, domingos, horas e descanso. Os números iniciais vêm da lei.", alcance: "O padrão vale para todas as unidades e todos os meses. Cada unidade pode ter o próprio ajuste." },
  preferencias: { oque: "Como o sistema decide entre várias escalas que respeitam as regras: quantas pessoas pôr e em que dias evitar folga.", alcance: "O padrão vale para todas as unidades e todos os meses. Cada unidade pode ter o próprio ajuste." },
  folgas: { oque: "Dias da semana em que a unidade quer a equipe completa. Exemplo: ninguém folga na sexta e no sábado.", alcance: "Vale só para as unidades marcadas em cada modelo, em todos os meses." },
  minimos: { oque: "O menor número de pessoas que cada setor pode ter em cada dia da semana.", alcance: "O padrão vale para todas as unidades, menos as que têm configuração própria. Unidades do tipo “Só mínimos” não usam o padrão. Para um mês só, use o Cenário da escala." },
  produtividade: { oque: "Quanto movimento uma pessoa de cada setor atende por dia. Quanto maior o número, menos gente a escala pede.", alcance: "O padrão vale para todas as unidades e todos os meses. Cada unidade pode ter o próprio número." },
};
type Aba = (typeof ABAS)[number][0];
type Formulario = "regras" | "preferencias" | "produtividade";
const FORMS_REGRAS = [["regras", "Regras", GRUPOS_REGRAS], ["preferencias", "Preferências", GRUPOS_PREFERENCIAS]] as const;
const SEM = "-";  // valor do Select para "nenhum" (o Select não lida bem com "")

export default function PaginaConfiguracoes() {
  const { todasUnidades: unidades, status, recarregar } = useSelecao();  // inclui as inativas
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ocupado, setOcupado] = useState("");
  const [aba, setAba] = useState<Aba>("dados");
  // Formulários com alteração não salva e a versão de cada um (trocar a versão recarrega os campos).
  const [sujo, setSujo] = useState<Partial<Record<Formulario, boolean>>>({});
  const [versao, setVersao] = useState(0);
  useEffect(() => { api<Config>("/config").then(setCfg); }, [status?.cadastro.atualizado_em, status?.movimento_ate]);
  // A aba segue o endereço (#unidades).
  useEffect(() => {
    const ler = () => { const h = location.hash.slice(1); if (ABAS.some(([k]) => k === h)) setAba(h as Aba); };
    ler();
    addEventListener("hashchange", ler);
    return () => removeEventListener("hashchange", ler);
  }, []);
  const trocarAba = (a: Aba) => { setAba(a); history.replaceState(null, "", `#${a}`); };

  async function acao(nome: string, f: () => Promise<unknown>, ok: string) {
    setOcupado(nome);
    try {
      await f();
      toast.success(ok);
      recarregar();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setOcupado("");
    }
  }
  const salvar = async (form: Formulario, parcial: { regras?: Partial<Regras>; produtividade?: PorSetor }) => {
    if (await acao("config", async () => setCfg(await api<Config>("/config", { metodo: "PUT", corpo: parcial })), "Configuração salva")) {
      setSujo((s) => ({ ...s, [form]: false }));
      setVersao((v) => v + 1);
    }
  };
  const gravarLoja = (nome: string, corpo: object) => acao("config", async () => setCfg(await api<Config>("/config", { metodo: "PUT", corpo })), `${nome}: configuração salva`);
  const descartar = (form: Formulario) => { setSujo((s) => ({ ...s, [form]: false })); setVersao((v) => v + 1); };
  const marcar = (form: Formulario) => () => !sujo[form] && setSujo((s) => ({ ...s, [form]: true }));
  const editarUnidade = (u: Unidade, campos: Partial<Unidade>) => acao("unidade", () => api(`/unidades/${encodeURIComponent(u.nome)}`, { metodo: "PUT", corpo: campos }), `${u.nome} atualizada`);
  const abaForm = (["regras", "preferencias", "produtividade"] as string[]).includes(aba) ? aba as Formulario : null;

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <Cabecalho titulo="Configurações" sub="Equipe, regras e preferências das escalas." />

      <Tabs value={aba} onValueChange={(v) => trocarAba(v as Aba)}>
        <TabsList className="h-auto! max-w-full flex-wrap justify-start">
          {ABAS.map(([k, rot]) => (
            <TabsTrigger key={k} value={k}>
              {rot}
              {sujo[k as Formulario] && <span className="size-1.5 rounded-full bg-amber-500" aria-label="alterações não salvas" />}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="space-y-1 pt-1 text-sm">
          <p>{SOBRE[aba].oque}</p>
          <p className="flex items-start gap-1.5 text-muted-foreground"><Store className="mt-0.5 size-4 shrink-0" />{SOBRE[aba].alcance}</p>
        </div>

        {/* ---------------------------------------------------------- dados */}
        <TabsContent value="dados" className="space-y-4 pt-2">
          <Card size="sm">
            <CardContent className="grid gap-6 md:grid-cols-3">
              <section className="space-y-2">
                <h3 className="text-sm font-medium">1. Pessoas</h3>
                <p className="text-xs text-muted-foreground">{status?.cadastro.atualizado_em ? `${plural(status.cadastro.colaboradores, "pessoa", "pessoas")} · importadas ${quandoFoi(status.cadastro.atualizado_em)}` : "Nenhuma pessoa ainda. Comece por aqui."}</p>
                <BotaoArquivo rotulo="Importar pessoas" aceita=".xlsx,.csv" desabilitado={!!ocupado} modelo="/modelos/pessoas.csv"
                  formato="Colunas: nome, unidade, setor, turno. Opcionais: matricula, cargo, sexo (F/M), admissao, intervalo (minutos). A planilha substitui a lista atual: quem não estiver nela sai das próximas escalas. Turno com os 7 dias (Seg-dom 08:00-16:00) = o sistema escolhe as folgas."
                  enviar={(form) => acao("pessoas", () => api("/importar-pessoas", { form }), "Pessoas importadas")} />
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-medium">2. Movimento (opcional)</h3>
                <p className="text-xs text-muted-foreground">{status?.movimento_ate ? `Carregado até ${dataBR(status.movimento_ate)}` : "Sem movimento, a escala segue só o mínimo de pessoas."}</p>
                <BotaoArquivo rotulo="Importar movimento" aceita=".xlsx,.csv" desabilitado={!!ocupado} modelo="/modelos/movimento.csv"
                  formato="Colunas: data, unidade, quantidade e, opcional, valor. A quantidade é o que sua empresa conta por dia: pedidos, atendimentos, clientes. Dias já importados são substituídos."
                  enviar={(form) => acao("movimento", () => api("/importar-movimento", { form }), "Movimento importado")} />
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-medium">3. Escala atual (opcional)</h3>
                <p className="text-xs text-muted-foreground">Continua a contagem de folgas e domingos do mês anterior.</p>
                <BotaoArquivo rotulo="Importar escala" aceita=".xlsx" desabilitado={!!ocupado}
                  formato="Planilha .xlsx com uma linha de título: Colaborador, Local e uma coluna por data. F = folga, FER = fechado, vazio = trabalha. Vira a escala aprovada do mês."
                  enviar={(form) => acao("escala", async () => {
                    const r = await api<{ mes: number; ano: number; unidades: Record<string, number>; sem_cadastro: string[] }>("/importar-escala", { form });
                    toast.info(`Escala de ${String(r.mes).padStart(2, "0")}/${r.ano} virou a base do mês em ${plural(Object.keys(r.unidades).length, "unidade", "unidades")}.`
                      + (r.sem_cadastro.length ? ` Fora do cadastro: ${r.sem_cadastro.join(", ")}.` : ""), { duration: 10000 });
                  }, "Escala importada")} />
              </section>
            </CardContent>
          </Card>
          <Pendencias key={status?.cadastro.atualizado_em ?? ""} />
        </TabsContent>

        {/* ---------------------------------------------------------- unidades */}
        <TabsContent value="unidades" className="pt-2">
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-1 text-sm">Unidades
                <InfoTip>Vêm da planilha de pessoas. Uma unidade sem movimento próprio pode usar outra como referência (× fator) até ter histórico.</InfoTip>
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className="pr-3 font-medium whitespace-nowrap">Ativa <InfoTip>Desligada, a unidade some da escala, da previsão e do histórico. Os dados ficam guardados e voltam ao ligar. Uma unidade desligada ainda serve de referência de movimento para outra.</InfoTip></th><th className="py-1 pr-2 font-medium">Unidade</th><th className="pr-2 font-medium">Pessoas</th><th className="pr-2 font-medium">Planejar por <InfoTip>“Movimento” usa a previsão e os mínimos. “Só mínimos” serve para depósito, escritório e outras áreas que não dependem do movimento.</InfoTip></th>
                    <th className="pr-2 font-medium">Referência × fator</th><th className="pr-2 font-medium">Folga fixa <InfoTip>Dias em que todos da unidade folgam (ex.: escritório: sábado e domingo). Vale por cima do turno; os outros dias seguem o horário do turno.</InfoTip></th></tr>
                </thead>
                <tbody className="divide-y">
                  {unidades.map((u) => (
                    <tr key={u.nome}>
                      <td className="pr-3"><Switch aria-label={`${u.nome} ativa`} checked={u.ativa !== 0} disabled={ocupado === "unidade"}
                        onCheckedChange={(on) => acao("unidade", () => api(`/unidades/${encodeURIComponent(u.nome)}`, { metodo: "PUT", corpo: { ativa: on } }), on ? `${u.nome} ativada` : `${u.nome} desativada`)} /></td>
                      <td className={cn("py-2 pr-2 font-medium whitespace-nowrap", u.ativa === 0 && "text-muted-foreground")}>{u.nome}</td>
                      <td className="pr-2 tabular-nums">{u.colaboradores}</td>
                      <td className="pr-2"><Escolha rotulo="Planejar por" className="w-36" valor={u.tipo} aoMudar={(v) => editarUnidade(u, { tipo: v as Unidade["tipo"] })}
                        opcoes={[{ valor: "loja", rotulo: "Movimento" }, { valor: "outro", rotulo: "Só mínimos" }]} /></td>
                      <td className="pr-2">
                        {u.tem_movimento || u.tipo === "outro" ? <span className="text-xs text-muted-foreground">{u.tipo === "outro" ? "—" : "movimento próprio"}</span> : (
                          <div className="flex items-center gap-1.5">
                            <Escolha rotulo="Referência" className="w-36" valor={u.referencia ?? SEM} aoMudar={(v) => editarUnidade(u, { referencia: v === SEM ? null : v })}
                              opcoes={[{ valor: SEM, rotulo: "nenhuma" }, ...unidades.filter((x) => x.tem_movimento).map((x) => ({ valor: x.nome, rotulo: x.nome }))]} />
                            <span className="text-muted-foreground">×</span>
                            <Input type="number" step="0.05" aria-label="Fator" className="h-8 w-16" defaultValue={u.fator_referencia}
                              onBlur={(e) => +e.target.value !== u.fator_referencia && editarUnidade(u, { fator_referencia: +e.target.value })} />
                          </div>
                        )}
                      </td>
                      <td className="pr-2"><DiasSemana rotulo={`Folga fixa de ${u.nome}`} valor={u.folga_fixa ?? []} aoMudar={(v) => editarUnidade(u, { folga_fixa: v })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* A tela pode subir antes da API (deploy, ou API local não reiniciada): sem os campos novos, avisa em vez de quebrar. */}
        {cfg && !cfg.regras_loja && aba !== "dados" && aba !== "unidades" && <Aviso>A API ainda está na versão anterior. Reinicie a API (ou espere o deploy terminar) e recarregue a página.</Aviso>}
        {cfg?.regras_loja && <>
          {/* ---------------------------------------------------------- regras e preferências */}
          {FORMS_REGRAS.map(([form, titulo, grupos]) => (
            <TabsContent key={form} value={form} keepMounted className="space-y-4 pt-2">
              <Card size="sm">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <CardTitle className="text-base">{titulo}: padrão de todas as unidades</CardTitle>
                  {mudouDoPadrao(grupos, cfg.regras, cfg.regras_padrao) && (
                    <Button size="sm" variant="ghost" disabled={!!ocupado} onClick={() => salvar(form, { regras: juntar(grupos, cfg.regras, {}) })}>Voltar ao original</Button>
                  )}
                </CardHeader>
                <CardContent>
                  <form id={`form-${form}`} key={versao} onChange={marcar(form)} onSubmit={(e) => {
                    e.preventDefault();
                    salvar(form, { regras: juntar(grupos, cfg.regras, lerRegras(grupos, new FormData(e.currentTarget))) });
                  }}>
                    <CamposRegras grupos={grupos} valores={cfg.regras} referencia={cfg.regras_padrao} legal={cfg.regras_padrao} aoMudar={marcar(form)} />
                  </form>
                </CardContent>
              </Card>
              <PorUnidade unidades={unidades} diferencas={(n) => diferencas(grupos, cfg.regras_loja[n] ?? {}, cfg.regras)}
                campos={(n) => <CamposRegras grupos={grupos} valores={{ ...cfg.regras, ...cfg.regras_loja[n] }} referencia={cfg.regras} legal={cfg.regras_padrao} />}
                salvar={(n, f) => gravarLoja(n, { regras_loja: { [n]: juntar(grupos, cfg.regras_loja[n] ?? {}, f ? lerRegras(grupos, f) : {}) } })} />
            </TabsContent>
          ))}

          {/* ---------------------------------------------------------- dias sem folga */}
          <TabsContent value="folgas" className="pt-2">
            <ModelosFolga modelos={cfg.modelos_folga} unidades={unidades.filter((u) => u.tipo === "loja").map((u) => u.nome)} regras={cfg.regras}
              salvar={(modelos_folga) => acao("config", async () => setCfg(await api<Config>("/config", { metodo: "PUT", corpo: { modelos_folga } })), "Modelos salvos")} />
          </TabsContent>

          {/* ---------------------------------------------------------- mínimos */}
          <TabsContent value="minimos" className="pt-2">
            <Minimos geral={cfg.minimos_geral} porUnidade={cfg.minimos_loja} unidades={unidades}
              salvar={(corpo) => acao("config", async () => setCfg(await api<Config>("/config", { metodo: "PUT", corpo })), "Mínimos salvos")} />
          </TabsContent>

          {/* ---------------------------------------------------------- produtividade */}
          <TabsContent value="produtividade" keepMounted className="space-y-4 pt-2">
            <Card size="sm">
              <CardHeader><CardTitle className="text-base">Produtividade: padrão de todas as unidades</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">Setor sem número segue só o mínimo de pessoas. A sugestão usa os últimos 90 dias de movimento e a equipe atual.</p>
                <form id="form-produtividade" key={versao} onChange={marcar("produtividade")} onSubmit={(e) => {
                  e.preventDefault();
                  salvar("produtividade", { produtividade: lerProdutividade(cfg.setores, new FormData(e.currentTarget)) });
                }}>
                  <CamposProdutividade setores={cfg.setores} valores={cfg.produtividade_geral} historico={cfg.produtividade_calculada} />
                </form>
              </CardContent>
            </Card>
            <PorUnidade unidades={unidades.filter((u) => u.tipo === "loja")}
              diferencas={(n) => Object.entries(cfg.produtividade_loja[n] ?? {}).map(([s, v]) => ({ nome: s, valor: `${decimal(v)} por pessoa`, padrao: decimal(cfg.produtividade[s]) }))}
              campos={(n) => <CamposProdutividade setores={cfg.setores} valores={cfg.produtividade_loja[n] ?? {}} segue={cfg.produtividade} historico={cfg.produtividade_calculada_loja[n]} />}
              salvar={(n, f) => gravarLoja(n, { produtividade_loja: { [n]: f ? lerProdutividade(cfg.setores, f) : {} } })} />
          </TabsContent>
        </>}
      </Tabs>

      {abaForm && sujo[abaForm] && (
        <div className="fixed inset-x-0 bottom-14 z-40 border-t bg-background/95 md:bottom-0 backdrop-blur md:left-56">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5 md:px-6">
            <span className="flex items-center gap-2 text-sm"><span className="size-2 rounded-full bg-amber-500" />Alterações não salvas</span>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => descartar(abaForm)}>Descartar</Button>
            <Button size="sm" type="submit" form={`form-${abaForm}`} disabled={!!ocupado}>Salvar</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Botão de envio de arquivo, com o formato esperado no (i). */
function BotaoArquivo({ rotulo, aceita, formato, modelo, desabilitado, enviar }: {
  rotulo: string; aceita: string; formato: string; modelo?: string; desabilitado?: boolean; enviar: (form: FormData) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-1">
      <input ref={ref} type="file" accept={aceita} className="hidden" onChange={(e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const form = new FormData();
        form.append("arquivo", f);
        enviar(form);
        e.target.value = "";
      }} />
      <Button size="sm" variant="outline" disabled={desabilitado} onClick={() => ref.current?.click()}><Upload /> {rotulo}</Button>
      <InfoTip>{formato}</InfoTip>
      {modelo && <a href={modelo} download className="flex items-center gap-1 text-xs text-primary hover:underline"><Download className="size-3.5" /> Baixar modelo</a>}
    </div>
  );
}
