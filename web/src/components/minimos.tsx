"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { cn } from "cn";
import { InfoTip } from "@/components/info-tip";
import { NomesUnidades } from "@/components/marcar-unidades";
import { AosPoucos } from "@/components/aos-poucos";
import { BuscaUnidade, SeletorUnidade } from "@/components/seletor-unidade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, DIAS, plural, type Unidade } from "@/lib/api";
import { achaUnidade, MUITAS, semAcento } from "@/lib/unidades";

const ZEROS = DIAS.map(() => 0);

type PorSetor = Record<string, number[]>;  // {setor: [seg..dom]}
type Parcial = { minimos_geral?: PorSetor; minimos_loja?: Record<string, PorSetor> };
type Alvo = { tipo: "geral" } | { tipo: "nova" } | { tipo: "unidade"; nome: string };

/** O que a unidade já tinha guardado para setores que não estão no quadro continua guardado. */
const soNumeros = (m: Record<string, (number | null)[]> = {}) => m as PorSetor;

/** Mínimo de pessoas por setor e dia da semana: um quadro com o padrão das unidades e, embaixo, um por unidade com configuração própria.
 *  Unidades do tipo "outro" têm setores próprios (as equipes) e não usam o padrão das unidades. */
export function Minimos({ geral, porUnidade, unidades, salvar, turno }: {
  /** Nome do turno do dia; vazio = o dia inteiro. */
  turno?: string;
  geral: PorSetor; porUnidade: Record<string, Record<string, (number | null)[]>>; unidades: Unidade[]; salvar: (c: Parcial) => Promise<boolean>;
}) {
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const [equipes, setEquipes] = useState<Record<string, string[]> | null>(null);
  const [busca, setBusca] = useState("");
  useEffect(() => {
    api<{ unidade: string; setor: string }[]>("/colaboradores").then((cs) => {
      const r: Record<string, string[]> = {};
      for (const c of cs) if (c.unidade && c.setor && !r[c.unidade]?.includes(c.setor)) (r[c.unidade] ??= []).push(c.setor);
      setEquipes(r);
    });
  }, []);

  const daLoja = unidades.filter((u) => u.tipo === "loja").flatMap((u) => equipes?.[u.nome] ?? []);
  const quadroGeral: PorSetor = Object.fromEntries([...new Set([...daLoja, ...Object.keys(geral)])].toSorted().map((s) => [s, geral[s] ?? ZEROS]));
  /** Valores que valem na unidade: os próprios e, no dia sem valor próprio (configurações antigas), o padrão. */
  const quadroDe = (u: Unidade): PorSetor => {
    const proprio = porUnidade[u.nome] ?? {};
    const base = u.tipo === "outro" ? Object.fromEntries((equipes?.[u.nome] ?? []).toSorted().map((s) => [s, ZEROS])) : quadroGeral;
    // Só os setores que a unidade tem, ou para os quais ela já definiu um número.
    const tem = (s: string) => !equipes || equipes[u.nome]?.includes(s) || proprio[s]?.some(Boolean);
    return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(proprio)])].filter(tem)
      .map((s) => [s, DIAS.map((_, k) => proprio[s]?.[k] ?? base[s]?.[k] ?? 0)]));
  };
  const temPropria = (u: Unidade) => Object.keys(porUnidade[u.nome] ?? {}).length > 0;
  const proprias = unidades.filter(temPropria);
  const muitas = proprias.length > MUITAS;
  const achadas = proprias.filter((u) => achaUnidade(u, busca));
  const livres = unidades.filter((u) => !temPropria(u));
  const seguem = livres.filter((u) => u.tipo === "loja" && u.ativa !== 0);
  const todas = !proprias.some((u) => u.tipo === "loja");
  const fechar = () => setAlvo(null);
  const gravar = async (c: Parcial) => { if (await salvar(c)) fechar(); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-sm font-medium">{turno ? `Mínimo no turno ${turno}` : "Mínimo de pessoas por setor e dia"}
          <InfoTip>O setor nunca fica abaixo disso: o motor só deixa de cumprir se faltar gente ou se a lei impedir, e aí a escala mostra o déficit.</InfoTip>
        </h2>
        <Button size="sm" disabled={!livres.length} title={livres.length ? undefined : "Todas as unidades já têm configuração própria"}
          onClick={() => setAlvo({ tipo: "nova" })}><Plus /> Nova configuração</Button>
      </div>

      <Quadro titulo={todas ? "Todas as unidades" : "Demais unidades (padrão)"} valores={quadroGeral} editar={() => setAlvo({ tipo: "geral" })}
        rodape={seguem.length ? <><span className="text-xs text-muted-foreground">Usam este quadro:</span><NomesUnidades nomes={seguem.map((u) => u.nome)} /></>
          : <span className="text-xs text-muted-foreground">Nenhuma unidade usa este quadro agora: todas têm configuração própria.</span>} />

      {proprias.length > 0 && <>
        <h3 className="pt-2 text-sm font-medium">Mínimos por unidade</h3>
        {muitas && <BuscaUnidade valor={busca} aoMudar={setBusca} />}
        {!achadas.length && <p className="text-sm text-muted-foreground">Nenhuma unidade com essa busca.</p>}
        <AosPoucos itens={achadas} chave={busca} por={50}>{(parte) => (
          <div className={cn("grid gap-3", !muitas && "lg:grid-cols-2")}>
            {parte.map((u) => (
              <Quadro key={u.nome} titulo={u.nome} inativa={u.ativa === 0} valores={quadroDe(u)} padrao={u.tipo === "loja" ? quadroGeral : undefined}
                recolhido={muitas} editar={() => setAlvo({ tipo: "unidade", nome: u.nome })} />
            ))}
          </div>
        )}</AosPoucos>
      </>}

      {alvo && <Editor alvo={alvo} livres={livres} fechar={fechar}
        inicial={(nome) => { const u = unidades.find((x) => x.nome === nome); return u ? quadroDe(u) : quadroGeral; }}
        salvar={(nome, v) => gravar(nome ? { minimos_loja: { [nome]: { ...soNumeros(porUnidade[nome]), ...v } } } : { minimos_geral: v })}
        remover={alvo.tipo === "unidade" ? () => gravar({ minimos_loja: { [alvo.nome]: {} } }) : undefined}
        usaPadrao={(nome) => unidades.find((u) => u.nome === nome)?.tipo === "loja"} />}
    </div>
  );
}

function CabecaDias() {
  return (
    <thead className="text-xs text-muted-foreground">
      <tr><th className="py-1 pr-3 text-left font-medium">Setor</th>{DIAS.map((d, k) => <th key={d} className={cn("text-center font-medium", k >= 5 && "text-primary")}>{d}</th>)}</tr>
    </thead>
  );
}

/** Um quadro salvo, só leitura. Com `padrao`, destaca o que é diferente dele. */
function Quadro({ titulo, inativa, valores, padrao, rodape, recolhido = false, editar }: {
  titulo: string; recolhido?: boolean; inativa?: boolean; valores: PorSetor; padrao?: PorSetor; rodape?: React.ReactNode; editar: () => void;
}) {
  const [aberto, setAberto] = useState(!recolhido);
  const difere = (s: string, k: number) => !!padrao && valores[s][k] !== (padrao[s]?.[k] ?? 0);
  const algum = Object.keys(valores).some((s) => DIAS.some((_, k) => difere(s, k)));
  return (
    <Card size="sm">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex min-w-0 flex-1 items-center gap-2 text-sm">{recolhido
          ? <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", aberto && "rotate-90")} />
            <span className="min-w-0">{titulo}<span className="block text-xs font-normal text-muted-foreground">{plural(Object.keys(valores).length, "setor", "setores")}{padrao && (algum ? " · diferente do padrão" : " · igual ao padrão")}</span></span></button>
          : titulo}{inativa && <Badge variant="outline">inativa</Badge>}</CardTitle>
        <Button size="sm" variant="outline" aria-label={`Editar ${titulo}`} onClick={editar}>Editar</Button>
      </CardHeader>
      {aberto && <CardContent className="space-y-2">
        <AosPoucos itens={Object.entries(valores)} por={30}>{(parte) => <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <CabecaDias />
            <tbody className="divide-y">
              {parte.map(([s, v]) => (
                <tr key={s}>
                  <td className="py-1.5 pr-3">{s}</td>
                  {v.map((n, k) => (
                    <td key={k} className="p-0.5 text-center tabular-nums">
                      <span className={cn("inline-block min-w-7 rounded px-1", difere(s, k) ? "bg-amber-100 font-semibold text-amber-900" : n === 0 && "text-muted-foreground")}>{n}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>}</AosPoucos>
        {padrao && <p className="text-xs text-muted-foreground">{algum ? "Em amarelo, o que é diferente do padrão das unidades." : "Igual ao padrão das unidades hoje."}</p>}
        {rodape && <div className="flex flex-wrap items-center gap-1.5">{rodape}</div>}
      </CardContent>}
    </Card>
  );
}

/** Pop-up para criar ou editar. Grava todos os números: a configuração da unidade não muda se o padrão mudar depois. */
function Editor({ alvo, livres, inicial, salvar, remover, usaPadrao, fechar }: {
  alvo: Alvo; livres: Unidade[]; inicial: (nome: string) => PorSetor; salvar: (nome: string, v: PorSetor) => Promise<void>;
  remover?: () => Promise<void>; usaPadrao: (nome: string) => boolean; fechar: () => void;
}) {
  const [nome, setNome] = useState(alvo.tipo === "unidade" ? alvo.nome : "");
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [busca, setBusca] = useState("");
  const rodar = async (f: () => Promise<void>) => { setOcupado(true); await f(); setOcupado(false); };
  const pronto = alvo.tipo === "geral" || !!nome;
  const valores = pronto ? inicial(nome) : {};
  const setores = Object.keys(valores);
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{alvo.tipo === "nova" ? "Nova configuração" : alvo.tipo === "geral" ? "Editar o padrão das unidades" : `Editar ${nome}`}</DialogTitle>
          <DialogDescription>{alvo.tipo === "geral" ? "Vale para as unidades que não têm configuração própria." : "Vale só para esta unidade, no lugar do padrão das unidades."}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          rodar(() => salvar(nome, Object.fromEntries(setores.map((s) => [s, DIAS.map((_, k) => Number(f.get(`${s}|${k}`)))]))));
        }}>
          {alvo.tipo === "nova" && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Para qual unidade?</legend>
              <SeletorUnidade className="h-9 w-full" unidades={livres} valor={nome} aoMudar={setNome} />
            </fieldset>
          )}
          {setores.length > MUITAS && <BuscaUnidade aria-label="Buscar setor" placeholder="Nome do setor" valor={busca} aoMudar={setBusca} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />}
          {pronto && (setores.length ? (
            <div className="overflow-x-auto">
              {/* a chave recarrega os campos ao trocar de unidade */}
              <table key={nome} className="text-sm">
                <CabecaDias />
                <tbody>
                  {setores.map((s) => (
                    // escondida pela busca, a linha continua no formulário e é salva
                    <tr key={s} hidden={!semAcento(s).includes(semAcento(busca).trim())}>
                      <td className="py-1 pr-3">{s}</td>
                      {DIAS.map((d, k) => (
                        <td key={d} className="px-0.5">
                          <Input name={`${s}|${k}`} type="number" required min={0} step={1} aria-label={`${s} ${d}`} className="h-8 w-14 text-center" defaultValue={valores[s][k]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {alvo.tipo === "nova" && usaPadrao(nome) && <p className="mt-2 text-xs text-muted-foreground">Começa com os números do padrão. Mude só o que for diferente em {nome}.</p>}
            </div>
          ) : <p className="text-sm text-muted-foreground">Nenhuma equipe no cadastro desta unidade.</p>)}
          <DialogFooter>
            {remover && (
              <Button type="button" variant="ghost" className="mr-auto text-destructive" disabled={ocupado} onClick={() => confirmar ? rodar(remover) : setConfirmar(true)}>
                {confirmar ? (usaPadrao(nome) ? "Confirmar: voltar ao padrão" : "Confirmar: ficar sem mínimos") : "Remover configuração"}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado || !setores.length}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
