"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarHeart, Check, ChartLine, Play, TreePalm, TriangleAlert } from "lucide-react";
import { cn } from "cn";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade } from "@/components/seletor-unidade";
import { achaUnidade, MUITAS } from "@/lib/unidades";
import { Segmentado } from "@/components/segmentado";
import { Aviso } from "@/components/aviso";
import { Carregando, Falha } from "@/components/blocos";
import { PADRAO, useSelecao } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, dataBR, MESES, plural } from "@/lib/api";
import { useAcao } from "@/lib/config";

type Situacao = { nome: string; pessoas: number; situacao: "aprovada" | "salva" | "falta"; erros: number; faltam: number };
type Inicio = { unidades: Situacao[]; ausentes: number; pedidos: number; passos: Record<"pessoas" | "minimos" | "escala" | "aprovada", boolean> };

const PASSOS = [
  { id: "pessoas", nome: "Traga sua equipe", sub: "De outro sistema, do Excel ou com ajuda de IA", acao: "Trazer equipe", href: "/importar" },
  { id: "minimos", nome: "Diga quantas pessoas precisa", sub: "O mínimo de cada setor em cada dia", acao: "Definir", href: "/minimos" },
  { id: "escala", nome: "Gere a escala", sub: "O sistema distribui as folgas dentro da lei", acao: "Gerar escala", href: "/escala" },
  { id: "aprovada", nome: "Confira e aprove", sub: "Imprima ou mande em Excel para a equipe", acao: "Aprovar", href: "/escala" },
] as const;

/** Início: primeiro os passos para a primeira escala; depois, a situação de cada unidade no mês que vem. */
export default function PaginaInicio() {
  const { usuario, status, aparencia, recarregar } = useSelecao();
  const { ocupado, rodar } = useAcao();
  const [d, setD] = useState<Inicio | null>(null);
  const [erro, setErro] = useState("");
  const ler = useCallback(() => api<Inicio>(`/inicio?ano=${PADRAO.ano}&mes=${PADRAO.mes}`).then((x) => { setD(x); setErro(""); }).catch((e) => setErro((e as Error).message)), []);
  useEffect(() => { ler(); }, [ler, status?.cadastro.atualizado_em, status?.exemplo]);
  if (erro) return <Falha erro={erro} denovo={ler} />;
  if (!d) return <Carregando />;

  const admin = usuario?.papel === "admin";
  const vazio = !d.passos.pessoas;
  const agora = PASSOS.findIndex((p) => !d.passos[p.id]);
  const primeiros = admin && agora >= 0;
  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-16">
      {primeiros && (
        <section className="space-y-4">
          <div className={cn("grid items-center gap-6", vazio && "md:grid-cols-[1fr_auto]")}>
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight">{vazio ? "Monte sua primeira escala" : "Falta pouco para a primeira escala"}</h1>
              <p className="text-muted-foreground">Você diz quem trabalha. O sistema decide quem folga em cada dia.</p>
            </div>
            {vazio && <Miniatura />}
          </div>
          <Card className="gap-0 py-0">
            <ol className="divide-y">
              {PASSOS.map((p, i) => {
                const feito = d.passos[p.id], vez = i === agora;
                return (
                  <li key={p.id} aria-current={vez ? "step" : undefined} className={cn("flex items-center gap-4 px-4 py-3.5", vez && "bg-accent")}>
                    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold", feito ? "bg-emerald-100 text-emerald-800" : vez ? "bg-marca-escura text-white" : "bg-muted text-muted-foreground")}>
                      {feito ? <Check className="size-4" aria-label="Feito" /> : i + 1}</span>
                    <div className="min-w-0 flex-1"><div className={cn("font-medium", feito && "text-muted-foreground")}>{p.nome}</div><div className="text-sm text-muted-foreground">{p.sub}</div></div>
                    {vez ? <Button nativeButton={false} render={<Link href={p.href} />}>{p.acao} <ArrowRight /></Button>
                      : feito && <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={p.id === "pessoas" ? "/pessoas" : p.href} />}>Ver</Button>}
                  </li>
                );
              })}
            </ol>
          </Card>
          {vazio && <p className="flex flex-wrap items-center gap-2 text-sm">Quer ver funcionando antes?
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => rodar(() => api("/exemplo", { metodo: "POST" }), "Empresa de exemplo aberta").then((ok) => ok && recarregar())}><Play /> Abrir uma empresa de exemplo</Button></p>}
        </section>
      )}

      {!vazio && <DiaADia d={d} titulo={primeiros ? "h2" : "h1"} movimento={aparencia.usa_movimento && admin ? { nome: aparencia.movimento, ate: status?.movimento_ate ?? null } : null} pendencias={usuario?.papel !== "gestora" ? status?.pendencias ?? 0 : 0} />}
      {vazio && !admin && <Aviso tipo="info">A equipe ainda não foi cadastrada. Um administrador precisa fazer isso primeiro.</Aviso>}
    </div>
  );
}

function DiaADia({ d, titulo: Titulo, movimento, pendencias }: { d: Inicio; titulo: "h1" | "h2"; movimento: { nome: string; ate: string | null } | null; pendencias: number }) {
  const { definir, usuario, todasUnidades } = useSelecao();
  const router = useRouter();
  const abrir = (unidade: string, onde = "/escala") => { definir({ ...PADRAO, unidade }); router.push(onde); };
  const [busca, setBusca] = useState("");
  const [quais, setQuais] = useState<"todas" | "resolver">("todas");
  const comProblema = (u: Inicio["unidades"][number]) => u.situacao === "aprovada" && (u.erros > 0 || u.faltam > 0);
  const resolver = d.unidades.filter((u) => u.situacao !== "aprovada" || comProblema(u));
  const porNome = new Map(todasUnidades.map((x) => [x.nome, x]));
  const visiveis = (quais === "resolver" ? resolver : d.unidades).filter((u) => achaUnidade(porNome.get(u.nome) ?? u, busca));
  const prontas = d.unidades.filter((u) => u.situacao === "aprovada").length;
  const cartoes = [
    { href: "/ferias", icone: TreePalm, valor: d.ausentes ? plural(d.ausentes, "pessoa fora", "pessoas fora") : "Ninguém fora", sub: "férias e afastamentos" },
    { href: "/pedidos", icone: CalendarHeart, valor: d.pedidos ? plural(d.pedidos, "pessoa pediu folga", "pessoas pediram folga") : "Nenhum pedido de folga", sub: "neste mês" },
    ...(pendencias ? [{ href: "/pessoas?pendencias=1", icone: TriangleAlert, valor: plural(pendencias, "dado faltando", "dados faltando"), sub: "na equipe" }] : []),
    ...(movimento ? [{ href: movimento.ate ? "/previsao" : "/importar", icone: ChartLine, valor: movimento.ate ? `${movimento.nome[0].toUpperCase()}${movimento.nome.slice(1)} até ${dataBR(movimento.ate)}` : "Prever os dias fortes", sub: movimento.ate ? "último dia importado" : `opcional: importe o histórico de ${movimento.nome}` }] : []),
  ];
  return (
    <section className="space-y-4">
      <div>
        <Titulo className={cn("font-semibold tracking-tight", Titulo === "h1" ? "text-2xl" : "text-lg")}>Escala de {MESES[PADRAO.mes - 1].toLowerCase()} de {PADRAO.ano}</Titulo>
        <p className="text-sm text-muted-foreground">{prontas === d.unidades.length ? "Tudo aprovado." : `${prontas} de ${plural(d.unidades.length, "unidade aprovada", "unidades aprovadas")}`}</p>
      </div>
      {d.unidades.length > MUITAS && <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1"><BuscaUnidade valor={busca} aoMudar={setBusca} /></div>
        <Segmentado rotulo="Quais mostrar" valor={quais} aoMudar={setQuais} opcoes={[{ valor: "todas", rotulo: "Todas" }, { valor: "resolver", rotulo: `Para resolver (${resolver.length})` }]} />
      </div>}
      <AosPoucos itens={visiveis} chave={`${busca}|${quais}`} por={50}>{(parte) => <Card className="gap-0 py-0">
        <ul className="divide-y">
          {!visiveis.length && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma unidade aqui.</li>}
          {parte.map((u) => {
            const ruim = comProblema(u);
            const texto = u.situacao === "falta" ? "Sem escala" : u.situacao === "salva" ? "Salva, falta aprovar"
              : [u.erros && plural(u.erros, "irregularidade", "irregularidades"), u.faltam && `falta gente em ${plural(u.faltam, "dia", "dias")}`].filter(Boolean).join(", ") || "Aprovada";
            return (
              <li key={u.nome} className="flex items-center gap-4 px-4 py-3">
                <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", ruim ? "bg-red-500" : u.situacao === "aprovada" ? "bg-emerald-500" : u.situacao === "salva" ? "bg-amber-400" : "bg-muted-foreground/30")} />
                <div className="min-w-0 flex-1"><div className="font-medium">{u.nome}</div><div className={cn("text-sm", ruim ? "text-red-700" : "text-muted-foreground")}>{ruim && "Aprovada com "}{texto}</div></div>
                <span className="text-sm text-muted-foreground max-sm:hidden">{plural(u.pessoas, "pessoa", "pessoas")}</span>
                <Button size="sm" variant={u.situacao === "aprovada" && !ruim ? "outline" : "default"} onClick={() => abrir(u.nome, u.situacao === "salva" ? "/cenarios" : "/escala")}>{u.situacao === "falta" && usuario?.papel !== "gestora" ? "Gerar" : ruim ? "Resolver" : u.situacao === "salva" ? "Revisar" : "Abrir"}</Button>
              </li>
            );
          })}
        </ul>
      </Card>}</AosPoucos>
      <div className="grid gap-3 sm:grid-cols-2">
        {cartoes.map((c) => (
          <Link key={c.href} href={c.href} className="flex items-start gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 hover:bg-accent/60">
            <c.icone className="mt-0.5 size-5 shrink-0 text-marca-escura" /><span><span className="block font-medium">{c.valor}</span><span className="block text-sm text-muted-foreground">{c.sub}</span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const EXEMPLO = [["Ana", 2, 6], ["Bruno", 0, 4], ["Carla", 3, 5]] as const;
/** O que o sistema faz, sem precisar ler: uma semana com as folgas distribuídas. */
function Miniatura() {
  return (
    <table className="border-separate border-spacing-1 text-center text-xs" aria-label="Exemplo de escala: uma semana, três pessoas, duas folgas para cada">
      <thead className="text-muted-foreground"><tr><th />{["S", "T", "Q", "Q", "S", "S", "D"].map((x, i) => <th key={i} className="font-normal">{x}</th>)}</tr></thead>
      <tbody>{EXEMPLO.map(([nome, ...folgas]) => (
        <tr key={nome}><th className="pr-2 text-left font-medium">{nome}</th>{Array.from({ length: 7 }, (_, i) => {
          const f = (folgas as readonly number[]).includes(i);
          return <td key={i} className={cn("size-7 rounded-md font-semibold", f ? "bg-emerald-100 text-emerald-800" : "bg-accent")}>{f && "F"}</td>;
        })}</tr>))}</tbody>
      <tfoot><tr><td /><td colSpan={7} className="pt-1 text-left text-muted-foreground"><b className="text-emerald-800">F</b> = folga</td></tr></tfoot>
    </table>
  );
}
