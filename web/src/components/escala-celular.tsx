"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import { cn } from "cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DIAS, num, plural, type Dia, type Escala, type Pessoa } from "@/lib/api";
import { EDITAVEIS, ESTADO, faltaMinimo, problemasPorCelula, setoresDe, type Destaque } from "@/lib/grade";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { achaPessoa, distintivo, repetidos } from "@/lib/pessoas";

type Editar = (p: Pessoa, data: string, novo: string) => void;
const SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const fundo = (d: Dia) => d.fechado ? "bg-red-100" : d.feriado ? "bg-violet-100" : d.nivel === "Pico" ? "bg-orange-50" : "";

/** Botão com o estado do dia; o toque abre as opções (nada muda por esbarrão). */
function Estado({ estado, escolher, rotulo, className, children }: { estado: string; escolher: (novo: string) => void; rotulo: string; className?: string; children: React.ReactNode }) {
  if (!(EDITAVEIS as readonly string[]).includes(estado)) return <span className={className}>{children}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" aria-label={rotulo} className={className}>{children}</button>} />
      <DropdownMenuContent align="end" className="min-w-44">
        {EDITAVEIS.map((e) => (
          <DropdownMenuItem key={e} className="h-11 text-base" onClick={() => e !== estado && escolher(e)}>
            <span className={cn("size-3 rounded-full ring-1 ring-foreground/20", ESTADO[e].classe)} />{ESTADO[e].nome}{e === estado && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Um dia por vez: a faixa de dias em cima e, por setor, quem trabalha e quem folga. */
export function EscalaDia({ esc, dia, mudarDia, editar }: { esc: Escala; dia: string; mudarDia: (d: string) => void; editar: Editar }) {
  const dias = esc.dias.filter((d) => d.no_mes);
  const d = dias.find((x) => x.data === dia) ?? dias[0];
  const setores = setoresDe(esc);
  const probs = useMemo(() => problemasPorCelula(esc), [esc]);
  const rep = useMemo(() => repetidos(esc.pessoas), [esc]);
  const faixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = faixa.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && faixa.current) faixa.current.scrollTo({ left: el.offsetLeft - faixa.current.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [d.data]);
  /** Pior situação do dia entre os setores: vermelho, abaixo do mínimo; âmbar, abaixo do movimento previsto. */
  const alerta = (data: string) => {
    const cs = setores.map((s) => esc.cobertura[s]?.[data]).filter(Boolean);
    return cs.some((c) => faltaMinimo(c) > 0) ? "bg-red-500" : cs.some((c) => c.escalados < c.necessario) ? "bg-amber-500" : "";
  };
  return (
    <div className="space-y-3">
      <div ref={faixa} className="sticky top-[53px] z-20 -mx-4 flex gap-1.5 overflow-x-auto border-b bg-background px-4 py-2 [scrollbar-width:none]">
        {dias.map((x) => {
          const aqui = x.data === d.data;
          return (
            <button key={x.data} type="button" aria-pressed={aqui} aria-label={`${SEMANA[x.dsem]}, dia ${+x.data.slice(8)}`} onClick={() => mudarDia(x.data)}
              className={cn("flex h-14 w-11 shrink-0 flex-col items-center justify-center rounded-lg border text-xs", aqui ? "border-primary bg-primary text-primary-foreground" : cn("text-muted-foreground", fundo(x) || (x.dsem >= 5 && "bg-muted/60")))}>
              {DIAS[x.dsem]}
              <span className={cn("text-base leading-tight font-semibold tabular-nums", !aqui && "text-foreground")}>{+x.data.slice(8)}</span>
              <span className={cn("size-1.5 rounded-full", alerta(x.data), aqui && alerta(x.data) && "ring-1 ring-white")} />
            </button>
          );
        })}
      </div>
      <div>
        <h2 className="text-lg font-semibold">{SEMANA[d.dsem]}, dia {+d.data.slice(8)}</h2>
        <p className="text-sm text-muted-foreground">
          {[d.fechado ? "Sem expediente" : d.pedidos != null && `previsão ${num(d.pedidos)}`, !d.fechado && d.nivel === "Pico" && "dia de pico", d.data_especial].filter(Boolean).join(" · ")}
        </p>
      </div>
      {setores.map((s) => {
        const ps = esc.pessoas.filter((p) => p.setor === s);
        const c = esc.cobertura[s]?.[d.data];
        const falta = !c ? 0 : c.escalados < c.minimo ? c.minimo - c.escalados : Math.max(0, c.necessario - c.escalados);
        const abaixoMinimo = !!c && c.escalados < c.minimo;
        return (
          <section key={s} id={`setor-${s}`} className="scroll-mt-36 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
            <header className="flex items-center justify-between gap-2 bg-muted px-3.5 py-2.5">
              <h3 className="font-semibold">{s}</h3>
              {c && !d.fechado && (
                <span className="text-right text-sm">{c.escalados === 1 ? "trabalha" : "trabalham"} {c.escalados} de {ps.length}
                  {falta > 0 && <span className={cn("block text-xs font-medium", abaixoMinimo ? "text-red-700" : "text-amber-800")}>{falta === 1 ? "falta 1" : `faltam ${falta}`} para {abaixoMinimo ? "o mínimo" : "a previsão"}</span>}
                  {esc.turnos_dia.map((t) => { const x = c.turnos?.[t.id]; return !!x?.minimo && <span key={t.id} className={cn("block text-xs", x.escalados < x.minimo ? "font-medium text-red-700" : "text-muted-foreground")}>{t.nome}: {x.escalados} de {x.minimo}</span>; })}
                </span>
              )}
            </header>
            <ul className="divide-y">
              {ps.map((p) => {
                const e = esc.celulas[p.id]?.[d.data] ?? "T";
                const msg = probs.get(`${p.id}|${d.data}`);
                return (
                  <li key={p.id} className="px-3.5 py-1.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{p.nome}{rep.has(p.nome) && <span className="block text-xs text-muted-foreground">{distintivo(p.id)}</span>}{p.origem !== "cadastro" && <span className="block text-xs text-sky-700">{p.origem}</span>}
                        {"TC".includes(e) && p.horarios?.[d.data] && <span className="block text-xs text-muted-foreground">{p.horarios[d.data].join("–")}</span>}</span>
                      <Estado estado={e} rotulo={`${p.nome}: ${ESTADO[e]?.nome}. Mudar`} escolher={(n) => editar(p, d.data, n)}
                        className={cn("flex h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-sm", ESTADO[e]?.classe || "text-muted-foreground ring-1 ring-border")}>
                        {ESTADO[e]?.nome}{(EDITAVEIS as readonly string[]).includes(e) && <ChevronDown className="size-3.5 opacity-60" />}
                      </Estado>
                    </div>
                    {msg && <p className="flex gap-1 pb-1 text-xs text-red-700"><CircleAlert className="mt-0.5 size-3 shrink-0" />{msg.join(" ")}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Uma pessoa por vez: a lista da equipe e, ao tocar no nome, o mês dela em calendário. */
export function EscalaPessoa({ esc, destaque, editar }: { esc: Escala; destaque: Destaque; editar: Editar }) {
  const dias = esc.dias.filter((d) => d.no_mes);
  const [aberta, setAberta] = useState(esc.pessoas.find((p) => p.id === destaque?.id)?.id ?? "");
  const probs = useMemo(() => problemasPorCelula(esc), [esc]);
  const rep = useMemo(() => repetidos(esc.pessoas), [esc]);
  const [busca, setBusca] = useState("");
  const achadas = busca.trim() ? esc.pessoas.filter((p) => achaPessoa(p, busca)) : esc.pessoas;
  return (
    <div className="space-y-3">
      {esc.pessoas.length > 20 && <BuscaUnidade aria-label="Buscar pessoa na escala" placeholder="Nome, matrícula ou cargo" valor={busca} aoMudar={setBusca} />}
      {!achadas.length && <p className="text-sm text-muted-foreground">Ninguém com essa busca.</p>}
      {setoresDe(esc).filter((s) => achadas.some((p) => p.setor === s)).map((s) => (
        <section key={s} className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <h3 className="bg-muted px-3.5 py-2.5 font-semibold">{s}</h3>
          <ul className="divide-y">
            {achadas.filter((p) => p.setor === s).map((p) => {
              const r = esc.resumo[p.id];
              const minhas = esc.problemas.filter((x) => x.id === p.id);
              const abre = aberta === p.id;
              return (
                <li key={p.id} id={`pes-${p.id}`} className="scroll-mt-20">
                  <button type="button" aria-expanded={abre} onClick={() => setAberta(abre ? "" : p.id)} className="flex min-h-13 w-full items-center gap-2 px-3.5 py-2 text-left">
                    <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", abre && "rotate-90")} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.nome}</span>
                      <span className="block text-xs text-muted-foreground">{rep.has(p.nome) && distintivo(p.id) && `${distintivo(p.id)} · `}{r && `${plural(r.folgas, "folga", "folgas")} · ${num(r.horas_mes)}h no mês`}{p.turno.regime && ` · ${p.turno.regime}`}</span></span>
                    {minhas.length > 0 && <CircleAlert aria-label={plural(minhas.length, "aviso", "avisos")} className={cn("size-4 shrink-0", minhas.some((x) => x.nivel === "erro") ? "text-red-600" : "text-amber-600")} />}
                  </button>
                  {abre && (
                    <div className="space-y-2 px-2.5 pb-3">
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {DIAS.map((x) => <span key={x} className="text-xs text-muted-foreground">{x}</span>)}
                        {dias.map((d, i) => {
                          const e = esc.celulas[p.id]?.[d.data] ?? "T";
                          return (
                            <div key={d.data} id={`cel-${p.id}-${d.data}`} style={i === 0 ? { gridColumnStart: d.dsem + 1 } : undefined}>
                              <Estado estado={e} rotulo={`Dia ${+d.data.slice(8)}: ${ESTADO[e]?.nome}. Mudar`} escolher={(n) => editar(p, d.data, n)}
                                className={cn("flex h-12 w-full flex-col items-center justify-center rounded-md border text-xs", ESTADO[e]?.classe || fundo(d),
                                  probs.has(`${p.id}|${d.data}`) && "ring-2 ring-red-500", destaque?.id === p.id && destaque.data === d.data && "ring-2 ring-sky-500 ring-offset-1")}>
                                <span className="text-sm font-normal tabular-nums">{+d.data.slice(8)}</span><span className="flex h-4 items-center">{ESTADO[e]?.rotulo}</span>
                              </Estado>
                            </div>
                          );
                        })}
                      </div>
                      <p className="px-1 text-xs text-muted-foreground">F = folga, C = convocado, vazio = trabalha. Toque no dia para mudar.</p>
                      {minhas.length > 0 && <ul className="space-y-1 px-1 text-xs">{minhas.map((x, i) => <li key={i} className={x.nivel === "erro" ? "text-red-700" : "text-amber-800"}>{x.data && `Dia ${+x.data.slice(8)}: `}{x.mensagem}</li>)}</ul>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
