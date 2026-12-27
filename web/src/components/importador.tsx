"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Check, CircleCheck, ClipboardPaste, Copy, Database, Download, FileSpreadsheet, Sparkles, TriangleAlert, Upload } from "lucide-react";
import { cn } from "cn";
import { Aviso } from "@/components/aviso";
import { Escolha } from "@/components/escolha";
import { useSelecao } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, dataBR, plural } from "@/lib/api";
import { useAcao } from "@/lib/config";
import { PEDIDO_IA, soTabela } from "@/lib/pedido-ia";

type Tipo = "pessoas" | "unidades" | "movimento";
type Conferencia = {
  colunas: { chave: string; nome: string; exemplo: string }[]; mapa: Record<string, string>; faltam: string[]; total: number; prontas: number;
  erros: { linha: number | null; texto: string }[]; n_erros: number; amostra: Record<string, string | number | null>[]; novos?: number; saem?: string[]; inicio?: string | null; fim?: string | null;
};
const NAO_TENHO = "-", IGUAL = "=";
const CAMPOS: Record<Tipo, [campo: string, rotulo: string, exemplo: string][]> = {
  pessoas: [["nome", "Nome", ""], ["unidade", "Unidade", "Matriz"], ["setor", "Setor", "Atendimento"], ["turno", "Turno", "Seg-dom 08:00-16:20"],
    ["matricula", "Matrícula", ""], ["cargo", "Cargo", ""], ["sexo", "Sexo", ""], ["admissao", "Admissão", ""], ["intervalo", "Intervalo (minutos)", "60"]],
  unidades: [["unidade", "Unidade (nome fantasia)", ""], ["codigo", "Código", ""], ["razao_social", "Razão social", "Empresa Ltda"], ["cnpj", "CNPJ", ""], ["cidade", "Cidade", "Campinas/SP"]],
  movimento: [["data", "Data", ""], ["unidade", "Unidade", "Matriz"], ["quantidade", "Quantidade", ""], ["valor", "Valor (R$)", ""]],
};
const OBRIGATORIOS: Record<Tipo, string[]> = { pessoas: ["nome", "unidade", "setor", "turno"], unidades: ["unidade"], movimento: ["data", "unidade", "quantidade"] };
/** O que muda de um tipo para outro nos textos. */
const TEXTOS: Record<Tipo, { pronto: [string, string]; conferido: [string, string]; exporte: string; linha: string; ia: string; cabecalho: string; destino: string; proximo: string }> = {
  pessoas: { pronto: ["pessoa na equipe", "pessoas na equipe"], conferido: ["pessoa pronta", "pessoas prontas"], exporte: "a lista de funcionários", linha: "pessoa", ia: "sua lista de funcionários", cabecalho: "nome;unidade;setor;turno…", destino: "/minimos", proximo: "Próximo: quantas pessoas precisa" },
  unidades: { pronto: ["unidade atualizada", "unidades atualizadas"], conferido: ["unidade pronta", "unidades prontas"], exporte: "a lista de lojas ou filiais", linha: "unidade", ia: "sua lista de unidades", cabecalho: "unidade;codigo;razao_social;cnpj;cidade", destino: "/unidades", proximo: "Ver as unidades" },
  movimento: { pronto: ["dia importado", "dias importados"], conferido: ["dia pronto", "dias prontos"], exporte: "o relatório por dia", linha: "dia e unidade", ia: "seu relatório", cabecalho: "data;unidade;quantidade;valor…", destino: "/produtividade", proximo: "Próximo: produtividade" },
};
const ORIGENS = [
  { id: "sistema", icone: Database, nome: "De outro sistema", sub: "Exporte de lá e envie aqui, do jeito que sair." },
  { id: "modelo", icone: FileSpreadsheet, nome: "Preencher o modelo", sub: "Uma planilha pronta, com exemplos." },
  { id: "ia", icone: Sparkles, nome: "Com ajuda de IA", sub: "Ela passa seus dados para o nosso formato." },
] as const;

const Passo = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <li className="flex gap-3 text-sm"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-marca-escura">{n}</span><div className="min-w-0 flex-1 space-y-2 pt-0.5">{children}</div></li>
);

/** Da fonte de dados ao cadastro: escolher de onde vem, enviar, conferir e só então gravar. */
export function Importador({ tipo }: { tipo: Tipo }) {
  const { status } = useSelecao();
  const router = useRouter();
  const { ocupado, rodar } = useAcao();
  const [origem, setOrigem] = useState<(typeof ORIGENS)[number]["id"]>("sistema");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [modo, setModo] = useState<"substituir" | "atualizar">("substituir");
  const [colado, setColado] = useState("");
  const [erro, setErro] = useState("");
  const [pronto, setPronto] = useState(0);
  const [sobre, setSobre] = useState(false);  // arrastando um arquivo por cima
  const pedido = useRef(0);

  const formulario = (f: File, mapa: object | null, m: typeof modo, conferir: boolean) => {
    const form = new FormData();
    form.append("arquivo", f);
    if (mapa) form.append("mapa", JSON.stringify(mapa));
    if (tipo === "pessoas") form.append("modo", m);
    if (conferir) form.append("conferir", "true");
    return form;
  };
  async function conferir(f: File, mapa: object | null = null, m = modo) {
    const este = ++pedido.current;  // só vale a resposta da última conferência
    setErro(""); setPronto(0); setArquivo(f);
    try {
      const r = await api<Conferencia>(`/importar-${tipo}`, { form: formulario(f, mapa, m, true) });
      if (este === pedido.current) setConf(r);
    } catch (e) {
      if (este === pedido.current) { setConf(null); setErro((e as Error).message); }
    }
  }
  const recomecar = () => { pedido.current++; setConf(null); setArquivo(null); setErro(""); setColado(""); };
  const gravar = async () => {
    if (!arquivo || !conf) return;
    const n = conf.prontas;
    if (await rodar(() => api(`/importar-${tipo}`, { form: formulario(arquivo, conf.mapa, modo, false) }))) { recomecar(); setPronto(n); }
  };
  const colar = () => { const t = soTabela(colado); if (t) conferir(new File([t], "colado.csv", { type: "text/csv" })); };
  const copiar = () => navigator.clipboard.writeText(PEDIDO_IA[tipo]).then(() => toast.success("Pedido copiado. Agora cole na IA."), () => toast.error("O navegador não deixou copiar. Abra “Ver o pedido” e copie de lá."));

  if (pronto) return (
    <Card><CardContent className="flex flex-col items-center gap-3 py-10 text-center">
      <CircleCheck className="size-10 text-emerald-600" />
      <p className="text-lg font-semibold">{plural(pronto, ...TEXTOS[tipo].pronto)}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => setPronto(0)}>Importar outra planilha</Button>
        <Button onClick={() => router.push(TEXTOS[tipo].destino)}>{TEXTOS[tipo].proximo} <ArrowRight /></Button>
      </div>
    </CardContent></Card>
  );

  if (conf) return <Conferir tipo={tipo} nome={arquivo?.name ?? ""} conf={conf} modo={modo} ocupado={ocupado} jaTem={!!status?.cadastro.colaboradores && !status.exemplo}
    mudarMapa={(mapa) => { setConf({ ...conf, mapa }); if (arquivo) conferir(arquivo, mapa); }}
    mudarModo={(m) => { setModo(m); if (arquivo) conferir(arquivo, conf.mapa, m); }} voltar={recomecar} gravar={gravar} />;

  const soltar = (
    <label onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)}
      onDrop={(e) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (f) conferir(f); }}
      className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-7 text-center text-sm focus-within:border-marca hover:border-marca hover:bg-accent/50", sobre && "border-marca bg-accent")}>
      <Upload className="size-6 text-marca-escura" />
      <span className="font-medium">Solte a planilha aqui ou clique para escolher</span>
      <span className="text-xs text-muted-foreground">Excel (.xlsx) ou CSV. Nada é gravado antes de você conferir.</span>
      <input type="file" accept=".xlsx,.xls,.csv,.txt" className="sr-only" aria-label="Escolher planilha" onChange={(e) => { const f = e.target.files?.[0]; if (f) conferir(f); e.target.value = ""; }} />
    </label>
  );
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="De onde vêm os dados" className="grid gap-3 sm:grid-cols-3">
        {ORIGENS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={origem === o.id} onClick={() => { setOrigem(o.id); setErro(""); }}
            className={cn("rounded-xl border bg-card p-4 text-left transition-colors", origem === o.id ? "border-marca bg-accent" : "hover:border-marca/50")}>
            <o.icone className="mb-2 size-5 text-marca-escura" /><span className="block text-sm font-semibold">{o.nome}</span><span className="block text-xs text-muted-foreground">{o.sub}</span>
          </button>
        ))}
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <Card><CardContent>
        <ol className="space-y-4">
          {origem === "sistema" && <>
            <Passo n={1}><p>No sistema que você já usa (ponto, folha, RH{tipo === "movimento" ? ", caixa, agenda" : ""}), exporte {TEXTOS[tipo].exporte} em Excel ou CSV.</p></Passo>
            <Passo n={2}>{soltar}</Passo>
            <Passo n={3}><p>Diga qual coluna é qual. Você não precisa mudar nada no arquivo.</p></Passo>
          </>}
          {origem === "modelo" && <>
            <Passo n={1}><Button variant="outline" size="sm" nativeButton={false} render={<a href={`/modelos/${tipo}.csv`} download />}><Download /> Baixar planilha modelo</Button></Passo>
            <Passo n={2}><p>Apague os exemplos e preencha uma linha por {TEXTOS[tipo].linha}.</p><Colunas tipo={tipo} /></Passo>
            <Passo n={3}>{soltar}</Passo>
          </>}
          {origem === "ia" && <>
            <Passo n={1}><p>Copie o pedido pronto.</p>
              <Button size="sm" onClick={copiar}><Copy /> Copiar pedido</Button>
              <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Ver o pedido</summary><pre className="mt-2 max-h-56 overflow-auto rounded-md bg-muted p-3 font-sans whitespace-pre-wrap">{PEDIDO_IA[tipo]}</pre></details>
            </Passo>
            <Passo n={2}><p>Cole na IA que você usa (ChatGPT, Gemini, Claude, Copilot) e junte {TEXTOS[tipo].ia}: arquivo, foto ou texto.</p>
              {tipo === "pessoas" && <p className="flex items-start gap-1.5 text-xs text-amber-800"><TriangleAlert className="mt-px size-3.5 shrink-0" />São dados pessoais: antes de enviar, tire CPF, salário e informações de saúde, e veja se a sua empresa permite.</p>}
            </Passo>
            <Passo n={3}><p>Cole aqui a resposta dela.</p>
              <textarea aria-label="Resposta da IA" rows={6} value={colado} onChange={(e) => setColado(e.target.value)} placeholder={TEXTOS[tipo].cabecalho}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50" />
              <Button size="sm" disabled={!colado.trim()} onClick={colar}><ClipboardPaste /> Conferir</Button>
            </Passo>
          </>}
        </ol>
      </CardContent></Card>
    </div>
  );
}

const AJUDA: Record<Tipo, [string, string][]> = {
  pessoas: [["nome, unidade, setor", "obrigatórias"], ["turno", "dias e horário: Seg-sex 08:00-17:00"], ["Seg-dom no turno", "o sistema escolhe as folgas (5x2)"], ["outros tipos no turno", "4x3 08:00-17:00, 12x36 07:00-19:00, 24x72 08:00-08:00, 4x2 08:00-16:20"], ["reveza o horário", "Seg-dom 06:00-14:00 > 14:00-22:00 a cada 2 semanas"], ["sexo", "F ou M: define a folga de domingo na lei"], ["matricula, cargo, admissao, intervalo", "opcionais"]],
  unidades: [["unidade", "obrigatória: o mesmo nome que está nas pessoas"], ["codigo", "o número ou a sigla que vocês usam"], ["razao_social, cnpj, cidade", "opcionais: ajudam a achar a unidade certa"]],
  movimento: [["data, unidade, quantidade", "obrigatórias"], ["quantidade", "o que você conta por dia: pedidos, atendimentos, clientes"], ["valor", "opcional, em reais"]],
};
const Colunas = ({ tipo }: { tipo: Tipo }) => (
  <dl className="grid gap-x-4 gap-y-1 rounded-md bg-muted/60 px-3 py-2 text-xs sm:grid-cols-[auto_1fr]">{AJUDA[tipo].map(([c, t]) => <div key={c} className="contents"><dt className="font-medium">{c}</dt><dd className="text-muted-foreground">{t}</dd></div>)}</dl>
);

function Conferir({ tipo, nome, conf, modo, ocupado, jaTem, mudarMapa, mudarModo, voltar, gravar }: {
  tipo: Tipo; nome: string; conf: Conferencia; modo: "substituir" | "atualizar"; ocupado: boolean; jaTem: boolean;
  mudarMapa: (m: Record<string, string>) => void; mudarModo: (m: "substituir" | "atualizar") => void; voltar: () => void; gravar: () => void;
}) {
  const saem = conf.saem ?? [];
  const bloqueado = conf.faltam.length > 0 || conf.n_erros > 0 || !conf.prontas;
  const rotulo = (c: string) => CAMPOS[tipo].find(([k]) => k === c)?.[1] ?? c;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium">{nome} <span className="font-normal text-muted-foreground">· {plural(conf.total, "linha", "linhas")}</span></span>
        <Button size="sm" variant="ghost" onClick={voltar}>Trocar arquivo</Button></div>
      <Card size="sm"><CardContent className="space-y-3">
        <h2 className="text-sm font-semibold">Qual coluna é qual?</h2>
        <div className="grid gap-x-6 gap-y-2.5 md:grid-cols-2">
          {CAMPOS[tipo].map(([campo, rot, exemplo]) => {
            const v = conf.mapa[campo] ?? "", igual = v.startsWith(IGUAL), obrigatorio = OBRIGATORIOS[tipo].includes(campo);
            const amostra = conf.colunas.find((c) => c.chave === v)?.exemplo;
            const mudar = (novo: string) => mudarMapa({ ...conf.mapa, [campo]: novo });
            return (
              <div key={campo} className="grid grid-cols-[7.5rem_1fr] items-start gap-2 text-sm">
                <span className="pt-1.5 font-medium">{rot}{!obrigatorio && <span className="block text-xs font-normal text-muted-foreground">opcional</span>}</span>
                <div className="min-w-0 space-y-1">
                  <Escolha rotulo={`Coluna de ${rot}`} className={cn(conf.faltam.includes(campo) && "border-red-300 bg-red-50")} valor={igual ? IGUAL : v || NAO_TENHO} aoMudar={(x) => mudar(x === NAO_TENHO ? "" : x)}
                    opcoes={[...conf.colunas.map((c) => ({ valor: c.chave, rotulo: c.nome, grupo: "Colunas do arquivo" })),
                      ...(exemplo ? [{ valor: IGUAL, rotulo: "Igual para todos: vou escrever", grupo: "Não está no arquivo" }] : []), { valor: NAO_TENHO, rotulo: obrigatorio ? "Escolha a coluna" : "Não tenho", grupo: "Não está no arquivo" }]} />
                  {igual && <Input autoFocus aria-label={`${rot} de todos`} placeholder={exemplo} defaultValue={v.slice(1)} onBlur={(e) => mudar(IGUAL + e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
                  {amostra && <span className="block truncate text-xs text-muted-foreground">Ex.: {amostra}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent></Card>

      {conf.faltam.length > 0 ? <Aviso>Falta indicar: {conf.faltam.map(rotulo).join(", ")}.</Aviso> : (
        <Card size="sm"><CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span className="flex items-center gap-1.5 font-medium text-emerald-700"><Check className="size-4" />{plural(conf.prontas, ...TEXTOS[tipo].conferido)}</span>
            {conf.n_erros > 0 && <span className="flex items-center gap-1.5 font-medium text-red-700"><TriangleAlert className="size-4" />{plural(conf.n_erros, "problema para corrigir", "problemas para corrigir")}</span>}
            {tipo === "movimento" && conf.inicio && conf.fim && <span className="text-muted-foreground">{dataBR(conf.inicio)}/{conf.inicio.slice(0, 4)} a {dataBR(conf.fim)}/{conf.fim.slice(0, 4)}</span>}
          </div>
          {conf.n_erros > 0 && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-red-900">
            <p className="mb-1 font-medium">Corrija no arquivo e envie de novo{tipo === "pessoas" ? ", ou troque a coluna acima" : ""}:</p>
            <ul className="max-h-48 space-y-0.5 overflow-y-auto">{conf.erros.map((e, i) => <li key={i}>{e.linha && <b className="font-medium">Linha {e.linha}: </b>}{e.texto}</li>)}</ul>
          </div>}
          {conf.amostra.length > 0 && <div className="overflow-x-auto"><table className="w-full text-xs"><caption className="pb-1 text-left text-muted-foreground">Vai entrar assim</caption>
            <thead className="text-left text-muted-foreground"><tr>{Object.keys(conf.amostra[0]).map((k) => <th key={k} className="py-1 pr-4 font-medium">{rotulo(k)}</th>)}</tr></thead>
            <tbody className="divide-y">{conf.amostra.map((l, i) => <tr key={i}>{Object.entries(l).map(([k, v]) => <td key={k} className="py-1.5 pr-4 whitespace-nowrap">{k === "data" && v ? `${dataBR(String(v))}/${String(v).slice(0, 4)}` : v ?? "—"}</td>)}</tr>)}</tbody></table></div>}
          {tipo === "pessoas" && jaTem && <fieldset className="space-y-1.5 border-t pt-3"><legend className="sr-only">O que fazer com a equipe atual</legend>
            {([["substituir", "Trocar a equipe inteira por esta planilha"], ["atualizar", "Só incluir e atualizar quem está na planilha"]] as const).map(([m, t]) => (
              <label key={m} className="flex items-center gap-2"><input type="radio" name="modo" className="accent-(--marca-escura)" checked={modo === m} onChange={() => mudarModo(m)} />{t}</label>))}
            {saem.length > 0 && <p role="status" className="text-amber-800">{plural(saem.length, "pessoa sai", "pessoas saem")} das próximas escalas: {saem.slice(0, 6).join(", ")}{saem.length > 6 && ` e mais ${saem.length - 6}`}.</p>}
          </fieldset>}
        </CardContent></Card>
      )}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={voltar}>Cancelar</Button><Button disabled={bloqueado || ocupado} onClick={gravar}>Importar</Button></div>
    </div>
  );
}
