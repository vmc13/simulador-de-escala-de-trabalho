"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import {
  ArrowRight, CalendarHeart, CalendarX2, Check, ChevronRight, CircleAlert, Copy, Download, FolderOpen, History, Info, PencilLine, Plus, RefreshCw, Save,
  Printer, SlidersHorizontal, Star, TreePalm, Undo2, X,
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
import { abreNaEscala, useSelecao } from "@/components/shell";
import { Aviso } from "@/components/aviso";
import { Carregando, Falha, Vazio } from "@/components/blocos";
import { Topo } from "@/components/topo";
import { achaPessoa, distintivo, repetidos } from "@/lib/pessoas";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { SeletorColaborador, type Colab } from "@/components/seletor-colaborador";
import { Escolha } from "@/components/escolha";
import { nomeDoTipo } from "@/lib/turno";
import { padrao12x36, Seletor12x36 } from "@/components/escala-12x36";
import { EscalaDia, EscalaPessoa } from "@/components/escala-celular";
import { HistoricoEdicoes } from "@/components/historico-edicoes";
import { HistoricoEscala } from "@/components/historico-escala";
import { InfoTip } from "@/components/info-tip";
import { AvisoComSolucao, Resolver } from "@/components/resolver";
import { resumoModelo } from "@/components/modelos-folga";
import { faixaDias, Segmentado } from "@/components/segmentado";
import { SeletorUnidade } from "@/components/seletor-unidade";
import { contarCenario, resumoDe, salvoEm } from "@/lib/cenarios";
import { useCelular } from "@/lib/celular";
import { EDITAVEIS, ESTADO, piorDia, problemasPorCelula, setoresDe, type Destaque } from "@/lib/grade";
import { desfazer, editarCelula, listarEdicoes, type Edicao } from "@/lib/edicoes";
import { guardarRascunho, lerRascunho } from "@/lib/rascunho";
import { COMO_RESOLVER } from "@/lib/regras";
import { api, apiArquivo, CENARIO_VAZIO, dataBR, DIAS, JORNADA_40H_DESDE, MESES, num, plural, textoMinimo, type Cenario, type Escala, type Pessoa, type Problema, type Unidade } from "@/lib/api";

const horaDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const somaDeficit = (esc: Escala, k: "abaixo_do_minimo" | "abaixo_da_demanda") => Object.values(esc.deficit).reduce((s, d) => s + d[k], 0);

/** Já abriu a escala desde que a página carregou? O pop-up de alterações pendentes só aparece ao entrar ou recarregar. */
let abriuNestaCarga = false;

type Aprovada = { id: number; nome: string; criada_em: string; por?: string | null };
const aprovadaDe = (unidade: string, ano: number, mes: number) => api<Aprovada | null>(`/escala/aprovada?unidade=${encodeURIComponent(unidade)}&ano=${ano}&mes=${mes}`);
const avisarMudanca = () => toast.warning("Férias, expediente ou quadro mudaram depois que esta escala foi salva. Gere de novo para atualizar.", { duration: 10000 });

export default function PaginaEscala() {
  const { unidade, ano, mes, unidades, usuario, definir } = useSelecao();
  const router = useRouter();
  const [cenario, setCenario] = useState<Cenario>(CENARIO_VAZIO);
  const [esc, setEsc] = useState<Escala | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [falhouAoAbrir, setFalhouAoAbrir] = useState(false);  // o que "Tentar de novo" repete: abrir a aprovada ou gerar
  const [painel, setPainel] = useState<"" | "salvar" | "retomar" | "cenario" | "problemas" | "historico" | "edicoes">("");
  const [destaque, setDestaque] = useState<Destaque>(null);
  // No celular a grade do mês não cabe: por padrão mostra um dia ou uma pessoa por vez.
  const celular = useCelular();
  const [vista, setVista] = useState<"dia" | "pessoa" | "grade">("dia");
  const [dia, setDia] = useState(`${ano}-${String(mes).padStart(2, "0")}-01`);
  // Escala aprovada do mês = simulação marcada como base (emenda o mês seguinte).
  const [aprovada, setAprovada] = useState<Aprovada | null>(null);
  const lerAprovada = useCallback(() => aprovadaDe(unidade, ano, mes).then(setAprovada).catch(() => setAprovada(null)), [unidade, ano, mes]);
  useEffect(() => { lerAprovada(); }, [lerAprovada]);

  // O que o usuário mudou fica guardado por unidade e mês: trocar de mês ou de unidade e voltar não perde nada.
  const [rascunhoEm, setRascunhoEm] = useState("");  // quando o rascunho foi guardado; vazio = nada fora do que está salvo
  const [salvoAqui, setSalvoAqui] = useState(false);  // a tela mostra um cenário salvo, sem mudanças
  const [salva, setSalva] = useState<number>();  // qual é ele
  const eAprovada = !!aprovada && salvoAqui && salva === aprovada.id;  // o selo só vale para a própria escala aprovada
  const montada = useRef(true);
  useEffect(() => { montada.current = true; return () => { montada.current = false; }; }, []);
  // Aberta de Escalas salvas: mostra como foi salva, até o usuário mandar gerar de novo.
  const aberta = useRef(false);
  // A escala salva como foi aberta: desfeitas todas as mudanças, a tela volta a ser ela.
  const original = useRef<{ cenario: Cenario; celulas: string; salva?: number } | null>(null);
  const guardar = useCallback((c: Cenario, celulas?: Escala["celulas"]) => {
    const tem = aberta.current || contarCenario(c) > 0 || Object.keys(c.travados).length > 0;
    if (!guardarRascunho(unidade, ano, mes, tem ? { cenario: c, celulas, aberta: aberta.current } : null)) toast.error("O navegador não guardou as alterações. Clique em Salvar escala para não perder.");
    setRascunhoEm(tem ? new Date().toISOString() : "");
    setSalvoAqui(false);
  }, [unidade, ano, mes]);

  const gerar = useCallback(async (c: Cenario, registrar = false) => {
    aberta.current = false;
    original.current = null;
    guardar(c);  // se sair antes de terminar, a volta gera de novo com o mesmo cenário
    setCarregando(true);
    setErro("");
    setFalhouAoAbrir(false);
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

  /** Mostra a escala aprovada do mês como foi aprovada; sem nenhuma, gera. Não fica no navegador: na próxima visita vale a aprovada daquele momento. */
  const abrirAprovada = useCallback(async () => {
    setCarregando(true);
    setErro("");
    setFalhouAoAbrir(false);
    try {
      const a = await aprovadaDe(unidade, ano, mes);
      if (!montada.current) return;
      if (!a) { setCenario(CENARIO_VAZIO); await gerar(CENARIO_VAZIO); return; }
      const { dados } = await api<{ dados: { cenario: Cenario; celulas: Escala["celulas"] } }>(`/simulacoes/${a.id}`);
      const c = { ...CENARIO_VAZIO, ...dados.cenario };
      const e = await api<Escala>("/escala/validar", { corpo: { unidade, ano, mes, cenario: c, celulas: dados.celulas } });
      if (!montada.current) return;
      guardarRascunho(unidade, ano, mes, null);
      aberta.current = true;
      original.current = { cenario: c, celulas: JSON.stringify(dados.celulas), salva: a.id };
      setAprovada(a); setCenario(c); setEsc(e); setSalva(a.id); setSalvoAqui(true); setRascunhoEm("");
      if (e.desatualizada) avisarMudanca();
    } catch (e) {
      setErro((e as Error).message);
      setFalhouAoAbrir(true);
    } finally {
      setCarregando(false);
    }
  }, [unidade, ano, mes, gerar]);

  // A página remonta a cada troca de unidade, mês ou ano (Shell), então basta abrir na montagem: o que a pessoa mudou, a aprovada ou uma nova.
  useEffect(() => {
    const r = lerRascunho(unidade, ano, mes);
    /* eslint-disable react-hooks/set-state-in-effect -- busca a escala na montagem */
    if (!r) { abriuNestaCarga = true; abrirAprovada(); return; }
    setCenario(r.cenario);
    if (!r.intacta && !abriuNestaCarga) setPainel("retomar");
    abriuNestaCarga = true;
    if (!r.celulas) { gerar(r.cenario); return; }
    aberta.current = !!r.aberta;
    if (r.intacta) original.current = { cenario: r.cenario, celulas: JSON.stringify(r.celulas), salva: r.salva };
    setRascunhoEm(r.intacta ? "" : r.em ?? new Date().toISOString());
    setSalvoAqui(!!r.intacta);
    setSalva(r.salva);
    setCarregando(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    api<Escala>("/escala/validar", { corpo: { unidade, ano, mes, cenario: r.cenario, celulas: r.celulas } }).then((e) => {
      if (!montada.current) return;
      if (e.desatualizada && r.aberta) avisarMudanca();
      if (e.desatualizada && !r.aberta) {
        toast.info("Férias, expediente ou quadro mudaram: a escala foi refeita com as suas edições.");
        gerar(r.cenario);
      } else { setEsc(e); setCarregando(false); }
    }).catch(() => { if (montada.current) gerar(r.cenario); });
  }, [gerar, abrirAprovada, unidade, ano, mes]);

  async function validar(celulas: Escala["celulas"], c: Cenario) {
    try {
      setEsc(await api<Escala>("/escala/validar", { corpo: { unidade, ano, mes, cenario: c, celulas } }));
    } catch (e) {
      toast.error("A mudança ficou guardada, mas as regras não foram conferidas.", { description: (e as Error).message, action: { label: "Conferir", onClick: () => validar(celulas, c) } });
    }
  }

  function editar(p: Pessoa, data: string, novo: string) {
    if (!esc || esc.celulas[p.id][data] === novo) return;
    const e = editarCelula(cenario, esc.celulas, p.id, data, novo);
    mudar(e.cenario, e.celulas);
  }

  function mudar(c: Cenario, celulas: Escala["celulas"]) {
    if (!esc) return;
    const o = original.current, voltou = o && JSON.stringify(celulas) === o.celulas;
    setCenario(voltou ? o.cenario : c);
    setEsc({ ...esc, celulas });
    if (voltou) {
      // a aprovada não fica no navegador (ver abrirAprovada)
      guardarRascunho(unidade, ano, mes, o.salva === aprovada?.id ? null : { cenario: o.cenario, celulas, aberta: true, intacta: true, salva: o.salva });
      setRascunhoEm(""); setSalva(o.salva); setSalvoAqui(true);
    } else guardar(c, celulas);
    validar(celulas, voltou ? o.cenario : c);
  }

  function desfazerEdicoes(es: Edicao[]) {
    if (!esc) return;
    const d = desfazer(cenario, esc.celulas, es);
    if (d.refazer) aplicar(d.cenario);
    else mudar(d.cenario, d.celulas);
    toast.success(es.length === 1 ? "Edição desfeita" : `${es.length} edições desfeitas`);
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
    const p = esc?.pessoas.find((x) => x.id === d?.id);
    if (p) setTimeout(() => document.getElementById(d?.data ? `cel-${p.id}-${d.data}` : `pes-${p.id}`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }), 250);
  }

  const podeSalvar = !!usuario && usuario.papel !== "gestora";
  const descartar = () => { setPainel(""); abrirAprovada(); };
  function irAoSetor(setor: string) {
    if (celular && esc) { setVista("dia"); setDia(piorDia(esc, setor)); }
    setTimeout(() => document.getElementById(`setor-${setor}`)?.scrollIntoView({ block: celular ? "start" : "center", behavior: "smooth" }), 100);
  }

  function imprimir() {
    setVista("grade");  // no papel sai sempre a grade
    setTimeout(() => window.print(), 200);
  }

  const edicoes = listarEdicoes(cenario).length;
  const titulo = `${unidade} — ${MESES[mes - 1]} de ${ano}`;
  const anterior = mes > 1 ? { ano, mes: mes - 1 } : { ano: ano - 1, mes: 12 };
  const nCenario = contarCenario(cenario);
  const tipos = Object.entries((esc?.pessoas ?? []).reduce<Record<string, number>>((n, p) => { const t = nomeDoTipo(p.turno); n[t] = (n[t] ?? 0) + 1; return n; }, {})).sort((a, b) => b[1] - a[1]);
  const modelo = tipos.map(([t, n]) => (tipos.length > 1 ? `${n} em ${t.toLowerCase()}` : t.toLowerCase())).join(", ");

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 print:space-y-1">
      <Topo
        info={<InfoTip>Clique numa célula para alternar entre Trabalha, Folga e Convocado. Com o mouse sobre a célula (ou com ela selecionada), as teclas T, F e C trocam direto. O que você muda é salvo sozinho neste navegador, só para você, e continua aqui se você sair ou recarregar. Salvar escala registra no sistema, com o seu nome, para os outros verem.</InfoTip>}
        sub={<span className="flex flex-wrap items-center gap-2">{titulo} · {modelo}
          {!esc ? null : aprovada && eAprovada
            ? <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800" title={`“${aprovada.nome}”, aprovada em ${salvoEm(aprovada.criada_em)}`}><Star /> Aprovada{aprovada.por && ` por ${aprovada.por}`} em {dataBR(aprovada.criada_em.slice(0, 10))}</Badge>
            : aprovada ? <>
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900" title={`O mês já tem uma escala aprovada (“${aprovada.nome}”), e não é esta.`}>Não é a aprovada</Badge>
              {/* com mudança por salvar, quem troca é Escalas salvas, que pergunta antes */}
              <button type="button" className="underline underline-offset-2 hover:text-foreground print:hidden" onClick={() => (rascunhoEm ? router.push("/cenarios") : abrirAprovada())}>Ver a aprovada</button>
            </> : <Badge variant="outline" className="text-muted-foreground" title="Nenhuma escala deste mês foi aprovada ainda.">Ainda não aprovada</Badge>}
          {cenario.origem && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-900" title={`A escala original foi montada em ${cenario.origem.unidade}: “${cenario.origem.nome}”. O que você mudar aqui não altera a original.`}><Copy /> Cópia de {cenario.origem.unidade}</Badge>}
          {salvoAqui && <Badge variant="outline" title="Igual ao que está em Escalas salvas."><FolderOpen /> Salva</Badge>}
          {esc?.modelo_folga && <Badge variant="outline" title={`Modelo “${esc.modelo_folga.nome}” (página Dias sem folga)`}>Sem folga · {resumoModelo(esc.modelo_folga)}</Badge>}
        </span>}
        extra={
          <Button variant="outline" onClick={() => setPainel("cenario")}>
            <SlidersHorizontal /> Ajustes do mês {nCenario > 0 && <Badge variant="secondary" className="ml-0.5 h-4 px-1.5">{nCenario}</Badge>}
          </Button>
        }
        acao={<>
          {podeSalvar && <Button variant="outline" disabled={!esc} onClick={() => setPainel("salvar")}><Save /> Salvar escala</Button>}
          <Button onClick={() => gerar(cenario, true)} disabled={carregando}>
            <RefreshCw className={cn(carregando && "animate-spin")} /> {edicoes ? "Gerar mantendo edições" : "Gerar escala"}
          </Button>
        </>}
        menu={[
          { rotulo: "Escalas salvas", icone: FolderOpen, aoClicar: () => router.push("/cenarios") },
          { rotulo: "Quem fez o quê", icone: History, aoClicar: () => setPainel("historico") },
          { rotulo: "Férias", icone: TreePalm, aoClicar: () => router.push("/ferias") },
          { rotulo: "Pedidos de folga", icone: CalendarHeart, aoClicar: () => router.push("/pedidos") },
          { rotulo: "Excel", icone: Download, aoClicar: () => esc && exportar(esc, titulo), desabilitado: !esc },
          { rotulo: "Imprimir", icone: Printer, aoClicar: imprimir, desabilitado: !esc },
          { rotulo: `Histórico de edições${edicoes ? ` (${edicoes})` : ""}`, icone: PencilLine, aoClicar: () => setPainel("edicoes"), desabilitado: !esc },
        ]}
      />

      {!salvoAqui && <SalvoSozinho em={rascunhoEm} podeSalvar={podeSalvar} pronto={!!esc && !carregando} descartar={descartar} />}
      {erro && !carregando && <Falha erro={erro} denovo={() => (falhouAoAbrir ? abrirAprovada() : gerar(cenario))} />}
      {esc && <div className="print:hidden"><Aviso itens={esc.avisos.map((a) => <AvisoComSolucao key={a.tipo} aviso={a}
        acao={a.tipo === "aprovar mês anterior" && abreNaEscala(anterior.ano, anterior.mes) && <Button size="sm" variant="outline" className="shrink-0 bg-background text-foreground" onClick={() => definir(anterior)}>Ir para {MESES[anterior.mes - 1].toLowerCase()} <ArrowRight /></Button>} />)} /></div>}

      {esc && <div className="print:hidden"><Indicadores esc={esc} abrirProblemas={() => setPainel("problemas")} irAoSetor={irAoSetor} /></div>}

      {esc ? (
        <div className="relative">
          {celular && (
            <Segmentado rotulo="Como ver a escala" className="mb-3 flex w-full print:hidden [&>button]:h-9 [&>button]:flex-1 [&>button]:justify-center" valor={vista} aoMudar={setVista}
              opcoes={[{ valor: "dia", rotulo: "Por dia" }, { valor: "pessoa", rotulo: "Por pessoa" }, { valor: "grade", rotulo: "Mês inteiro" }]} />
          )}
          {!celular || vista === "grade" ? <Grade esc={esc} editar={editar} destaque={destaque} />
            : vista === "dia" ? <EscalaDia esc={esc} dia={dia} mudarDia={setDia} editar={editar} />
            : <EscalaPessoa key={destaque?.id} esc={esc} destaque={destaque} editar={editar} />}
          {carregando && <Carregando sobreposto texto="Montando a escala…" />}
        </div>
      ) : carregando ? <Carregando esqueleto texto="Montando a escala…" /> : !erro && <Vazio texto="Sem escala para este mês." />}

      <PainelCenario aberto={painel === "cenario"} fechar={() => setPainel("")} cenario={cenario} esc={esc} unidade={unidade} ano={ano} mes={mes}
        unidades={unidades} aplicar={aplicar} podeSalvar={podeSalvar} />
      {esc && <Problemas aberto={painel === "problemas"} fechar={() => setPainel("")} esc={esc} mostrar={mostrar} />}
      {esc && <SalvarDialog key={titulo} aberto={painel === "salvar"} fechar={() => { setPainel(""); lerAprovada(); }} esc={esc}
        salvo={(id) => { aberta.current = true; original.current = { cenario, celulas: JSON.stringify(esc.celulas), salva: id }; guardarRascunho(unidade, ano, mes, { cenario, celulas: esc.celulas, aberta: true, intacta: true, salva: id }); setSalva(id); setRascunhoEm(""); setSalvoAqui(true); }} cenario={cenario} unidade={unidade} ano={ano} mes={mes} titulo={titulo} />}
      {painel === "retomar" && <Retomar titulo={titulo} em={rascunhoEm} podeSalvar={podeSalvar} pronto={!!esc && !carregando}
        continuar={() => setPainel("")} salvar={() => setPainel("salvar")} descartar={descartar} />}
      {esc && painel === "edicoes" && <HistoricoEdicoes cenario={cenario} esc={esc} fechar={() => setPainel("")} mostrar={mostrar} desfazer={desfazerEdicoes} />}
      {painel === "historico" && <HistoricoEscala unidade={unidade} ano={ano} mes={mes} fechar={() => setPainel("")} />}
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
        {podeSalvar && " Para a equipe ver, clique em Salvar escala."}</span></p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" className={cn(confirmar && "text-destructive")} disabled={!pronto} onBlur={() => setConfirmar(false)}
          onClick={() => { if (confirmar) descartar(); setConfirmar(!confirmar); }}><Undo2 /> {confirmar ? "Confirmar: apagar alterações" : "Descartar"}</Button>
      </div>
    </div>
  );
}

/** Ao entrar ou recarregar com alterações que não foram salvas: salvar, continuar ou recomeçar. */
function Retomar({ titulo, em, podeSalvar, pronto, salvar, descartar, continuar }: AcoesRascunho & { titulo: string; continuar: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && continuar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{podeSalvar ? "Você tem alterações não salvas" : "Suas alterações continuam aqui"}</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>Nada se perdeu: o que você mudou em <b className="font-medium text-foreground">{titulo}</b> foi salvo automaticamente{em && ` em ${dataBR(new Date(em).toLocaleDateString("sv"))} às ${horaDe(em)}`}.</p>
          <p>{podeSalvar ? "Por enquanto só você vê. Salve para registrar com o seu nome, ou continue editando e salve depois." : "Só você vê estas alterações."}</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" className="text-destructive sm:mr-auto" disabled={!pronto} onClick={() => (confirmar ? descartar() : setConfirmar(true))}>{confirmar ? "Confirmar: apagar" : "Descartar"}</Button>
          <Button variant={podeSalvar ? "outline" : "default"} onClick={continuar}>Continuar editando</Button>
          {podeSalvar && <Button disabled={!pronto} onClick={salvar}><Save /> Salvar escala</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Indicadores({ esc, abrirProblemas, irAoSetor }: { esc: Escala; abrirProblemas: () => void; irAoSetor: (setor: string) => void }) {
  const { aparencia: { movimento: mov, usa_movimento } } = useSelecao();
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
    { rotulo: "Pessoas", valor: esc.pessoas.length, sub: `${esc.pessoas.filter((p) => p.origem !== "cadastro").length} dos ajustes` },
    ...(usa_movimento ? [{ rotulo: `Previsão de ${mov}`, valor: mes.some((d) => d.pedidos != null) ? num(pedidos) : "—", sub: `${plural(mes.filter((d) => d.nivel === "Pico").length, "dia", "dias")} de pico` }] : []),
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
  const { aparencia } = useSelecao();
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
          {aparencia.usa_movimento && <div className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm bg-orange-100" />Dia de pico</div>}
          <div className="flex items-center gap-2"><span className="h-3 w-6 rounded-sm bg-muted" />Fim de semana</div>
          <div className="flex items-center gap-2"><span className="flex w-6 justify-center"><span className="size-2 rounded-full bg-marca-escura" /></span>Feriado, ponto facultativo ou data comercial</div>
          <div className="flex items-center gap-2"><span className="flex w-6 justify-center"><span className="size-2.5 rounded-sm ring-2 ring-red-500" /></span>Irregularidade (passe o mouse)</div>
          {aparencia.usa_movimento && <div className="flex items-center gap-2"><span className="h-2 w-6 rounded-sm bg-gradient-to-r from-orange-100 to-orange-500" />Previsão de {aparencia.movimento} (mais escuro = mais forte)</div>}
          <div className="border-t pt-1.5">Na linha do setor: <b className="text-emerald-700">verde</b> coberto, <b className="text-amber-700">âmbar</b> abaixo da demanda, <b className="text-red-700">vermelho</b> abaixo do mínimo.</div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Daqui para cima, a grade ganha busca e abre só o primeiro setor: cada pessoa são 30 e poucas células. */
const MUITA_GENTE = 100, COM_BUSCA = 20;

function Grade({ esc, editar, destaque }: { esc: Escala; editar: (p: Pessoa, d: string, novo: string) => void; destaque: Destaque }) {
  const { movimento } = useSelecao().aparencia;
  const dias = esc.dias.filter((d) => d.no_mes);
  const muitaGente = esc.pessoas.length > MUITA_GENTE;
  const [recolhidos, setRecolhidos] = useState<Set<string>>(() => new Set(muitaGente ? setoresDe(esc).slice(1) : []));
  const [busca, setBusca] = useState("");
  const setores = useMemo(() => setoresDe(esc), [esc]);
  const achadas = useMemo(() => (busca.trim() ? esc.pessoas.filter((p) => achaPessoa(p, busca) || p.id === destaque?.id) : esc.pessoas), [esc, busca, destaque?.id]);
  // No papel sai a equipe inteira, mesmo com setor recolhido ou busca na tela.
  const [papel, setPapel] = useState(false);
  useEffect(() => {
    const antes = () => flushSync(() => setPapel(true)), depois = () => setPapel(false);
    window.addEventListener("beforeprint", antes);
    window.addEventListener("afterprint", depois);
    return () => { window.removeEventListener("beforeprint", antes); window.removeEventListener("afterprint", depois); };
  }, []);
  const buscando = busca.trim() !== "" && !papel;
  const probs = useMemo(() => problemasPorCelula(esc), [esc]);
  const rep = useMemo(() => repetidos(esc.pessoas), [esc]);
  // Faixa de calor: do dia mais fraco (claro) ao mais forte (escuro) do mês.
  const volumes = dias.filter((d) => !d.fechado && d.pedidos != null).map((d) => d.pedidos!);
  const [minPed, maxPed] = [Math.min(...volumes), Math.max(...volumes)];
  const calor = (v: number) => 0.12 + 0.83 * (maxPed > minPed ? (v - minPed) / (maxPed - minPed) : 0.5);
  const temDemanda = dias.some((d) => d.pedidos != null);
  const fundoDia = (d: (typeof dias)[number]) => d.fechado ? "bg-red-100" : d.feriado ? "bg-violet-100" : d.nivel === "Pico" ? "bg-orange-50" : d.dsem >= 5 ? "bg-muted/60" : "";
  const setorDestacado = esc.pessoas.find((p) => p.id === destaque?.id)?.setor;
  const alternar = (s: string) => setRecolhidos((r) => { const n = new Set(r); if (n.has(s)) n.delete(s); else n.add(s); return n; });

  return (
    <Card className="gap-0 overflow-hidden py-0 print:overflow-visible print:rounded-none print:ring-0">
      {esc.pessoas.length > COM_BUSCA && <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 print:hidden">
        <div className="w-full sm:w-72"><BuscaUnidade aria-label="Buscar pessoa na escala" placeholder="Nome, matrícula ou cargo" valor={busca} aoMudar={setBusca} /></div>
        {buscando ? <span role="status" className="text-xs text-muted-foreground">{plural(achadas.length, "pessoa encontrada", "pessoas encontradas")}</span>
          : setores.length > 1 && <Button size="sm" variant="ghost" onClick={() => setRecolhidos(recolhidos.size ? new Set() : new Set(setores))}>{recolhidos.size ? "Abrir todos os setores" : "Recolher os setores"}</Button>}
      </div>}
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
                <th className="sticky left-0 z-30 border-b bg-background px-2 text-left text-[10px] md:px-3 print:px-1! print:text-[8px] font-normal text-muted-foreground">Previsão de {movimento}</th>
                {dias.map((d) => (
                  <th key={d.data} className="border-b border-l p-0.5"
                    title={d.fechado ? "Sem expediente" : `${dataBR(d.data)}: previsão de ${movimento} ${num(d.pedidos)}${d.real != null ? ` · real ${num(d.real)}` : ""}`}>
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
              const ps = (buscando ? achadas : esc.pessoas).filter((p) => p.setor === setor);
              if (buscando && !ps.length) return null;
              const cob = esc.cobertura[setor] ?? {};
              const def = esc.deficit[setor];
              const recolhido = !buscando && !papel && recolhidos.has(setor) && setorDestacado !== setor;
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
                  const geral = probs.get(`${p.id}|`);
                  const semDomingo = r && r.domingos > 0 && r.domingos_folga === 0;
                  const pessoaDestacada = destaque?.id === p.id && !destaque.data;
                  return (
                    <tr key={p.id} id={`pes-${p.id}`} className="group print:break-inside-avoid">
                      <td className={cn("sticky left-0 z-10 max-w-28 border-b bg-background px-2 py-1 group-hover:bg-muted md:max-w-none md:px-3 print:px-1! print:py-0", pessoaDestacada && "bg-sky-100")}>
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium print:whitespace-normal"
                            title={[`${p.cargo ?? ""} · turno ${p.turno.nome}`, r && `Domingos de folga: ${r.domingos_folga}/${r.domingos}`, r && `Feriados trabalhados: ${r.feriados_trabalhados}`,
                              p.sexo == null && "Sexo não informado: segue a regra de domingo das mulheres"].filter(Boolean).join("\n")}>{p.nome}</span>
                          {p.turno.rodizio && <span title={`Reveza o horário: ${p.turno.nome}`} className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground print:text-[8px]">⇄</span>}
                          {p.turno.regime && <span title={`Turno ${p.turno.nome}`} className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground print:hidden">{p.turno.regime}</span>}
                          {/* no papel não dá para passar o mouse: o horário vai ao lado do nome (quem reveza já tem a hora em cada dia) */}
                          {!p.turno.rodizio && <span className="hidden text-[8px] text-muted-foreground print:inline">{p.turno.nome.replace(/^Seg-dom /i, "")}</span>}
                          {semDomingo && <span className="print:hidden" title={`Nenhum domingo de folga no mês (0/${r.domingos})`}><CalendarX2 className="size-3.5 text-red-600" /></span>}
                          {geral && <span className="print:hidden" title={geral.join("\n")}><CircleAlert className="size-3.5 text-red-600" /></span>}
                        </div>
                        {rep.has(p.nome) && <div className="text-[10px] text-muted-foreground print:text-[8px]">{distintivo(p.id)}</div>}
                        {p.origem !== "cadastro" && <div className="text-[10px] text-sky-700">{p.origem}</div>}
                      </td>
                      {dias.map((d) => {
                        const e = esc.celulas[p.id]?.[d.data] ?? "T";
                        return (
                          <td key={d.data} className={cn("h-7 border-b border-l p-0 text-center print:h-auto", fundoDia(d))}>
                            <Celula id={`cel-${p.id}-${d.data}`} estado={e} entrada={p.horarios?.[d.data]?.[0]} msg={probs.get(`${p.id}|${d.data}`)}
                              titulo={[`${dataBR(d.data)} · ${ESTADO[e]?.titulo}`, "TC".includes(e) && p.horarios?.[d.data]?.join(" às "), d.data_especial].filter(Boolean).join("\n")}
                              destacada={destaque?.id === p.id && destaque.data === d.data}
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
                        title={c ? [`${dataBR(d.data)}: ${c.escalados} escalados`, `mínimo ${c.minimo}`, `necessários ${c.necessario}`].join("\n") : undefined}>
                        {c?.escalados ?? ""}
                      </td>
                    );
                  })}
                  <td colSpan={2} className="md:sticky md:right-0 print:static! z-10 border-b border-l bg-background" />
                </tr>,
                ...esc.turnos_dia.filter((t) => dias.some((d) => cob[d.data]?.turnos?.[t.id]?.minimo)).map((t) => (
                  <tr key={`t-${setor}-${t.id}`}>
                    <td title={`${t.inicio} às ${t.fim}`} className="sticky left-0 z-10 border-b bg-background px-2 py-1 pl-4 text-muted-foreground md:px-3 md:pl-6 print:px-1! print:py-0">{t.nome}</td>
                    {dias.map((d) => {
                      const c = cob[d.data]?.turnos?.[t.id];
                      return <td key={d.data} title={c && `${dataBR(d.data)}, ${t.nome}: ${c.escalados} escalados\nmínimo ${c.minimo}`}
                        className={cn("border-b border-l px-0 text-center tabular-nums", c && (c.escalados < c.minimo ? "bg-red-100 font-semibold text-red-800" : "text-emerald-700"))}>{c?.escalados ?? ""}</td>;
                    })}
                    <td colSpan={2} className="md:sticky md:right-0 print:static! z-10 border-b border-l bg-background" />
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Célula da grade. T, F e C abrem um popover para escolher; com a célula em foco, as teclas T, F e C trocam direto. */
function Celula({ id, estado, entrada, msg, titulo, destacada, escolher }: {
  /** Só de quem reveza horário: a hora em que entra no dia. */
  entrada?: string;
  id: string; estado: string; msg?: string[]; titulo: string; destacada: boolean; escolher: (novo: string) => void;
}) {
  const visual = (
    <div className={cn("mx-auto flex h-6 w-8 items-center justify-center rounded-sm print:h-4 print:w-auto print:rounded-none print:ring-0!", ESTADO[estado]?.classe, msg && "ring-2 ring-red-500", destacada && "ring-2 ring-sky-500 ring-offset-1")}>
      {estado === "T" && entrada ? <span className="text-[10px] text-muted-foreground">{entrada.endsWith(":00") ? `${+entrada.slice(0, 2)}h` : entrada}</span> : ESTADO[estado]?.rotulo}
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
    antes: Object.fromEntries(Object.entries(c.antes ?? {}).flatMap(([id, v]) => { const n = novoId(id); return n ? [[n, v]] : []; })),
    escala_12x36: c.escala_12x36 && { ...c.escala_12x36, pessoas: c.escala_12x36.pessoas.flatMap((id) => novoId(id) ?? []) },
  };
}

function PainelCenario({ aberto, fechar, cenario, esc, unidade, ano, mes, unidades, aplicar, podeSalvar }: {
  aberto: boolean; fechar: () => void; cenario: Cenario; esc: Escala | null; unidade: string; ano: number; mes: number; unidades: Unidade[]; aplicar: (c: Cenario, salvar?: boolean) => void; podeSalvar: boolean;
}) {
  const [colabs, setColabs] = useState<Colab[]>([]);
  const [rasc, setRasc] = useState<Cenario>(cenario);
  // Ao abrir (ou se o cenário mudar por fora), o rascunho recomeça do cenário aplicado.
  const [visto, setVisto] = useState({ aberto, cenario });
  if (visto.aberto !== aberto || visto.cenario !== cenario) {
    setVisto({ aberto, cenario });
    if (aberto) setRasc(cenario);
  }
  const setores = esc ? [...new Set([...Object.keys(esc.minimo), ...esc.pessoas.map((p) => p.setor)])].filter(Boolean) : [];
  const ini = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const fim = `${ano}-${String(mes).padStart(2, "0")}-${new Date(ano, mes, 0).getDate()}`;
  const [novaContr, setNovaContr] = useState({ setor: "", qtd: 1 });
  const [novoRem, setNovoRem] = useState({ colaborador: "", destino: unidade, inicio: ini, fim });
  useEffect(() => { if (aberto && !colabs.length) api<Colab[]>("/colaboradores").then(setColabs); }, [aberto, colabs.length]);
  // A partir de dez/2027 a lei já exige 40h (dezembro troca na semana de 16/12): não há escolha.
  const padrao40 = !!esc?.regras.jornada_40;  // Horas e intervalos
  const obrigatoria = ano * 12 + mes >= JORNADA_40H_DESDE.ano * 12 + JORNADA_40H_DESDE.mes;
  const n = contarCenario(rasc);
  const setorNovo = novaContr.setor || setores[0];
  const semSexo = rasc.contratacoes.filter((c) => !c.sexo).length;

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="flex h-[min(88vh,46rem)] flex-col sm:max-w-3xl">
        <DialogHeader><DialogTitle className="text-base">Ajustes do mês {n > 0 && <Badge variant="secondary" className="ml-1">{plural(n, "alteração", "alterações")}</Badge>}</DialogTitle></DialogHeader>
        <div className="-mx-4 min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-2">
          <Aviso tipo="info"><b>Vale só para {unidade}, {MESES[mes - 1].toLowerCase()} de {ano}.</b> A equipe e as regras não mudam.</Aviso>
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
              <span className="block text-sm font-medium">Quem</span>
              <SeletorColaborador colabs={colabs} valor={novoRem.colaborador} aoMudar={(v) => setNovoRem({ ...novoRem, colaborador: v })} />
              <span className="block text-sm font-medium">Vai para</span>
              <SeletorUnidade rotulo="Unidade de destino" className="w-full" unidades={unidades} valor={novoRem.destino} aoMudar={(v) => setNovoRem({ ...novoRem, destino: v })} />
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-sm font-medium">De<Input type="date" value={novoRem.inicio} onChange={(e) => setNovoRem({ ...novoRem, inicio: e.target.value })} /></label>
                <label className="grid gap-1 text-sm font-medium">Até<Input type="date" value={novoRem.fim} onChange={(e) => setNovoRem({ ...novoRem, fim: e.target.value })} /></label>
              </div>
              <Button variant="outline" className="w-full" disabled={!novoRem.colaborador}
                onClick={() => setRasc({ ...rasc, remanejamentos: [...rasc.remanejamentos, novoRem] })}><Plus /> Adicionar</Button>
            </TabsContent>
            <TabsContent value="12x36" className="pt-2">
              <Seletor12x36 valor={rasc.escala_12x36 ?? padrao12x36(esc?.regras)} pessoas={esc?.pessoas ?? []} unidade={unidade} setores={setores}
                aoMudar={(v) => setRasc({ ...rasc, escala_12x36: v })} />
            </TabsContent>
            <TabsContent value="minimos" className="space-y-2 pt-2">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">Pessoas por dia, só nesta simulação
                <InfoTip>Vazio usa a página Mínimo de pessoas. Um número aqui vale para todos os dias do mês. O mínimo nunca é reduzido sozinho: se faltar gente, a escala mostra o déficit.</InfoTip>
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
            onClick={() => aplicar({ ...CENARIO_VAZIO, travados: cenario.travados, antes: cenario.antes })}>Limpar ajustes</Button>
          {podeSalvar && <Button variant="outline" disabled={semSexo > 0} onClick={() => aplicar(rasc, true)}><Save /> Aplicar e salvar</Button>}
          <Button className={cn(!podeSalvar && "max-sm:col-span-2")} disabled={semSexo > 0} onClick={() => aplicar(rasc)}>Aplicar e gerar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
              <dd className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground"><span className="min-w-48 flex-1">{COMO_RESOLVER[regra] ?? "Confira com o DP."}</span><Resolver tipo={regra} /></dd>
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
      const k = p.id ?? "";
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    // Quem tem mais erros primeiro; os gerais (sem pessoa) no fim.
    return [...m.entries()].sort(([a, x], [b, y]) => (a ? 0 : 1) - (b ? 0 : 1) || y.filter((p) => p.nivel === "erro").length - x.filter((p) => p.nivel === "erro").length);
  }, [esc.problemas]);
  const nomes = new Map(esc.pessoas.map((p) => [p.id, p.nome])), rep = repetidos(esc.pessoas);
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
          {grupos.map(([id, lista]) => (
            <section key={id}>
              <h3 className="mb-1 flex items-center gap-2 text-sm font-medium">
                {id ? <button type="button" className="text-left hover:underline" onClick={() => mostrar({ id, data: null })}>{nomes.get(id) ?? lista[0].pessoa}{rep.has(nomes.get(id) ?? "") && <span className="font-normal text-muted-foreground"> · {distintivo(id)}</span>}</button> : "Geral"}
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
                      {id ? (
                        <button type="button" onClick={() => mostrar({ id, data: p.data })} className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted">{conteudo}</button>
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
  aberto: boolean; fechar: () => void; salvo: (id: number) => void; esc: Escala; cenario: Cenario; unidade: string; ano: number; mes: number; titulo: string;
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
    toast.success(aprovar ? "Escala aprovada para o mês" : `Escala salva na pasta de ${unidade}`);
    salvo(id);
    fechar();
  }
  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && fechar()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Salvar escala</DialogTitle></DialogHeader>
        <Input aria-label="Nome da escala" value={nome} onChange={(e) => setNome(e.target.value)} />
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={aprovar} onCheckedChange={(v) => setAprovar(!!v)} className="mt-0.5" />
          <span>Aprovar como escala do mês
            <span className="block text-xs text-muted-foreground">Substitui a aprovada anterior. A contagem de dias seguidos e domingos do mês seguinte continua dela.</span>
            {aprovar && erros > 0 && <span className="block text-xs text-amber-700">Atenção: a escala tem {plural(erros, "irregularidade", "irregularidades")}.</span>}
          </span>
        </label>
        <p className="text-xs text-muted-foreground">Fica registrada no sistema como feita por <b className="font-medium text-foreground">{usuario?.nome}</b>, em Escalas salvas, na pasta de {unidade}, com as folgas da grade. Dali dá para abrir ou copiar para outras unidades.</p>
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
    linhas.push([p.nome, p.setor, ...dias.map((d) => nomeEstado[esc.celulas[p.id][d.data]] || p.horarios?.[d.data]?.join("-") || ""), String(esc.resumo[p.id]?.folgas ?? ""), String(esc.resumo[p.id]?.domingos_folga ?? "")]);
  }
  const planilha = await apiArquivo("/exportar-xlsx", { titulo, linhas }).catch((e) => { toast.error("A planilha não foi gerada.", { description: (e as Error).message }); });
  if (!planilha) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(planilha);
  a.download = `escala ${titulo}.xlsx`;
  a.click();
}
