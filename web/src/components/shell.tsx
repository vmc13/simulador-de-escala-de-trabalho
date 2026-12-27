"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { CalendarDays, ChartLine, ChevronLeft, ChevronRight, FolderOpen, History, LogOut, PackageOpen, PanelLeftClose, PanelLeftOpen, Settings, TriangleAlert, Users } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Carregando, Vazio } from "@/components/blocos";
import { Escolha } from "@/components/escolha";
import { Segmentado } from "@/components/segmentado";
import { definirDono } from "@/lib/rascunho";
import { Marca } from "@/components/marca";
import { api, MESES, plural, PUBLICAS, type Unidade, type Usuario } from "@/lib/api";

type Selecao = { unidade: string; ano: number; mes: number };
type Status = { movimento_ate: string | null; cadastro: { atualizado_em: string | null; colaboradores: number }; pendencias: number };
type Ctx = Selecao & { usuario: Usuario | null; unidades: Unidade[]; todasUnidades: Unidade[]; status: Status | null; definir: (s: Partial<Selecao>) => void; recarregar: () => void };

const Contexto = createContext<Ctx | null>(null);
export const useSelecao = () => useContext(Contexto)!;

const NAV = [
  { href: "/escala", rotulo: "Escala do mês", curto: "Escala", icone: CalendarDays },
  { href: "/cenarios", rotulo: "Cenários salvos", curto: "Cenários", icone: FolderOpen },
  { href: "/previsao", rotulo: "Previsão de movimento", curto: "Previsão", icone: ChartLine },
  { href: "/historico", rotulo: "Histórico de movimento", curto: "Histórico", icone: History },
  { href: "/configuracoes", rotulo: "Configurações", curto: "Configurar", icone: Settings, admin: true },
];

const hoje = new Date();
const PADRAO: Selecao = { unidade: "", ano: hoje.getMonth() === 11 ? hoje.getFullYear() + 1 : hoje.getFullYear(), mes: hoje.getMonth() === 11 ? 1 : hoje.getMonth() + 2 };
const idx = (ano: number, mes: number) => ano * 12 + mes - 1;  // mês corrido, para comparar e somar
/** A Escala do mês só abre do mês que vem em diante. */
export const abreNaEscala = (ano: number, mes: number) => idx(ano, mes) >= idx(PADRAO.ano, PADRAO.mes);

export function Shell({ children }: { children: React.ReactNode }) {
  const caminho = usePathname();
  // Entrar e criar senha abrem sem o menu e sem carregar dados.
  if (PUBLICAS.some((x) => caminho.startsWith(x))) return children;
  return <Painel caminho={caminho}>{children}</Painel>;
}

function Painel({ caminho, children }: { caminho: string; children: React.ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [sel, setSel] = useState<Selecao>(PADRAO);
  // Inativas (fechadas ou por abrir) só aparecem em Configurações e no cadastro de usuários.
  const [todasUnidades, setTodas] = useState<Unidade[] | null>(null);
  const unidades = (todasUnidades ?? []).filter((x) => x.ativa !== 0);
  const [status, setStatus] = useState<Status | null>(null);
  const [versao, setVersao] = useState(0);
  const [falhou, setFalhou] = useState(false);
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
    if (salvo) setSel({ ...PADRAO, ...JSON.parse(salvo) });
  }, []);
  useEffect(() => { api<Usuario>("/auth/eu").then((u) => { definirDono(u.email); setUsuario(u); }); }, []);
  useEffect(() => {
    api<Unidade[]>("/unidades").then((todas) => {
      setTodas(todas);
      setFalhou(false);
      const us = todas.filter((x) => x.ativa !== 0);
      setSel((s) => (us.some((u) => u.nome === s.unidade) ? s : { ...s, unidade: us.find((u) => u.tipo === "loja")?.nome ?? us[0]?.nome ?? "" }));
    }).catch(() => { setTodas([]); setFalhou(true); });
    api<Status>("/status").then(setStatus).catch(() => setStatus(null));
  }, [versao]);

  const definir = (s: Partial<Selecao>) => setSel((a) => {
    const n = { ...a, ...s };
    localStorage.setItem("selecao", JSON.stringify(n));
    return n;
  });
  // Configurações e Usuários valem para todas as unidades e meses: sem filtros no topo (no computador, a barra some inteira).
  const semFiltros = ["/configuracoes", "/usuarios"].some((x) => caminho.startsWith(x));
  // A escala só se monta para frente (a partir do mês que vem); o histórico só vai até o mês atual.
  const limites = caminho.startsWith("/escala") ? { min: idx(PADRAO.ano, PADRAO.mes), max: idx(PADRAO.ano + 1, 12) }
    : caminho.startsWith("/historico") ? { min: idx(hoje.getFullYear() - 2, 1), max: idx(hoje.getFullYear(), hoje.getMonth() + 1) }
    : { min: idx(hoje.getFullYear() - 2, 1), max: idx(PADRAO.ano + 1, 12) };
  const atual = Math.min(Math.max(idx(sel.ano, sel.mes), limites.min), limites.max);
  const ef: Selecao = { ...sel, ano: Math.floor(atual / 12), mes: (atual % 12) + 1 };

  return (
    <Contexto.Provider value={{ ...ef, usuario, unidades, todasUnidades: todasUnidades ?? [], status, definir, recarregar: () => setVersao((v) => v + 1) }}>
      <div className="flex min-h-screen bg-muted/30">
        <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col border-r bg-sidebar py-5 text-sidebar-foreground transition-[width] md:flex print:!hidden",
          recolhido ? "w-14 px-2" : "w-56 px-3")}>
          <div className={cn("mb-7 flex", recolhido ? "flex-col items-center gap-3" : "items-start justify-between gap-1 pl-1")}>
            <Marca compacta={recolhido} />
            <Button variant="ghost" size="icon-sm" onClick={alternarMenu} aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
              title={recolhido ? "Expandir menu" : "Recolher menu"} className="text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
              {recolhido ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
          </div>
          <nav className="flex flex-col gap-0.5">
            {NAV.filter((n) => !n.admin || usuario?.papel === "admin").map((n) => <ItemNav key={n.href} {...n} caminho={caminho} compacto={recolhido} />)}
          </nav>
          <div className="mt-auto space-y-1">
            {usuario?.papel === "admin" && !!status?.pendencias && (
              <Link href="/configuracoes#dados" title="Pessoas com dados faltando no cadastro" className={cn("flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100", recolhido && "justify-center")}>
                <TriangleAlert className="size-4 shrink-0" />{recolhido ? <span className="sr-only">Pendências no cadastro</span> : plural(status.pendencias, "pendência no cadastro", "pendências no cadastro")}
              </Link>
            )}
            {usuario?.papel === "admin" && <ItemNav href="/usuarios" rotulo="Usuários" icone={Users} caminho={caminho} compacto={recolhido} />}
            {usuario && <MenuUsuario usuario={usuario} compacto={recolhido} />}
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className={cn("sticky top-0 z-30 flex h-[53px] print:hidden items-center gap-2 border-b bg-background/95 px-4 py-2 md:h-auto md:flex-wrap backdrop-blur md:px-6", semFiltros && "md:hidden")}>
            {/* celular: unidade e mês numa linha só; o menu fica na barra de baixo */}
            {semFiltros
              ? <div className="md:hidden"><Marca /></div>
              : unidades.length > 0 && <div className="min-w-0 flex-1 md:hidden"><Escolha rotulo="Unidade" className="h-9 font-medium" valor={ef.unidade} aoMudar={(nome) => definir({ unidade: nome })}
                opcoes={unidades.map((x) => ({ valor: x.nome, rotulo: x.nome }))} /></div>}
            {!semFiltros && unidades.length > 0 && (
              <div className="max-w-full overflow-x-auto max-md:hidden">
                <Segmentado rotulo="Unidade" valor={ef.unidade} aoMudar={(nome) => definir({ unidade: nome })}
                  opcoes={unidades.map((x) => ({
                    valor: x.nome,
                    rotulo: <>{x.nome}{x.tipo === "outro" && <PackageOpen className="size-3.5 opacity-60" />}</>,
                    dica: x.tipo === "outro" ? "Planejada só pelos mínimos"
                      : !x.tem_movimento && x.referencia ? `Sem movimento próprio: usa ${x.referencia} como referência` : undefined,
                  }))} />
              </div>
            )}
            {!semFiltros && <SeletorMes ano={ef.ano} mes={ef.mes} limites={limites} definir={definir} />}
            {usuario && <div className="ml-auto md:hidden"><MenuUsuario usuario={usuario} compacto lado="bottom" /></div>}
          </header>
          <main className="min-w-0 flex-1 p-4 pb-24 md:p-6 print:p-0">
            {!usuario ? <Carregando texto="Carregando…" /> : falhou ? <Vazio texto="Não consegui carregar as unidades. Confira a conexão e tente de novo." acao={<Button variant="outline" onClick={() => setVersao((v) => v + 1)}>Tentar de novo</Button>} />
              : semFiltros ? children : sel.unidade && todasUnidades ? <Fragment key={`${ef.unidade}|${ef.ano}|${ef.mes}`}>{children}</Fragment> : todasUnidades ? (usuario.papel === "admin"
              ? <Vazio icone={Users} texto="Comece pela equipe: importe a planilha com nome, unidade, setor e turno de cada pessoa." acao={<Button nativeButton={false} render={<Link href="/configuracoes#dados" />}>Importar pessoas</Button>} />
              : <Vazio texto="Nenhuma unidade ativa no seu acesso. Fale com um administrador." />) : <Carregando texto="Carregando unidades…" />}
          </main>
          <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
            {NAV.filter((n) => !n.admin || usuario?.papel === "admin").map(({ href, icone: Icone, curto }) => {
              const aqui = caminho.startsWith(href);
              return (
                <Link key={href} href={href} aria-current={aqui ? "page" : undefined}
                  className={cn("flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-[11px]", aqui ? "border-marca font-semibold text-marca-escura" : "text-muted-foreground")}>
                  <Icone className="size-5" />{curto}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </Contexto.Provider>
  );
}

/** Um link do menu lateral. `compacto`: só o ícone. */
function ItemNav({ href, rotulo, icone: Icone, caminho, compacto }: { href: string; rotulo: string; icone: typeof Users; caminho: string; compacto: boolean }) {
  const aqui = caminho.startsWith(href);
  return (
    <Link href={href} title={compacto ? rotulo : undefined} aria-label={rotulo} aria-current={aqui ? "page" : undefined}
      className={cn("relative flex items-center gap-2.5 rounded-md px-2 py-2 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        compacto && "justify-center",
        aqui && "bg-sidebar-accent font-medium text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-3 before:w-1 before:rounded-r before:bg-sidebar-primary [&_svg]:text-marca-escura",
        aqui && compacto && "before:-left-2")}>
      <Icone className="size-4 shrink-0" />{!compacto && rotulo}
    </Link>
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

/** Canto de baixo do menu: quem está logado e Sair (no celular, também Usuários). */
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
        {/* no computador, Usuários tem botão próprio no menu lateral */}
        {usuario.papel === "admin" && lado === "bottom" && <DropdownMenuItem render={<Link href="/usuarios" />}><Users /> Usuários</DropdownMenuItem>}
        <DropdownMenuItem onClick={sair}><LogOut /> Sair</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
