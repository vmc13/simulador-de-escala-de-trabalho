"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Users, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Carregando, Falha, Vazio } from "@/components/blocos";
import { SeletorUnidade } from "@/components/seletor-unidade";
import { definirDono } from "@/lib/rascunho";
import { Marca, NOME } from "@/components/marca";
import { api, APARENCIA, ErroApi, MESES, PUBLICAS, registrarErro, type Aparencia, type Unidade, type Usuario } from "@/lib/api";
import { aqui, combina, menu, pode, type Item } from "@/lib/menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";

type Selecao = { unidade: string; ano: number; mes: number };
type Status = { movimento_ate: string | null; cadastro: { atualizado_em: string | null; colaboradores: number }; pendencias: number; exemplo: boolean; aparencia: Aparencia };
type Ctx = Selecao & { usuario: Usuario | null; unidades: Unidade[]; todasUnidades: Unidade[]; prontas: boolean; status: Status | null; aparencia: Aparencia; pagina: Item | undefined; definir: (s: Partial<Selecao>) => void; recarregar: () => void };

const Contexto = createContext<Ctx | null>(null);
export const useSelecao = () => useContext(Contexto)!;

const hoje = new Date();
/** O mês que se planeja: o que vem. */
export const PADRAO: Selecao = { unidade: "", ano: hoje.getMonth() === 11 ? hoje.getFullYear() + 1 : hoje.getFullYear(), mes: hoje.getMonth() === 11 ? 1 : hoje.getMonth() + 2 };
const idx = (ano: number, mes: number) => ano * 12 + mes - 1;  // mês corrido, para comparar e somar
/** A Escala do mês só abre do mês que vem em diante. */
export const abreNaEscala = (ano: number, mes: number) => idx(ano, mes) >= idx(PADRAO.ano, PADRAO.mes);

export function Shell({ children }: { children: React.ReactNode }) {
  const caminho = usePathname();
  // Entrar e criar senha abrem sem o menu e sem carregar dados.
  if (PUBLICAS.some((x) => caminho.startsWith(x))) return <><title>{NOME}</title>{children}</>;
  return <Painel caminho={caminho}>{children}</Painel>;
}

function Painel({ caminho, children }: { caminho: string; children: React.ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [sel, setSel] = useState<Selecao>(PADRAO);
  // Inativas (fechadas ou por abrir) só aparecem em Unidades e no cadastro de usuários.
  const [todasUnidades, setTodas] = useState<Unidade[] | null>(null);
  const unidades = (todasUnidades ?? []).filter((x) => x.ativa !== 0);
  const [status, setStatus] = useState<Status | null>(null);
  const [versao, setVersao] = useState(0);
  const [falhou, setFalhou] = useState("");
  // Menu lateral recolhido (só ícones). Guardado no navegador, como a seleção.
  const [recolhido, setRecolhido] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura a preferência depois da hidratação
    setRecolhido(localStorage.getItem("menu_recolhido") === "1");
  }, []);
  const alternarMenu = () => setRecolhido((r) => { localStorage.setItem("menu_recolhido", r ? "0" : "1"); return !r; });

  useEffect(() => {
    const salvo = localStorage.getItem("selecao");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura a seleção salva depois da hidratação
    try { if (salvo) setSel({ ...PADRAO, ...JSON.parse(salvo) }); } catch { localStorage.removeItem("selecao"); }  // valor estragado: volta ao padrão
  }, []);
  useEffect(() => { api<Usuario>("/auth/eu").then((u) => { definirDono(u.email); setUsuario(u); }).catch((e) => setFalhou((e as Error).message)); }, [versao]);
  // Rede de segurança: ação que falhou sem ninguém tratar não pode parecer que deu certo.
  useEffect(() => {
    const avisar = (e: PromiseRejectionEvent) => {
      if (e.reason instanceof ErroApi) toast.error(e.reason.message);
      else if (e.reason instanceof Error) { toast.error("Algo não funcionou nesta tela. Recarregue a página e confira se a última ação foi feita."); registrarErro(e.reason); }
    };
    window.addEventListener("unhandledrejection", avisar);
    return () => window.removeEventListener("unhandledrejection", avisar);
  }, []);
  useEffect(() => {
    api<Unidade[]>("/unidades").then((todas) => {
      setTodas(todas);
      const us = todas.filter((x) => x.ativa !== 0);
      setSel((s) => (us.some((u) => u.nome === s.unidade) ? s : { ...s, unidade: us.find((u) => u.tipo === "loja")?.nome ?? us[0]?.nome ?? "" }));
    }).catch((e) => { setTodas([]); setFalhou((e as Error).message); });
    api<Status>("/status").then(setStatus).catch(() => setStatus(null));
  }, [versao]);

  const definir = (s: Partial<Selecao>) => setSel((a) => {
    const n = { ...a, ...s };
    localStorage.setItem("selecao", JSON.stringify(n));
    return n;
  });
  const aparencia = status?.aparencia ?? APARENCIA;
  const grupos = menu(aparencia).map((g) => ({ ...g, itens: g.itens.filter((i) => pode(i, usuario?.papel)) })).filter((g) => g.itens.length);
  const itens = grupos.flatMap((g) => g.itens);
  const atualItem = itens.find((i) => aqui(i.href, caminho));
  // Só as páginas de uma unidade num mês têm a barra do topo (no computador, nas outras ela some inteira).
  const semFiltros = !atualItem?.mes;
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => { document.documentElement.dataset.cor = aparencia.cor; }, [aparencia.cor]);
  // A escala só se monta para frente (a partir do mês que vem); o histórico só vai até o mês atual.
  const limites = caminho.startsWith("/escala") ? { min: idx(PADRAO.ano, PADRAO.mes), max: idx(PADRAO.ano + 1, 12) }
    : caminho.startsWith("/historico") ? { min: idx(hoje.getFullYear() - 2, 1), max: idx(hoje.getFullYear(), hoje.getMonth() + 1) }
    : { min: idx(hoje.getFullYear() - 2, 1), max: idx(PADRAO.ano + 1, 12) };
  const atual = Math.min(Math.max(idx(sel.ano, sel.mes), limites.min), limites.max);
  const ef: Selecao = { ...sel, ano: Math.floor(atual / 12), mes: (atual % 12) + 1 };

  return (
    <Contexto.Provider value={{ ...ef, usuario, unidades, todasUnidades: todasUnidades ?? [], prontas: !!todasUnidades, status, aparencia, pagina: atualItem, definir, recarregar: () => setVersao((v) => v + 1) }}>
      <title>{[atualItem?.rotulo, aparencia.empresa || NOME].filter(Boolean).join(" · ")}</title>
      <div className="flex min-h-screen bg-muted/30">
        <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-sidebar pt-4 pb-3 text-sidebar-foreground transition-[width] md:flex print:!hidden",
          recolhido ? "w-14 px-2" : "w-60 px-3")}>
          <div className={cn("mb-3 flex", recolhido ? "flex-col items-center gap-3" : "items-start justify-between gap-1 pl-1")}>
            <Marca compacta={recolhido} aparencia={aparencia} />
            <Button variant="ghost" size="icon-sm" onClick={alternarMenu} aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
              title={recolhido ? "Expandir menu" : "Recolher menu"} className="text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
              {recolhido ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          </div>
          <MenuCompleto pendencias={usuario?.papel === "gestora" ? 0 : status?.pendencias ?? 0} grupos={grupos} caminho={caminho} compacto={recolhido} />
          <div className="mt-auto space-y-1 pt-2">
            {usuario && <MenuUsuario usuario={usuario} compacto={recolhido} />}
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className={cn("sticky top-0 z-30 flex h-[53px] print:hidden items-center gap-2 border-b bg-background/95 px-4 py-2 md:h-auto md:flex-wrap backdrop-blur md:px-6", semFiltros && "md:hidden")}>
            {/* celular: unidade e mês numa linha só; o menu fica na barra de baixo */}
            {semFiltros
              ? <div className="md:hidden"><Marca aparencia={aparencia} /></div>
              : unidades.length > 0 && <SeletorUnidade className="h-9 flex-1 md:min-w-52 md:max-w-80 md:flex-none" unidades={unidades} valor={ef.unidade} aoMudar={(nome) => definir({ unidade: nome })}
                nota={(u) => (u.tipo === "outro" ? "só o mínimo" : !u.tem_movimento && u.referencia ? `usa a previsão de ${u.referencia}` : undefined)} />}
            {!semFiltros && <SeletorMes ano={ef.ano} mes={ef.mes} limites={limites} definir={definir} />}
            {usuario && <div className="ml-auto md:hidden"><MenuUsuario usuario={usuario} compacto lado="bottom" /></div>}
          </header>
          <main className="min-w-0 flex-1 p-4 pb-24 md:p-6 print:p-0">
            {(aparencia.logo || aparencia.empresa) && <div className="mb-1 hidden print:block"><Marca aparencia={aparencia} /></div>}
            {status?.exemplo && usuario?.papel === "admin" && <FaixaExemplo pronto={() => setVersao((v) => v + 1)} />}
            {falhou ? <Falha erro={falhou} denovo={() => { setFalhou(""); setVersao((v) => v + 1); }} /> : !usuario ? <Carregando texto="Carregando…" />
              : semFiltros ? children : sel.unidade && todasUnidades ? <Fragment key={`${ef.unidade}|${ef.ano}|${ef.mes}`}>{children}</Fragment> : todasUnidades ? (usuario.papel === "admin"
              ? <Vazio icone={Users} texto="Ainda não há ninguém na equipe." acao={<Button nativeButton={false} render={<Link href="/importar" />}>Trazer a equipe</Button>} />
              : <Vazio texto="Nenhuma unidade ativa no seu acesso. Fale com um administrador." />) : <Carregando texto="Carregando unidades…" />}
          </main>
          <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
            {itens.filter((i) => ["/", "/escala", "/pessoas"].includes(i.href)).map((i) => (
              <Link key={i.href} href={i.href} aria-current={aqui(i.href, caminho) ? "page" : undefined}
                className={cn("flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-[11px]", aqui(i.href, caminho) ? "border-marca font-semibold text-marca-escura" : "text-muted-foreground")}>
                <i.icone className="size-5" />{i.rotulo.split(" ")[0]}
              </Link>
            ))}
            <button type="button" onClick={() => setMenuAberto(true)} className="flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-[11px] text-muted-foreground"><Menu className="size-5" />Menu</button>
          </nav>
          <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
            <SheetContent side="left" className="flex w-[85vw] flex-col gap-0 px-3">
              <SheetHeader className="px-1"><SheetTitle>Menu</SheetTitle></SheetHeader>
              <MenuCompleto pendencias={usuario?.papel === "gestora" ? 0 : status?.pendencias ?? 0} grupos={grupos} caminho={caminho} compacto={false} aoIr={() => setMenuAberto(false)} />
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </Contexto.Provider>
  );
}

/** Todas as páginas, em grupos, sempre à vista. A busca acha também por outras palavras ("atestado" leva a Férias). */
function MenuCompleto({ grupos, caminho, compacto, pendencias, aoIr }: { grupos: { titulo: string; itens: Item[] }[]; caminho: string; compacto: boolean; pendencias: number; aoIr?: () => void }) {
  const router = useRouter();
  const [busca, setBusca] = useState("");
  const texto = compacto ? "" : busca.trim();
  const visiveis = texto ? grupos.map((g) => ({ ...g, itens: g.itens.filter((i) => combina(i, texto)) })).filter((g) => g.itens.length) : grupos;
  const ir = () => { setBusca(""); aoIr?.(); };
  return (
    <>
      {!compacto && (
        <form role="search" className="relative mb-2" onSubmit={(e) => { e.preventDefault(); const p = visiveis[0]?.itens[0]; if (texto && p) { router.push(p.href); ir(); } }}>
          <Search className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" />
          <Input aria-label="Buscar no sistema" placeholder="O que você procura?" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setBusca("")} className="h-8 pr-7 pl-8" />
          {busca && <button type="button" aria-label="Limpar busca" onClick={() => setBusca("")} className="absolute top-2 right-2 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>}
        </form>
      )}
      <nav aria-label="Páginas" className="-mx-1 min-h-0 flex-1 space-y-2 overflow-y-auto px-1 [scrollbar-width:thin]">
        {visiveis.map((g) => (
          <div key={g.titulo || "inicio"} className={cn(compacto && g.titulo && "border-t pt-2")}>
            {g.titulo && !compacto && <div className="px-2 pb-0.5 text-xs font-medium text-muted-foreground">{g.titulo}</div>}
            {g.itens.map(({ icone: Icone, ...i }) => {
              const nesta = aqui(i.href, caminho);
              return (
                <Link key={i.href} href={i.href} onClick={ir} title={compacto ? i.rotulo : undefined} aria-label={i.rotulo} aria-current={nesta ? "page" : undefined}
                  className={cn("flex items-center gap-2.5 rounded-md px-2 py-1 text-[13px] hover:bg-sidebar-accent max-md:py-2.5 max-md:text-sm",
                    compacto && "justify-center", nesta && "bg-sidebar-accent font-semibold text-marca-escura")}>
                  <Icone className={cn("size-4 shrink-0", !nesta && "text-muted-foreground")} />{!compacto && <span className="truncate">{i.rotulo}</span>}
                  {i.href === "/pessoas" && pendencias > 0 && !compacto && <span title="Pessoas com dados faltando" className="ml-auto rounded-full bg-amber-100 px-1.5 text-xs font-medium text-amber-900">{pendencias}</span>}
                </Link>
              );
            })}
          </div>
        ))}
        {!visiveis.length && <p className="px-2 py-3 text-sm text-muted-foreground">Nada com “{texto}”.</p>}
      </nav>
    </>
  );
}

/** Enquanto a empresa é a de exemplo: deixa claro e oferece começar com os dados de verdade. */
function FaixaExemplo({ pronto }: { pronto: () => void }) {
  const [confirmar, setConfirmar] = useState(false);
  const apagar = async () => {
    if (!confirmar) return setConfirmar(true);
    try { await api("/exemplo", { metodo: "DELETE" }); toast.success("Exemplo apagado. Agora é com os seus dados."); pronto(); } catch (e) { toast.error((e as Error).message); }
    setConfirmar(false);
  };
  return (
    <div role="note" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950 print:hidden">
      <span className="flex-1"><b className="font-semibold">Esta é uma empresa de exemplo.</b> Mexa à vontade.</span>
      <Button size="sm" variant="outline" onClick={apagar} onBlur={() => setConfirmar(false)}>{confirmar ? "Confirmar: apagar o exemplo" : "Começar com meus dados"}</Button>
    </div>
  );
}

/** "‹ Janeiro 2027 ›": setas andam um mês; clicar no nome abre o mês e o ano. Fora dos limites fica desabilitado. */
function SeletorMes({ ano, mes, limites, definir }: {
  ano: number; mes: number; limites: { min: number; max: number }; definir: (s: Partial<Selecao>) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [anoVisto, setAnoVisto] = useState(ano);
  const atual = idx(ano, mes);
  const ir = (i: number) => definir({ ano: Math.floor(i / 12), mes: (i % 12) + 1 });
  return (
    <div className="flex h-9 shrink-0 items-center rounded-md border bg-background md:h-auto">
      <Button variant="ghost" size="icon-sm" aria-label="Mês anterior" disabled={atual <= limites.min} onClick={() => ir(atual - 1)}><ChevronLeft /></Button>
      <Popover open={aberto} onOpenChange={(a) => { setAberto(a); if (a) setAnoVisto(ano); }}>
        <PopoverTrigger render={<button type="button" className="h-7 rounded px-1 text-sm font-medium whitespace-nowrap hover:bg-muted md:min-w-32 md:px-2"><span className="md:hidden">{MESES[mes - 1].slice(0, 3)} {ano}</span><span className="max-md:hidden">{MESES[mes - 1]} {ano}</span></button>} />
        <PopoverContent className="w-64">
          <div className="mb-2 flex items-center justify-between">
            <Button variant="ghost" size="icon-sm" aria-label="Ano anterior" disabled={idx(anoVisto - 1, 12) < limites.min} onClick={() => setAnoVisto(anoVisto - 1)}><ChevronLeft /></Button>
            <span className="text-sm font-semibold">{anoVisto}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Próximo ano" disabled={idx(anoVisto + 1, 1) > limites.max} onClick={() => setAnoVisto(anoVisto + 1)}><ChevronRight /></Button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MESES.map((m, i) => {
              const k = idx(anoVisto, i + 1);
              return (
                <button key={m} type="button" disabled={k < limites.min || k > limites.max}
                  onClick={() => { ir(k); setAberto(false); }}
                  className={cn("h-8 rounded-md text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-35",
                    k === atual && "bg-primary text-primary-foreground hover:bg-primary")}>
                  {m.slice(0, 3)}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
      <Button variant="ghost" size="icon-sm" aria-label="Próximo mês" disabled={atual >= limites.max} onClick={() => ir(atual + 1)}><ChevronRight /></Button>
    </div>
  );
}

export const iniciais = (nome: string) => nome.split(" ").filter(Boolean).map((p) => p[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join("").toUpperCase();

/** Canto de baixo do menu: quem está logado e Sair . */
function MenuUsuario({ usuario, compacto, lado = "top" }: { usuario: Usuario; compacto?: boolean; lado?: "top" | "bottom" }) {
  const sair = async () => {
    await api("/auth/sair", { corpo: {} });
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa: menu e dados recomeçam com a sessão nova
    location.href = "/entrar";
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={
        <button type="button" aria-label="Menu do usuário" className={cn("flex w-full items-center gap-2 rounded-md p-1.5 text-left hover:bg-sidebar-accent", compacto && "justify-center")}>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-marca-escura text-[11px] font-semibold text-white">{iniciais(usuario.nome)}</span>
          {!compacto && <span className="min-w-0 leading-tight"><span className="block truncate text-sm font-medium">{usuario.nome}</span><span className="block text-xs text-muted-foreground">{usuario.papel_nome}</span></span>}
        </button>} />
      <DropdownMenuContent side={lado} align="start" className="w-56">
        <DropdownMenuGroup><DropdownMenuLabel className="font-normal"><div className="truncate text-sm font-medium text-foreground">{usuario.nome}</div><div className="truncate text-xs">{usuario.email}</div></DropdownMenuLabel></DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={sair}><LogOut /> Sair</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
