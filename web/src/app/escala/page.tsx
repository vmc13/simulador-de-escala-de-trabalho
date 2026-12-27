"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarHeart, CalendarX2, Check, ChevronDown, ChevronRight, CircleAlert, Copy, Download, FolderOpen, History, Info, Plus, RefreshCw, Save, Search,
  Printer, SlidersHorizontal, Star, Trash2, TreePalm, Undo2, X,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSelecao } from "@/components/shell";
import { Aviso } from "@/components/aviso";
import { Carregando, Vazio } from "@/components/blocos";
import { Cabecalho } from "@/components/cabecalho";
import { Escolha } from "@/components/escolha";
import { padrao12x36, Seletor12x36 } from "@/components/escala-12x36";
import { SeletorExpediente, type Expediente } from "@/components/expediente";
import { EscalaDia, EscalaPessoa } from "@/components/escala-celular";
import { HistoricoEscala } from "@/components/historico-escala";
import { InfoTip } from "@/components/info-tip";
import { resumoModelo } from "@/components/modelos-folga";
import { faixaDias, Segmentado } from "@/components/segmentado";
import { contarCenario, resumoDe, salvoEm } from "@/lib/cenarios";
import { useCelular } from "@/lib/celular";
import { EDITAVEIS, ESTADO, piorDia, problemasPorCelula, setoresDe, type Destaque } from "@/lib/grade";
import { guardarRascunho, lerRascunho } from "@/lib/rascunho";
import { COMO_RESOLVER } from "@/lib/regras";
import { api, CENARIO_VAZIO, dataBR, DIAS, JORNADA_40H_DESDE, MESES, num, plural, textoMinimo, type Cenario, type Escala, type Pessoa, type Problema } from "@/lib/api";

type Colab = { id: string; nome: string; unidade: string; setor: string };

const horaDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const somaDeficit = (esc: Escala, k: "abaixo_do_minimo" | "abaixo_da_demanda") => Object.values(esc.deficit).reduce((s, d) => s + d[k], 0);

/** Já abriu a escala desde que a página carregou? O pop-up de alterações pendentes só aparece ao entrar ou recarregar. */
let abriuNestaCarga = false;

export default function PaginaEscala() {
  const { unidade, ano, mes, unidades, usuario } = useSelecao();
  const router = useRouter();
  const [cenario, setCenario] = useState<Cenario>(CENARIO_VAZIO);
  const [esc, setEsc] = useState<Escala | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [painel, setPainel] = useState<"" | "salvar" | "retomar" | "cenario" | "problemas" | "ausencias" | "historico">("");
  const [destaque, setDestaque] = useState<Destaque>(null);
  // No celular a grade do mês não cabe: por padrão mostra um dia ou uma pessoa por vez.
  const celular = useCelular();
  const [vista, setVista] = useState<"dia" | "pessoa" | "grade">("dia");
  const [dia, setDia] = useState(`${ano}-${String(mes).padStart(2, "0")}-01`);
  // Escala aprovada do mês = simulação marcada como base (emenda o mês seguinte).
  const [aprovada, setAprovada] = useState<{ nome: string; criada_em: string; por?: string | null } | null>(null);
  const lerAprovada = useCallback(() => api<typeof aprovada>(`/escala/aprovada?unidade=${encodeURIComponent(unidade)}&ano=${ano}&mes=${mes}`)
    .then(setAprovada).catch(() => setAprovada(null)), [unidade, ano, mes]);
  useEffect(() => { lerAprovada(); }, [lerAprovada]);

  // O que o usuário mudou fica guardado por unidade e mês: trocar de mês ou de unidade e voltar não perde nada.
  const [rascunhoEm, setRascunhoEm] = useState("");  // quando o rascunho foi guardado; vazio = nada fora do que está salvo
  const [salvoAqui, setSalvoAqui] = useState(false);  // a tela mostra um cenário salvo, sem mudanças
  const montada = useRef(true);
  useEffect(() => { montada.current = true; return () => { montada.current = false; }; }, []);
  // Aberta de Cenários salvos: mostra como foi salva, até o usuário mandar gerar de novo.
  const aberta = useRef(false);
  const guardar = useCallback((c: Cenario, celulas?: Escala["celulas"]) => {
    const tem = aberta.current || contarCenario(c) > 0 || Object.keys(c.travados).length > 0;
    if (!guardarRascunho(unidade, ano, mes, tem ? { cenario: c, celulas, aberta: aberta.current } : null)) toast.error("O navegador não guardou as alterações. Use Salvar em Cenários para não perder.");
    setRascunhoEm(tem ? new Date().toISOString() : "");
    setSalvoAqui(false);
  }, [unidade, ano, mes]);

  const gerar = useCallback(async (c: Cenario, registrar = false) => {
    aberta.current = false;
    guardar(c);  // se sair antes de terminar, a volta gera de novo com o mesmo cenário
    setCarregando(true);
    setErro("");
    try {
      const r = await api<Escala>("/escala/gerar", { corpo: { unidade, ano, mes, cenario: c, registrar } });
      if (!montada.current) return;
      setEsc(r);
      guardar(c, r.celulas);
      if (r.mensagem) toast.warning(r.mensagem);
      return true;
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }, [unidade, ano, mes, guardar]);

  // A página remonta a cada troca de unidade, mês ou ano (Shell), então basta gerar na montagem.
  useEffect(() => {
    const r = lerRascunho(unidade, ano, mes);
    /* eslint-disable react-hooks/set-state-in-effect -- busca a escala na montagem */
    if (r) setCenario(r.cenario);
    if (r && !r.intacta && !abriuNestaCarga) setPainel("retomar");
    abriuNestaCarga = true;
    if (!r?.celulas) { gerar(r?.cenario ?? CENARIO_VAZIO); return; }
    aberta.current = !!r.aberta;
    setRascunhoEm(r.intacta ? "" : r.em ?? new Date().toISOString());
    setSalvoAqui(!!r.intacta);
    setCarregando(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    api<Escala>("/escala/validar", { corpo: { unidade, ano, mes, cenario: r.cenario, celulas: r.celulas } }).then((e) => {
      if (!montada.current) return;
      if (e.desatualizada && r.aberta) toast.warning("Férias, expediente ou quadro mudaram depois que esta escala foi salva. Gere de novo para atualizar.", { duration: 10000 });
      if (e.desatualizada && !r.aberta) {
        toast.info("Férias, expediente ou quadro mudaram: a escala foi refeita com as suas edições.");
        gerar(r.cenario);
      } else { setEsc(e); setCarregando(false); }
    }).catch(() => { if (montada.current) gerar(r.cenario); });
  }, [gerar, unidade, ano, mes]);

  async function validar(celulas: Escala["celulas"], c: Cenario) {
    try {
      setEsc(await api<Escala>("/escala/validar", { corpo: { unidade, ano, mes, cenario: c, celulas } }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  function editar(p: Pessoa, data: string, novo: string) {
    if (!esc || esc.celulas[p.id][data] === novo) return;
    const celulas = { ...esc.celulas, [p.id]: { ...esc.celulas[p.id], [data]: novo } };
    const c = { ...cenario, travados: { ...cenario.travados, [p.id]: { ...cenario.travados[p.id], [data]: novo } } };
    setCenario(c);
    setEsc({ ...esc, celulas });
    guardar(c, celulas);
    validar(celulas, c);
  }

  async function aplicar(c: Cenario, salvar = false) {
    setCenario(c);
    setPainel("");
    if (await gerar(c, true) && salvar) setPainel("salvar");
  }

  // Leva a grade até a célula (ou à pessoa) de um problema e a destaca.
  function mostrar(d: Destaque) {
    setDestaque(d);
    setPainel("");
    if (vista === "dia") setVista("pessoa");
    const p = esc?.pessoas.find((x) => x.nome === d?.pessoa);
    if (p) setTimeout(() => document.getElementById(d?.data ? `cel-${p.id}-${d.data}` : `pes-${p.id}`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }), 250);
  }

  const podeSalvar = !!usuario && usuario.papel !== "gestora";
  const descartar = () => aplicar(CENARIO_VAZIO);
  function irAoSetor(setor: string) {
    if (celular && esc) { setVista("dia"); setDia(piorDia(esc, setor)); }
    setTimeout(() => document.getElementById(`setor-${setor}`)?.scrollIntoView({ block: celular ? "start" : "center", behavior: "smooth" }), 100);
  }

  function imprimir() {
    setVista("grade");  // no papel sai sempre a grade
    setTimeout(() => window.print(), 200);
  }

  const edicoes = Object.values(cenario.travados).reduce((n, d) => n + Object.keys(d).length, 0);
  const titulo = `${unidade} — ${MESES[mes - 1]} de ${ano}`;
  const nCenario = contarCenario(cenario);
  const n12x36 = esc?.pessoas.filter((p) => p.turno.regime === "12x36").length ?? 0;
  const modelo = !n12x36 ? "modelo 5x2" : n12x36 === esc?.pessoas.length ? "modelo 12x36" : `5x2 e 12x36 (${plural(n12x36, "pessoa", "pessoas")})`;

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 print:space-y-1">
      <Cabecalho
        titulo="Escala do mês"
        info={<InfoTip>Clique numa célula para alternar entre Trabalha, Folga e Convocado. Com o mouse sobre a célula (ou com ela selecionada), as teclas T, F e C trocam direto. O que você muda é salvo sozinho neste navegador, só para você, e continua aqui se você sair ou recarregar. Salvar em Cenários registra a escala no sistema, com o seu nome, para os outros verem.</InfoTip>}
        sub={<span className="flex flex-wrap items-center gap-2">{titulo} · {modelo}
          {aprovada
            ? <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800" title={`“${aprovada.nome}”, aprovada em ${salvoEm(aprovada.criada_em)}`}><Star /> Aprovada{aprovada.por && ` por ${aprovada.por}`} em {dataBR(aprovada.criada_em.slice(0, 10))}</Badge>
            : <Badge variant="outline" className="text-muted-foreground" title="Nenhuma escala deste mês foi aprovada ainda.">Ainda não aprovada</Badge>}
          {cenario.origem && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-900" title={`A escala original foi montada em ${cenario.origem.unidade}: “${cenario.origem.nome}”. O que você mudar aqui não altera a original.`}><Copy /> Réplica de {cenario.origem.unidade}</Badge>}
          {salvoAqui && <Badge variant="outline" title="Igual ao que está em Cenários salvos."><FolderOpen /> Salva em Cenários</Badge>}
          {esc?.modelo_folga && <Badge variant="outline" title={`Modelo “${esc.modelo_folga.nome}” (Configurações → Dias sem folga)`}>Sem folga · {resumoModelo(esc.modelo_folga)}</Badge>}
        </span>}
        extra={
          <Button variant="outline" onClick={() => setPainel("cenario")}>
            <SlidersHorizontal /> Cenário {nCenario > 0 && <Badge variant="secondary" className="ml-0.5 h-4 px-1.5">{nCenario}</Badge>}
          </Button>
        }
        acao={<>
          {podeSalvar && <Button variant="outline" disabled={!esc} onClick={() => setPainel("salvar")}><Save /> Salvar em Cenários</Button>}
          <Button onClick={() => gerar(cenario, true)} disabled={carregando}>
            <RefreshCw className={cn(carregando && "animate-spin")} /> {edicoes ? "Gerar mantendo edições" : "Gerar escala"}
          </Button>
        </>}
        menu={[
          { rotulo: "Cenários salvos", icone: FolderOpen, aoClicar: () => router.push("/cenarios") },
          { rotulo: "Quem fez o quê nesta escala", icone: History, aoClicar: () => setPainel("historico") },
          { rotulo: "Férias, afastamentos e pedidos", icone: TreePalm, aoClicar: () => setPainel("ausencias") },
          { rotulo: "Exportar para Excel", icone: Download, aoClicar: () => esc && exportar(esc, titulo), desabilitado: !esc },
          { rotulo: "Imprimir", icone: Printer, aoClicar: imprimir, desabilitado: !esc },
          { rotulo: edicoes ? `Descartar ${plural(edicoes, "edição", "edições")}` : "Descartar edições", icone: Undo2, desabilitado: !edicoes,
            perigo: true, separar: true, aoClicar: () => aplicar({ ...cenario, travados: {} }) },
        ]}
      />

      {!salvoAqui && <SalvoSozinho em={rascunhoEm} podeSalvar={podeSalvar} pronto={!!esc && !carregando} descartar={descartar} />}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {esc && <div className="print:hidden"><Aviso itens={esc.avisos} /></div>}

      {esc && <div className="print:hidden"><Indicadores esc={esc} abrirProblemas={() => setPainel("problemas")} irAoSetor={irAoSetor} /></div>}

      {esc ? (
        <div className="relative">
          {celular && (
            <Segmentado rotulo="Como ver a escala" className="mb-3 flex w-full print:hidden [&>button]:h-9 [&>button]:flex-1 [&>button]:justify-center" valor={vista} aoMudar={setVista}
              opcoes={[{ valor: "dia", rotulo: "Por dia" }, { valor: "pessoa", rotulo: "Por pessoa" }, { valor: "grade", rotulo: "Mês inteiro" }]} />
          )}
          {!celular || vista === "grade" ? <Grade esc={esc} editar={editar} destaque={destaque} />
            : vista === "dia" ? <EscalaDia esc={esc} dia={dia} mudarDia={setDia} editar={editar} />
            : <EscalaPessoa key={destaque?.pessoa} esc={esc} destaque={destaque} editar={editar} />}
          {carregando && <Carregando sobreposto texto="Montando a escala…" />}
        </div>
      ) : carregando ? <Carregando esqueleto texto="Montando a escala…" /> : !erro && <Vazio texto="Sem escala para este mês." />}

      <PainelCenario aberto={painel === "cenario"} fechar={() => setPainel("")} cenario={cenario} esc={esc} unidade={unidade} ano={ano} mes={mes}
        unidades={unidades.map((u) => u.nome)} aplicar={aplicar} podeSalvar={podeSalvar} />
      {esc && <Problemas aberto={painel === "problemas"} fechar={() => setPainel("")} esc={esc} mostrar={mostrar} />}
      {esc && <SalvarDialog key={titulo} aberto={painel === "salvar"} fechar={() => { setPainel(""); lerAprovada(); }} esc={esc}
        salvo={() => { aberta.current = true; guardarRascunho(unidade, ano, mes, { cenario, celulas: esc.celulas, aberta: true, intacta: true }); setRascunhoEm(""); setSalvoAqui(true); }} cenario={cenario} unidade={unidade} ano={ano} mes={mes} titulo={titulo} />}
      {painel === "retomar" && <Retomar titulo={titulo} em={rascunhoEm} podeSalvar={podeSalvar} pronto={!!esc && !carregando}
        continuar={() => setPainel("")} salvar={() => setPainel("salvar")} descartar={descartar} />}
      {painel === "historico" && <HistoricoEscala unidade={unidade} ano={ano} mes={mes} fechar={() => setPainel("")} />}
      <Ausencias aberto={painel === "ausencias"} fechar={() => setPainel("")} unidade={unidade} ano={ano} mes={mes} mudou={() => gerar(cenario)} />
    </div>
  );
}

type AcoesRascunho = { em: string; podeSalvar: boolean; pronto: boolean; salvar: () => void; descartar: () => void };

/** Faixa que diz, sempre, se o que o usuário mudou está salvo e onde. `em` vazio = nada mudado ainda. */
function SalvoSozinho({ em, podeSalvar, pronto, descartar }: Omit<AcoesRascunho, "salvar">) {
  const [confirmar, setConfirmar] = useState(false);
  if (!em) return <p className="flex items-center gap-1.5 text-xs text-muted-foreground print:hidden"><Check className="size-3.5" /> Salvamento automático ligado: o que você mudar aqui fica salvo sozinho.</p>;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950 print:hidden">
      <Check className="size-4 shrink-0 text-emerald-700" />
      <p className="flex-1 md:min-w-60"><b className="font-semibold">Alterações salvas <span className="max-md:hidden">automaticamente</span> às {horaDe(em)}.</b> <span className="md:hidden">Só você vê.</span><span className="max-md:hidden">Pode sair ou recarregar a página: elas continuam aqui, neste navegador, só para você.
        {podeSalvar && " Para a equipe ver, use Salvar em Cenários."}</span></p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" className={cn(confirmar && "text-destructive")} disabled={!pronto} onBlur={() => setConfirmar(false)}
          onClick={() => { if (confirmar) descartar(); setConfirmar(!confirmar); }}><Undo2 /> {confirmar ? "Confirmar: apagar alterações" : "Descartar"}</Button>
      </div>
    </div>
  );
}

/** Ao entrar ou recarregar com alterações que não foram para Cenários: salvar, continuar ou recomeçar. */
function Retomar({ titulo, em, podeSalvar, pronto, salvar, descartar, continuar }: AcoesRascunho & { titulo: string; continuar: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && continuar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{podeSalvar ? "Você tem alterações não salvas em Cenários" : "Suas alterações continuam aqui"}</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>Nada se perdeu: o que você mudou em <b className="font-medium text-foreground">{titulo}</b> foi salvo automaticamente{em && ` em ${dataBR(new Date(em).toLocaleDateString("sv"))} às ${horaDe(em)}`}.</p>
          <p>{podeSalvar ? "Por enquanto só você vê. Salve em Cenários para registrar com o seu nome, ou continue editando e salve depois." : "Só você vê estas alterações."}</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" className="text-destructive sm:mr-auto" disabled={!pronto} onClick={() => (confirmar ? descartar() : setConfirmar(true))}>{confirmar ? "Confirmar: apagar" : "Descartar"}</Button>
          <Button variant={podeSalvar ? "outline" : "default"} onClick={continuar}>Continuar editando</Button>
          {podeSalvar && <Button disabled={!pronto} onClick={salvar}><Save /> Salvar em Cenários</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Indicadores({ esc, abrirProblemas, irAoSetor }: { esc: Escala; abrirProblemas: () => void; irAoSetor: (setor: string) => void }) {
  const erros = esc.problemas.filter((p) => p.nivel === "erro").length;
  const avisos = esc.problemas.length - erros;
  const deficitMin = somaDeficit(esc, "abaixo_do_minimo");
  const deficitDem = somaDeficit(esc, "abaixo_da_demanda");
  const mes = esc.dias.filter((d) => d.no_mes);
  const pedidos = mes.reduce((s, d) => s + (d.pedidos ?? 0), 0);
  // Setor com o pior déficit (primeiro o mínimo, depois a demanda), para rolar até ele.
  const pior = Object.entries(esc.deficit).sort(([, a], [, b]) => b.abaixo_do_minimo - a.abaixo_do_minimo || b.abaixo_da_demanda - a.abaixo_da_demanda)[0];
  const verPior = pior && (pior[1].abaixo_do_minimo || pior[1].abaixo_da_demanda)
    ? () => irAoSetor(pior[0]) : undefined;
  const itens = [
    { rotulo: "Pessoas", valor: esc.pessoas.length, sub: `${esc.pessoas.filter((p) => p.origem !== "cadastro").length} do cenário` },
    { rotulo: "Movimento previsto", valor: mes.some((d) => d.pedidos != null) ? num(pedidos) : "—", sub: `${plural(mes.filter((d) => d.nivel === "Pico").length, "dia", "dias")} de pico` },
    { rotulo: "Irregularidades", valor: erros, sub: `${plural(avisos, "aviso", "avisos")} para conferir`, ruim: erros > 0, alerta: true, aoClicar: esc.problemas.length ? abrirProblemas : undefined },
    ...(esc.custos ? [{ rotulo: "Pagas em dobro", valor: esc.custos.convocacoes + esc.custos.feriados_trabalhados,
      sub: `${esc.custos.feriados_trabalhados} em feriado · ${esc.custos.horas_noturnas}h noturnas`,
      dica: "Pessoa-dias de convocação ou feriado trabalhado: pagos em dobro, salvo folga compensatória. Horas noturnas (22h–5h) têm adicional. O valor em R$ depende da folha." }] : []),
    { rotulo: "Faltam no pior dia", valor: deficitMin, sub: `abaixo do mínimo · ${deficitDem} da demanda`, ruim: deficitMin > 0, alerta: true, aoClicar: verPior },
  ];
  return (
    // Celular: o que pede atenção em cima, em dois quadros; o resto numa linha de três, sem detalhe.
    <div className="grid grid-cols-6 gap-2 md:grid-cols-2 lg:grid-cols-5">
      {itens.map((i) => {
        const lugar = "alerta" in i ? "max-md:order-first max-md:col-span-3" : "max-md:col-span-2";
        const conteudo = <>
          <div className="flex items-center justify-between text-xs text-muted-foreground"><span className="flex items-center gap-1 max-md:leading-tight">{i.rotulo}{"dica" in i && i.dica && <InfoTip>{i.dica}</InfoTip>}</span>{i.aoClicar && <ChevronRight className="size-3.5" />}</div>
          <div className={cn("text-xl font-semibold tabular-nums leading-tight", i.ruim && "text-red-700")}>{i.valor}</div>
          <div className={cn("text-xs text-muted-foreground md:truncate", !("alerta" in i) && "max-md:hidden")}>{i.sub}</div>
        </>;
        return i.aoClicar ? (
          <button key={i.rotulo} type="button" onClick={i.aoClicar} className={cn(lugar, "rounded-xl bg-card px-3 py-2 text-left ring-1 ring-foreground/10 transition-colors hover:bg-muted/60")}>{conteudo}</button>
        ) : <div key={i.rotulo} className={cn(lugar, "rounded-xl bg-card px-3 py-2 ring-1 ring-foreground/10")}>{conteudo}</div>;
      })}
    </div>
  );
}

// ------------------------------------------------------------------ grade
function Legenda() {
  const amostra = (e: string) => <span className={cn("inline-flex h-4 w-6 items-center justify-center rounded-sm", ESTADO[e].classe)}>{ESTADO[e].rotulo}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-2 text-xs text-muted-foreground print:px-1 print:py-1 print:text-[9px]">
      <span className="flex items-center gap-1.5">{amostra("F")}Folga</span>
      <span className="flex items-center gap-1.5">{amostra("C")}Convocado</span>
      <span className="flex items-center gap-1.5">{amostra("X")}Férias</span>
      <span className="flex items-center gap-1.5"><span className="h-4 w-6 rounded-sm bg-violet-200" />Feriado</span>
      <span className="flex items-center gap-1.5">{amostra("L")}Sem expediente</span>
      <Popover>
        <PopoverTrigger render={<button type="button" className="flex items-center gap-1 rounded px-1 hover:text-foreground print:hidden"><Info className="size-3.5" />Legenda</button>} />
        <PopoverContent align="start" className="w-72 space-y-1.5 text-xs">
          <div className="flex items-center gap-2">{amostra("O")}Em outra unidade (remanejamento)</div>
          <div className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm bg-orange-100" />Dia de pico</div>
          <div className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm bg-muted" />Fim de semana</div>
          <div className="flex items-center gap-2"><span className="flex w-6 justify-center"><span className="size-2 rounded-full bg-marca-escura" /></span>Feriado, ponto facultativo ou data comercial</div>
          <div className="flex items-center gap-2"><span className="flex w-6 justify-center"><span className="size-2.5 rounded-sm ring-2 ring-red-500" /></span>Irregularidade (passe o mouse)</div>
          <div className="flex items-center gap-2"><span className="h-2 w-6 rounded-sm bg-gradient-to-r from-orange-100 to-orange-500" />Movimento previsto (mais escuro = mais forte)</div>
          <div className="border-t pt-1.5">Na linha do setor: <b className="text-emerald-700">verde</b> coberto, <b className="text-amber-700">âmbar</b> abaixo da demanda, <b className="text-red-700">vermelho</b> abaixo do mínimo.</div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function Grade({ esc, editar, destaque }: { esc: Escala; editar: (p: Pessoa, d: string, novo: string) => void; destaque: Destaque }) {
  const dias = esc.dias.filter((d) => d.no_mes);
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());
  const setores = useMemo(() => setoresDe(esc), [esc]);
  const probs = useMemo(() => problemasPorCelula(esc), [esc]);
  // Faixa de calor: do dia mais fraco (claro) ao mais forte (escuro) do mês.
  const volumes = dias.filter((d) => !d.fechado && d.pedidos != null).map((d) => d.pedidos!);
  const [minPed, maxPed] = [Math.min(...volumes), Math.max(...volumes)];
  const calor = (v: number) => 0.12 + 0.83 * (maxPed > minPed ? (v - minPed) / (maxPed - minPed) : 0.5);
  const temDemanda = dias.some((d) => d.pedidos != null);
  const fundoDia = (d: (typeof dias)[number]) => d.fechado ? "bg-red-100" : d.feriado ? "bg-violet-100" : d.nivel === "Pico" ? "bg-orange-50" : d.dsem >= 5 ? "bg-muted/60" : "";
  const setorDestacado = esc.pessoas.find((p) => p.nome === destaque?.pessoa)?.setor;
  const alternar = (s: string) => setRecolhidos((r) => { const n = new Set(r); if (n.has(s)) n.delete(s); else n.add(s); return n; });

  return (
    <Card className="gap-0 overflow-hidden py-0 print:overflow-visible print:rounded-none print:ring-0">
      <Legenda />
      <div className="max-h-[70vh] overflow-auto print:max-h-none print:overflow-visible">
        <table className="w-full border-separate border-spacing-0 text-xs print:table-fixed print:text-[10px]">
          <thead className="sticky top-0 z-20 bg-background print:static">
            <tr>
              <th className="sticky left-0 z-30 w-28 min-w-28 border-b bg-background px-2 py-1.5 md:w-56 md:min-w-56 md:px-3 print:w-48! print:min-w-0! print:px-1! text-left font-medium">Colaborador</th>
              {dias.map((d) => (
                <th key={d.data} title={[d.data_especial, d.fechado && "Sem expediente"].filter(Boolean).join(" · ") || undefined} className={cn("min-w-9 border-b border-l px-0 py-1 text-center font-normal print:min-w-0 print:py-0", fundoDia(d))}>
                  <div className="font-semibold tabular-nums">{d.data.slice(8)}</div>
                  <div className="text-[10px] text-muted-foreground print:text-[8px]">{DIAS[d.dsem]}</div>
                  <div className="h-2 print:h-1.5">{d.data_especial && <span className="mx-auto block size-1.5 rounded-full bg-marca-escura" />}</div>
                </th>
              ))}
              <th className="w-14 min-w-14 bg-background z-30 md:sticky md:right-12 print:static! border-b border-l px-2 text-right font-medium print:w-9 print:min-w-0 print:px-1">Folgas</th>
              <th className="w-12 min-w-12 bg-background z-30 md:sticky md:right-0 print:static! border-b px-2 text-right font-medium print:w-9 print:min-w-0 print:px-1">Horas</th>
            </tr>
            {temDemanda && (
              <tr>
                <th className="sticky left-0 z-30 border-b bg-background px-2 text-left text-[10px] md:px-3 print:px-1! print:text-[8px] font-normal text-muted-foreground">Movimento previsto</th>
                {dias.map((d) => (
                  <th key={d.data} className="border-b border-l p-0.5"
                    title={d.fechado ? "Sem expediente" : `${dataBR(d.data)}: movimento previsto ${num(d.pedidos)}${d.real != null ? ` · real ${num(d.real)}` : ""}`}>
                    <div className={cn("h-2 rounded-sm print:h-1", d.fechado && "bg-red-200")}
                      style={d.fechado || d.pedidos == null ? undefined : { backgroundColor: `rgb(234 88 12 / ${calor(d.pedidos)})` }} />
                  </th>
                ))}
                <th colSpan={2} className="md:sticky md:right-0 print:static! z-30 border-b border-l bg-background" />
              </tr>
            )}
          </thead>
          <tbody>
            {setores.map((setor) => {
              const ps = esc.pessoas.filter((p) => p.setor === setor);
              const cob = esc.cobertura[setor] ?? {};
              const def = esc.deficit[setor];
              const recolhido = recolhidos.has(setor) && setorDestacado !== setor;
              const minimo = textoMinimo(esc.minimo[setor]);
              return [
                <tr key={`h-${setor}`} id={`setor-${setor}`} className="scroll-mt-24 print:break-inside-avoid print:break-after-avoid">
                  <td className="sticky left-0 z-10 border-b bg-muted p-0">
                    <button type="button" onClick={() => alternar(setor)} aria-expanded={!recolhido} title={minimo ? `Mínimo ${minimo} por dia` : undefined}
                      className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left font-semibold md:px-3 print:px-1! print:py-0">
                      <ChevronRight className={cn("size-3.5 transition-transform print:hidden", !recolhido && "rotate-90")} />
                      {setor} <span className="font-normal text-muted-foreground max-md:hidden">· {plural(ps.length, "pessoa", "pessoas")}</span>
                      {def && (def.abaixo_do_minimo > 0 || def.abaixo_da_demanda > 0) && (
                        <span className={cn("ml-1 size-2 rounded-full print:hidden", def.abaixo_do_minimo > 0 ? "bg-red-500" : "bg-amber-500")}
                          title={def.abaixo_do_minimo > 0 ? `Abaixo do mínimo em ${plural(def.dias_abaixo_do_minimo, "dia", "dias")}` : "Abaixo da demanda em algum dia"} />
                      )}
                    </button>
                  </td>
                  <td colSpan={dias.length + 2} className="border-b bg-muted" />
                </tr>,
                ...(recolhido ? [] : ps.map((p) => {
                  const r = esc.resumo[p.id];
                  const geral = probs.get(`${p.nome}|`);
                  const semDomingo = r && r.domingos > 0 && r.domingos_folga === 0;
                  const pessoaDestacada = destaque?.pessoa === p.nome && !destaque.data;
                  return (
                    <tr key={p.id} id={`pes-${p.id}`} className="group print:break-inside-avoid">
                      <td className={cn("sticky left-0 z-10 max-w-28 border-b bg-background px-2 py-1 group-hover:bg-muted md:max-w-none md:px-3 print:px-1! print:py-0", pessoaDestacada && "bg-sky-100")}>
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium print:whitespace-normal"
                            title={[`${p.cargo ?? ""} · turno ${p.turno.nome}`, r && `Domingos de folga: ${r.domingos_folga}/${r.domingos}`, r && `Feriados trabalhados: ${r.feriados_trabalhados}`,
                              p.sexo == null && "Sexo não informado: segue a regra de domingo das mulheres"].filter(Boolean).join("\n")}>{p.nome}</span>
                          {p.turno.regime && <span title={`Turno ${p.turno.nome}`} className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground print:text-[8px]">{p.turno.regime}</span>}
                          {semDomingo && <span className="print:hidden" title={`Nenhum domingo de folga no mês (0/${r.domingos})`}><CalendarX2 className="size-3.5 text-red-600" /></span>}
                          {geral && <span className="print:hidden" title={geral.join("\n")}><CircleAlert className="size-3.5 text-red-600" /></span>}
                        </div>
                        {p.origem !== "cadastro" && <div className="text-[10px] text-sky-700">{p.origem}</div>}
                      </td>
                      {dias.map((d) => {
                        const e = esc.celulas[p.id]?.[d.data] ?? "T";
                        return (
                          <td key={d.data} className={cn("h-7 border-b border-l p-0 text-center print:h-auto", fundoDia(d))}>
                            <Celula id={`cel-${p.id}-${d.data}`} estado={e} msg={probs.get(`${p.nome}|${d.data}`)}
                              titulo={[`${dataBR(d.data)} · ${ESTADO[e]?.titulo}`, d.data_especial].filter(Boolean).join("\n")}
                              destacada={destaque?.pessoa === p.nome && destaque.data === d.data}
                              escolher={(novo) => editar(p, d.data, novo)} />
                          </td>
                        );
                      })}
                      <td className="w-14 min-w-14 bg-background z-10 md:sticky md:right-12 print:static! border-b border-l px-2 text-right tabular-nums group-hover:bg-muted print:min-w-0 print:px-1">{r?.folgas}</td>
                      <td className="w-12 min-w-12 bg-background z-10 md:sticky md:right-0 print:static! border-b px-2 text-right tabular-nums group-hover:bg-muted print:min-w-0 print:px-1">{r?.horas_mes}</td>
                    </tr>
                  );
                })),
                <tr key={`t-${setor}`}>
                  <td className="sticky left-0 z-10 border-b bg-background px-2 py-1 text-muted-foreground md:px-3 print:px-1! print:py-0">Escalados</td>
                  {dias.map((d) => {
                    const c = cob[d.data];
                    const cor = !c ? "" : c.escalados < c.minimo ? "bg-red-100 font-semibold text-red-800" : c.escalados < c.necessario ? "bg-amber-50 font-medium text-amber-800" : "text-emerald-700";
                    return (
                      <td key={d.data} className={cn("border-b border-l px-0 text-center tabular-nums", cor)}
                        title={c ? [`${dataBR(d.data)}: ${c.escalados} escalados`, `mínimo ${c.minimo}`, `necessários ${c.necessario} pelo movimento`].join("\n") : undefined}>
                        {c?.escalados ?? ""}
                      </td>
                    );
                  })}
                  <td colSpan={2} className="md:sticky md:right-0 print:static! z-10 border-b border-l bg-background" />
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Célula da grade. T, F e C abrem um popover para escolher; com a célula em foco, as teclas T, F e C trocam direto. */
function Celula({ id, estado, msg, titulo, destacada, escolher }: {
  id: string; estado: string; msg?: string[]; titulo: string; destacada: boolean; escolher: (novo: string) => void;
}) {
  const visual = (
    <div className={cn("mx-auto flex h-6 w-8 items-center justify-center rounded-sm print:h-4 print:w-auto print:rounded-none print:ring-0!", ESTADO[estado]?.classe, msg && "ring-2 ring-red-500", destacada && "ring-2 ring-sky-500 ring-offset-1")}>
      {ESTADO[estado]?.rotulo}
    </div>
  );
  const dica = [titulo, ...(msg ?? [])].join("\n");
  const editaveis = EDITAVEIS as readonly string[];
  if (!editaveis.includes(estado)) return <div id={id} title={dica} className="scroll-m-24">{visual}</div>;
  return (
    <button type="button" id={id} title={`${dica}\nClique para alternar · teclas T, F, C`}
      onClick={() => escolher(editaveis[(editaveis.indexOf(estado) + 1) % editaveis.length])}
      onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
      onKeyDown={(e) => {
        const k = e.key.toUpperCase();
        if (editaveis.includes(k) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); if (k !== estado) escolher(k); }
      }}
      className="block w-full scroll-m-24 rounded-sm outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring">
      {visual}
    </button>
  );
}

// ------------------------------------------------------------------ cenário
const domingoACada = (n: number) => `Folga 1 domingo a cada ${n} semanas`;

/** Tira a contratação `i`. Os ids das simuladas levam a posição (nova-0-0, nova-1-0…): as seguintes andam uma casa,
 *  junto com o 12x36 e as edições da grade. */
function semContratacao(c: Cenario, i: number): Cenario {
  const novoId = (id: string) => {
    const [, k, j] = /^nova-(\d+)-(\d+)$/.exec(id) ?? [];
    return k === undefined || +k < i ? id : +k === i ? null : `nova-${+k - 1}-${j}`;
  };
  return {
    ...c,
    contratacoes: c.contratacoes.filter((_, j) => j !== i),
    travados: Object.fromEntries(Object.entries(c.travados).flatMap(([id, v]) => { const n = novoId(id); return n ? [[n, v]] : []; })),
    escala_12x36: c.escala_12x36 && { ...c.escala_12x36, pessoas: c.escala_12x36.pessoas.flatMap((id) => novoId(id) ?? []) },
  };
}

function PainelCenario({ aberto, fechar, cenario, esc, unidade, ano, mes, unidades, aplicar, podeSalvar }: {
  aberto: boolean; fechar: () => void; cenario: Cenario; esc: Escala | null; unidade: string; ano: number; mes: number; unidades: string[]; aplicar: (c: Cenario, salvar?: boolean) => void; podeSalvar: boolean;
}) {
  const { usuario, todasUnidades } = useSelecao();
  const [expediente, setExpediente] = useState<Expediente>({});
  const [colabs, setColabs] = useState<Colab[]>([]);
  const [rasc, setRasc] = useState<Cenario>(cenario);
  // Ao abrir (ou se o cenário mudar por fora), o rascunho recomeça do cenário aplicado.
  const [visto, setVisto] = useState({ aberto, cenario });
  if (visto.aberto !== aberto || visto.cenario !== cenario) {
    setVisto({ aberto, cenario });
    if (aberto) { setRasc(cenario); setExpediente({}); }
  }
  const setores = esc ? [...new Set([...Object.keys(esc.minimo), ...esc.pessoas.map((p) => p.setor)])].filter(Boolean) : [];
  const ini = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const fim = `${ano}-${String(mes).padStart(2, "0")}-${new Date(ano, mes, 0).getDate()}`;
  const [novaContr, setNovaContr] = useState({ setor: "", qtd: 1 });
  const [novoRem, setNovoRem] = useState({ colaborador: "", destino: unidade, inicio: ini, fim });
  useEffect(() => { if (aberto && !colabs.length) api<Colab[]>("/colaboradores").then(setColabs); }, [aberto, colabs.length]);
  // A partir de dez/2027 a lei já exige 40h (dezembro troca na semana de 16/12): não há escolha.
  const padrao40 = !!esc?.regras.jornada_40;  // Configurações → Preferências
  const obrigatoria = ano * 12 + mes >= JORNADA_40H_DESDE.ano * 12 + JORNADA_40H_DESDE.mes;
  const n = contarCenario(rasc);
  const setorNovo = novaContr.setor || setores[0];
  const [salvando, setSalvando] = useState(false);
  // O expediente vale para várias unidades, então é gravado à parte, antes de gerar a escala.
  async function confirmar(salvar: boolean) {
    setSalvando(true);
    try {
      if (Object.keys(expediente).length) await api("/expediente", { metodo: "PUT", corpo: expediente });
      aplicar(rasc, salvar);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  const semSexo = rasc.contratacoes.filter((c) => !c.sexo).length;

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="flex h-[min(88vh,46rem)] flex-col sm:max-w-3xl">
        <DialogHeader><DialogTitle className="text-base">Cenário {n > 0 && <Badge variant="secondary" className="ml-1">{plural(n, "alteração", "alterações")}</Badge>}</DialogTitle></DialogHeader>
        <div className="-mx-4 min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-2">
          <Aviso tipo="info"><b>Vale só para {unidade}, {MESES[mes - 1].toLowerCase()} de {ano}.</b> É simulação: nada aqui altera o cadastro. O que vale para todas as unidades fica em Configurações.</Aviso>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-1">Jornada semanal
              <InfoTip>{obrigatoria ? "A partir de 16/12/2027 a jornada máxima é 40h por semana (EC 141/2026)." : "42h por semana até 15/12/2027 (EC 141/2026). Escolha 40h para montar já na regra final."}</InfoTip>
            </span>
            <Segmentado rotulo="Jornada semanal" valor={obrigatoria || rasc.jornada_40 || (padrao40 && !rasc.jornada_42) ? "40" : "42"} desabilitado={obrigatoria}
              aoMudar={(v) => setRasc({ ...rasc, jornada_40: v === "40" && !padrao40, jornada_42: v === "42" && padrao40 })}
              opcoes={[{ valor: "42", rotulo: "42h" }, { valor: "40", rotulo: "40h" }]} />
          </div>
          <Tabs defaultValue="contratar">
            <TabsList className="w-full max-md:h-auto! max-md:flex-wrap">
              <TabsTrigger value="contratar">Contratar{rasc.contratacoes.length > 0 && ` (${rasc.contratacoes.length})`}</TabsTrigger>
              <TabsTrigger value="remanejar">Remanejar{rasc.remanejamentos.length > 0 && ` (${rasc.remanejamentos.length})`}</TabsTrigger>
              <TabsTrigger value="12x36">12x36{rasc.escala_12x36?.pessoas.length ? ` (${rasc.escala_12x36.pessoas.length})` : ""}</TabsTrigger>
              <TabsTrigger value="minimos">Mínimos{Object.keys(rasc.minimos).length > 0 && ` (${Object.keys(rasc.minimos).length})`}</TabsTrigger>
              {usuario && usuario.papel !== "gestora" && <TabsTrigger value="expediente">Expediente</TabsTrigger>}
            </TabsList>
            <TabsContent value="contratar" className="space-y-2 pt-2">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">Pessoas fictícias somadas ao setor
                <InfoTip popover rotulo="Como funciona">
                  <p>Cada contratação vira uma linha “Nova contratação &lt;setor&gt;” na grade, com o turno mais comum da unidade.</p>
                  <p>O motor distribui as folgas dela junto com as do quadro, seguindo as mesmas regras (5x2, domingos, horas), e a cobertura do setor é recalculada.</p>
                  <p>O sexo define a folga de domingo: homem folga 1 a cada {esc?.regras.domingo_a_cada ?? 3} semanas; mulher, 1 a cada {esc?.regras.domingo_mulher_a_cada ?? 2} (CLT art. 386).</p>
                  <p>Serve para testar quantas pessoas a mais cobrem o déficit antes de contratar de verdade.</p>
                </InfoTip>
              </p>
              <div className="flex gap-2">
                <Escolha rotulo="Setor" valor={setorNovo} aoMudar={(v) => setNovaContr({ ...novaContr, setor: v })} opcoes={setores.map((s) => ({ valor: s, rotulo: s }))} />
                <Input type="number" min={1} max={30} aria-label="Quantidade" value={novaContr.qtd} onChange={(e) => setNovaContr({ ...novaContr, qtd: Number(e.target.value) })} className="h-8 w-16" />
                <Button variant="outline" onClick={() => setRasc({ ...rasc, contratacoes: [...rasc.contratacoes,
                  ...Array.from({ length: Math.min(30, Math.max(1, Math.round(novaContr.qtd))) }, () => ({ setor: setorNovo, quantidade: 1 }))] })}><Plus /> Adicionar</Button>
              </div>
              {rasc.contratacoes.map((c, i) => {
                const numero = rasc.contratacoes.slice(0, i + 1).filter((x) => x.setor === c.setor).reduce((s, x) => s + x.quantidade, 0);
                const nome = c.quantidade > 1 ? `${c.quantidade} × ${c.setor}` : `${c.setor} ${numero}`;
                return (
                  <div key={i} className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1 text-sm">
                    <span className="min-w-0 flex-1 truncate">{nome}</span>
                    <Segmentado rotulo={`Sexo de ${nome}`} valor={c.sexo ?? ""}
                      aoMudar={(v) => setRasc({ ...rasc, contratacoes: rasc.contratacoes.map((x, j) => (j === i ? { ...x, sexo: v } : x)) })}
                      opcoes={[{ valor: "M", rotulo: "Homem", dica: domingoACada(esc?.regras.domingo_a_cada ?? 3) },
                        { valor: "F", rotulo: "Mulher", dica: domingoACada(esc?.regras.domingo_mulher_a_cada ?? 2) }]} />
                    <Button size="icon-xs" variant="ghost" aria-label={`Remover ${nome}`} onClick={() => setRasc(semContratacao(rasc, i))}><X /></Button>
                  </div>
                );
              })}
              {semSexo > 0 && <p role="status" className="text-xs text-amber-800">Informe o sexo de {plural(semSexo, "pessoa", "pessoas")}: ele define a folga de domingo.</p>}
            </TabsContent>
            <TabsContent value="remanejar" className="space-y-2 pt-2">
              {rasc.remanejamentos.map((r, i) => (
                <div key={i} className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1 text-sm">
                  <span className="flex-1">{colabs.find((c) => c.id === r.colaborador)?.nome ?? r.colaborador} → {r.destino} <span className="text-muted-foreground">({dataBR(r.inicio)} a {dataBR(r.fim)})</span></span>
                  <Button size="icon-xs" variant="ghost" aria-label="Remover" onClick={() => setRasc({ ...rasc, remanejamentos: rasc.remanejamentos.filter((_, j) => j !== i) })}><X /></Button>
                </div>
              ))}
              <SeletorColaborador colabs={colabs} valor={novoRem.colaborador} aoMudar={(v) => setNovoRem({ ...novoRem, colaborador: v })} />
              <Escolha rotulo="Destino" valor={novoRem.destino} aoMudar={(v) => setNovoRem({ ...novoRem, destino: v })} opcoes={unidades.map((u) => ({ valor: u, rotulo: `para ${u}` }))} />
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" aria-label="Início" value={novoRem.inicio} onChange={(e) => setNovoRem({ ...novoRem, inicio: e.target.value })} />
                <Input type="date" aria-label="Fim" value={novoRem.fim} onChange={(e) => setNovoRem({ ...novoRem, fim: e.target.value })} />
              </div>
              <Button variant="outline" className="w-full" disabled={!novoRem.colaborador}
                onClick={() => setRasc({ ...rasc, remanejamentos: [...rasc.remanejamentos, novoRem] })}><Plus /> Adicionar</Button>
            </TabsContent>
            <TabsContent value="12x36" className="pt-2">
              <Seletor12x36 valor={rasc.escala_12x36 ?? padrao12x36(esc?.regras)} pessoas={esc?.pessoas ?? []} unidade={unidade} setores={setores}
                aoMudar={(v) => setRasc({ ...rasc, escala_12x36: v })} />
            </TabsContent>
            <TabsContent value="expediente" className="pt-2">
              <SeletorExpediente ini={ini} fim={fim} unidades={todasUnidades} valor={expediente} aoMudar={setExpediente} />
            </TabsContent>
            <TabsContent value="minimos" className="space-y-2 pt-2">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">Pessoas por dia, só nesta simulação
                <InfoTip>Vazio usa o mínimo de Configurações (por dia da semana). Um número aqui vale para todos os dias do mês. O mínimo nunca é reduzido sozinho: se faltar gente, a escala mostra o déficit.</InfoTip>
              </p>
              {setores.map((s) => (
                <label key={s} className="flex items-center justify-between gap-2 text-sm">
                  {s}
                  <Input type="number" min={0} className="h-8 w-20" value={rasc.minimos[s] ?? ""} placeholder={textoMinimo(esc?.minimo[s]) || "0"}
                    onChange={(e) => {
                      const resto = Object.fromEntries(Object.entries(rasc.minimos).filter(([k]) => k !== s));
                      setRasc({ ...rasc, minimos: e.target.value === "" ? resto : { ...resto, [s]: Number(e.target.value) } });
                    }} />
                </label>
              ))}
            </TabsContent>
          </Tabs>
        </div>
        <DialogFooter className="max-sm:grid max-sm:grid-cols-2 sm:items-center">
          <Button variant="ghost" className="max-sm:order-last max-sm:col-span-2 sm:mr-auto" disabled={!contarCenario(cenario) && !n}
            onClick={() => aplicar({ ...CENARIO_VAZIO, travados: cenario.travados })}>Limpar cenário</Button>
          {podeSalvar && <Button variant="outline" disabled={semSexo > 0 || salvando} onClick={() => confirmar(true)}><Save /> Aplicar e salvar</Button>}
          <Button className={cn(!podeSalvar && "max-sm:col-span-2")} disabled={semSexo > 0 || salvando} onClick={() => confirmar(false)}>Aplicar e gerar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Escolhe um colaborador: busca pelo nome ou abre a unidade (todas começam fechadas). */
function SeletorColaborador({ colabs, valor, aoMudar }: { colabs: Colab[]; valor: string; aoMudar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const filtrados = busca ? colabs.filter((c) => norm(c.nome).includes(norm(busca))) : colabs;
  const SEM_UN = "Sem unidade";
  const un = (c: Colab) => c.unidade || SEM_UN;
  const grupos = [...new Set(filtrados.map(un))].sort((a, b) => Number(a === SEM_UN) - Number(b === SEM_UN) || a.localeCompare(b));
  const escolhido = colabs.find((c) => c.id === valor);
  const alternar = (u: string) => setAbertas((a) => { const n = new Set(a); if (n.has(u)) n.delete(u); else n.add(u); return n; });
  return (
    <Popover open={aberto} onOpenChange={(a) => { setAberto(a); if (!a) setBusca(""); }}>
      <PopoverTrigger render={
        <button type="button" className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-input px-2.5 text-left text-sm">
          {escolhido ? <span className="truncate">{escolhido.nome} <span className="text-muted-foreground">· {un(escolhido)} · {escolhido.setor}</span></span>
            : <span className="text-muted-foreground">Escolha quem vai</span>}
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>} />
      <PopoverContent align="start" className="w-(--anchor-width) min-w-72 gap-0 p-0">
        <div className="flex items-center gap-2 border-b px-2.5">
          <Search className="size-4 text-muted-foreground" />
          <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo nome…"
            className="h-9 flex-1 bg-transparent text-sm outline-none" />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {!grupos.length && <p className="px-2 py-3 text-center text-sm text-muted-foreground">Ninguém com esse nome.</p>}
          {grupos.map((u) => {
            const lista = filtrados.filter((c) => un(c) === u);
            const visivel = !!busca || abertas.has(u);
            return (
              <div key={u}>
                <button type="button" onClick={() => alternar(u)} aria-expanded={visivel}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm font-medium hover:bg-muted">
                  <ChevronRight className={cn("size-3.5 transition-transform", visivel && "rotate-90")} />
                  {u}<span className="ml-auto text-xs font-normal text-muted-foreground">{lista.length}</span>
                </button>
                {visivel && lista.map((c) => (
                  <button key={c.id} type="button" onClick={() => { aoMudar(c.id); setAberto(false); setBusca(""); }}
                    className={cn("flex w-full items-center gap-2 rounded-md py-1 pr-2 pl-7 text-left text-sm hover:bg-muted", c.id === valor && "bg-muted")}>
                    <span className="truncate">{c.nome}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{c.setor}</span>
                    {c.id === valor && <Check className="size-3.5 shrink-0 text-primary" />}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ------------------------------------------------------------------ férias e afastamentos
const PEDIDO = "Pedido de folga";
type Ausencia = { id: number; colaborador: string; nome: string; unidade: string; setor: string; inicio: string; fim: string; tipo: string; fonte: string };

/** Férias e afastamentos da unidade. */
function Ausencias({ aberto, fechar, unidade, ano, mes, mudou }: {
  aberto: boolean; fechar: () => void; unidade: string; ano: number; mes: number; mudou: () => void;
}) {
  const ini = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const [lista, setLista] = useState<Ausencia[]>([]);
  const [tipos, setTipos] = useState<string[]>([]);
  const [colabs, setColabs] = useState<Colab[]>([]);
  const [nova, setNova] = useState({ colaborador: "", tipo: "Férias", inicio: ini, fim: ini });
  const [remover, setRemover] = useState<Ausencia | null>(null);
  const atualizar = useCallback(() => api<{ itens: Ausencia[]; tipos: string[] }>(`/indisponibilidades?unidade=${encodeURIComponent(unidade)}`)
    .then((r) => { setLista(r.itens); setTipos(r.tipos); }), [unidade]);
  useEffect(() => {
    if (!aberto) return;
    atualizar();
    api<Colab[]>(`/colaboradores?unidade=${encodeURIComponent(unidade)}`).then(setColabs);
  }, [aberto, atualizar, unidade]);

  async function adicionar() {
    try {
      await api("/indisponibilidades", { corpo: nova });
      toast.success("Lançamento salvo");
      setNova({ ...nova, colaborador: "" });
      atualizar();
      mudou();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function confirmarRemocao() {
    if (!remover) return;
    await api(`/indisponibilidades/${remover.id}`, { metodo: "DELETE" });
    setRemover(null);
    atualizar();
    mudou();
  }

  return (
    <Sheet open={aberto} onOpenChange={(o) => !o && fechar()}>
      <SheetContent className="flex w-full flex-col gap-0 max-sm:data-[side=right]:w-full sm:max-w-md">
        <SheetHeader><SheetTitle>Férias, afastamentos e pedidos · {unidade}</SheetTitle></SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Novo lançamento</h3>
            <SeletorColaborador colabs={colabs} valor={nova.colaborador} aoMudar={(v) => setNova({ ...nova, colaborador: v })} />
            <Escolha rotulo="Tipo" valor={nova.tipo} aoMudar={(v) => setNova({ ...nova, tipo: v })} opcoes={tipos.map((x) => ({ valor: x, rotulo: x }))} />
            {nova.tipo === PEDIDO && <p className="text-xs text-muted-foreground">Pedido é preferência: o motor tenta dar a folga, mas cede se o setor ficar descoberto (aparece como aviso).</p>}
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-0.5 text-xs text-muted-foreground">De
                <Input type="date" value={nova.inicio} onChange={(e) => setNova({ ...nova, inicio: e.target.value, fim: nova.fim < e.target.value ? e.target.value : nova.fim })} />
              </label>
              <label className="space-y-0.5 text-xs text-muted-foreground">Até
                <Input type="date" value={nova.fim} min={nova.inicio} onChange={(e) => setNova({ ...nova, fim: e.target.value })} />
              </label>
            </div>
            <Button className="w-full" disabled={!nova.colaborador || !nova.inicio || !nova.fim} onClick={adicionar}><Plus /> Lançar</Button>
          </section>
          <section className="space-y-1">
            <h3 className="text-sm font-medium">Lançados ({lista.length})</h3>
            {!lista.length && <p className="text-sm text-muted-foreground">Nenhuma férias ou afastamento em andamento ou previsto.</p>}
            {lista.map((a) => (
              <div key={a.id} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                {a.fonte === "pedido" ? <CalendarHeart className="size-4 shrink-0 text-sky-600" /> : <TreePalm className="size-4 shrink-0 text-slate-500" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{a.nome}</div>
                  <div className="text-xs text-muted-foreground">{a.tipo} · {dataBR(a.inicio)} a {dataBR(a.fim)}</div>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label="Remover" className="text-muted-foreground hover:text-destructive" onClick={() => setRemover(a)}><Trash2 /></Button>
              </div>
            ))}
          </section>
        </div>
        <Dialog open={!!remover} onOpenChange={(o) => !o && setRemover(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Remover lançamento?</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{remover?.tipo} de {remover?.nome}, de {remover && dataBR(remover.inicio)} a {remover && dataBR(remover.fim)}. A escala é montada de novo.</p>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setRemover(null)}>Cancelar</Button>
              <Button variant="destructive" onClick={confirmarRemocao}>Remover</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------------ problemas
/** Resumo por tipo de irregularidade, com o que fazer. Recolhido: abre ao clicar. */
function ComoResolver({ problemas }: { problemas: Problema[] }) {
  const [aberto, setAberto] = useState(false);
  const tipos = [...problemas.reduce((m, p) => m.set(p.regra, (m.get(p.regra) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  if (!tipos.length) return null;
  return (
    <div className="rounded-md border bg-muted/30 text-sm">
      <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto} className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium">
        <ChevronRight className={cn("size-4 text-muted-foreground transition-transform", aberto && "rotate-90")} /> Como resolver
        <span className="text-xs font-normal text-muted-foreground">{plural(tipos.length, "tipo", "tipos")}</span>
      </button>
      {aberto && (
        <dl className="space-y-1.5 border-t px-3 py-2">
          {tipos.map(([regra, n]) => (
            <div key={regra}>
              <dt className="font-medium">{regra} <span className="text-xs font-normal text-muted-foreground">× {n}</span></dt>
              <dd className="text-xs text-muted-foreground">{COMO_RESOLVER[regra] ?? "Confira com o DP."}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Problemas({ aberto, fechar, esc, mostrar }: { aberto: boolean; fechar: () => void; esc: Escala; mostrar: (d: Destaque) => void }) {
  const grupos = useMemo(() => {
    const m = new Map<string, Problema[]>();
    for (const p of [...esc.problemas].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === "erro" ? -1 : 1))) {
      const k = p.pessoa ?? "";
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    // Quem tem mais erros primeiro; os gerais (sem pessoa) no fim.
    return [...m.entries()].sort(([a, x], [b, y]) => (a ? 0 : 1) - (b ? 0 : 1) || y.filter((p) => p.nivel === "erro").length - x.filter((p) => p.nivel === "erro").length);
  }, [esc.problemas]);
  const r = esc.regras;
  return (
    <Sheet open={aberto} onOpenChange={(o) => !o && fechar()}>
      <SheetContent className="flex w-full flex-col gap-0 max-sm:data-[side=right]:w-full sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-1">Irregularidades e avisos ({esc.problemas.length})
            <InfoTip popover>
              Regras: {r.folgas_semana} folgas por semana{r.folgas_dias && r.folgas_dias.length < 7 && ` (${faixaDias(r.folgas_dias)})`}, até {r.max_dias_seguidos} dias seguidos de trabalho{r.max_folgas_seguidas && ` e ${r.max_folgas_seguidas} de folga`}, domingo de folga a cada {r.domingo_a_cada} semanas
              (mulheres: {r.domingo_mulher_a_cada}), até {r.horas_semana_max}h por semana. Baseadas na EC 141/2026 e na Portaria MTE 2.041/2026; validar com o DP.
            </InfoTip>
          </SheetTitle>
        </SheetHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
          <ComoResolver problemas={esc.problemas} />
          {grupos.map(([pessoa, lista]) => (
            <section key={pessoa}>
              <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
                {pessoa ? <button type="button" className="hover:underline" onClick={() => mostrar({ pessoa, data: null })}>{pessoa}</button> : "Geral"}
                <span className="text-xs font-normal text-muted-foreground">{lista.length}</span>
              </h3>
              <ul className="space-y-0.5">
                {lista.map((p, i) => {
                  const conteudo = <>
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", p.nivel === "erro" ? "bg-red-500" : "bg-amber-400")} />
                    <span className="flex-1">{p.data && <span className="mr-1 tabular-nums text-muted-foreground">{dataBR(p.data)}</span>}{p.mensagem}</span>
                    <Badge variant="outline" className="shrink-0 text-[10px] max-sm:hidden">{p.regra}</Badge>
                  </>;
                  return (
                    <li key={i}>
                      {pessoa ? (
                        <button type="button" onClick={() => mostrar({ pessoa, data: p.data })} className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted">{conteudo}</button>
                      ) : <div className="flex items-start gap-2 px-2 py-1 text-sm">{conteudo}</div>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------------ salvar e exportação
function SalvarDialog({ aberto, fechar, salvo, esc, cenario, unidade, ano, mes, titulo }: {
  aberto: boolean; fechar: () => void; salvo: () => void; esc: Escala; cenario: Cenario; unidade: string; ano: number; mes: number; titulo: string;
}) {
  const [nome, setNome] = useState(titulo);
  const [aprovar, setAprovar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const { usuario } = useSelecao();
  const erros = esc.problemas.filter((p) => p.nivel === "erro").length;
  async function salvar() {
    setOcupado(true);
    try {
      await gravar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  async function gravar() {
    const { id } = await api<{ id: number }>("/simulacoes", { corpo: { nome, unidade, ano, mes, cenario, celulas: esc.celulas, resumo: resumoDe(esc) } });
    if (aprovar) await api(`/simulacoes/${id}/base`, { metodo: "POST" });
    toast.success(aprovar ? "Escala aprovada para o mês" : `Cenário salvo na pasta de ${unidade}`);
    salvo();
    fechar();
  }
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && fechar()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Salvar em Cenários</DialogTitle></DialogHeader>
        <Input aria-label="Nome do cenário" value={nome} onChange={(e) => setNome(e.target.value)} />
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={aprovar} onCheckedChange={(v) => setAprovar(!!v)} className="mt-0.5" />
          <span>Aprovar como escala do mês
            <span className="block text-xs text-muted-foreground">Substitui a aprovada anterior e passa a emendar o mês seguinte (dias seguidos e domingos).</span>
            {aprovar && erros > 0 && <span className="block text-xs text-amber-700">Atenção: a escala tem {plural(erros, "irregularidade", "irregularidades")}.</span>}
          </span>
        </label>
        <p className="text-xs text-muted-foreground">Fica registrada no sistema como feita por <b className="font-medium text-foreground">{usuario?.nome}</b>, em Cenários salvos, na pasta de {unidade}, com as folgas da grade. Dali dá para abrir ou replicar para outras unidades.</p>
        <DialogFooter><Button onClick={salvar} disabled={!nome || ocupado}>{aprovar ? "Salvar e aprovar" : "Salvar"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function exportar(esc: Escala, titulo: string) {
  const dias = esc.dias.filter((d) => d.no_mes);
  const nomeEstado: Record<string, string> = { T: "", F: "FOLGA", C: "CONVOCADO", X: "FÉRIAS/AFAST.", O: "OUTRA UNIDADE", L: "SEM EXPEDIENTE" };
  const linhas = [["Colaborador", "Setor", ...dias.map((d) => `${dataBR(d.data)} ${DIAS[d.dsem]}`), "Folgas", "Domingos de folga"]];
  for (const p of esc.pessoas) {
    linhas.push([p.nome, p.setor, ...dias.map((d) => nomeEstado[esc.celulas[p.id][d.data]] ?? ""), String(esc.resumo[p.id]?.folgas ?? ""), String(esc.resumo[p.id]?.domingos_folga ?? "")]);
  }
  const r = await fetch("/api/exportar-xlsx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ titulo, linhas }) });
  if (!r.ok) return toast.error("Não foi possível gerar a planilha.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob());
  a.download = `escala ${titulo}.xlsx`;
  a.click();
}
