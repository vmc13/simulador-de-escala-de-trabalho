// Acesso à API Python e tipos compartilhados pelas telas.

export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto",
  "Setembro", "Outubro", "Novembro", "Dezembro"];
export const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

/** "1 edição", "3 edições". */
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Mínimo de um setor em texto: "3/dia" ou "3–5/dia" quando varia pelo dia da semana. */
export function textoMinimo(v: number | number[] | undefined) {
  const xs = Array.isArray(v) ? v : [v ?? 0];
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return hi === 0 ? "" : lo === hi ? `${hi}/dia` : `${lo}–${hi}/dia`;
}

export type Unidade = {
  nome: string; tem_movimento: boolean; tipo: "loja" | "outro"; referencia: string | null;
  fator_referencia: number; ativa: number; colaboradores: number; folga_fixa: number[];
  codigo: string | null; razao_social: string | null; cnpj: string | null; cidade: string | null;
};

export type Dia = {
  data: string; no_mes?: boolean; dsem: number; pedidos: number | null; real: number | null; nivel: string | null;
  data_especial: string | null; tipo: string | null; feriado?: boolean; fechado?: boolean; obs?: string; ajuste?: number;
};

export type Pessoa = {
  id: string; nome: string; setor: string; sexo: string | null; cargo: string | null; origem: string;
  turno: { nome: string; dias: Record<string, [string, string]>; intervalo_min: number; ciclico: boolean; regime?: string | null; rodizio?: Rodizio | null };
  /** Só de quem reveza horário: o de cada dia. */
  horarios?: Record<string, [string, string]>;
};
/** Troca de horário a cada `semanas` semanas do calendário. */
export type Rodizio = { horarios: [string, string][]; semanas: number };
/** Parte do dia que precisa de gente (Manhã, Tarde...), criada pela empresa. */
export type TurnoDia = { id: string; nome: string; inicio: string; fim: string };
export type Cobertura = { escalados: number; minimo: number; necessario: number; turnos?: Record<string, { escalados: number; minimo: number }> };

export type Problema = { nivel: "erro" | "aviso"; pessoa: string | null; id: string | null; data: string | null; regra: string; mensagem: string };

/** Quem faz 12x36 no cenário. A saída é sempre 12h depois da entrada. */
export type Escala12x36 = { pessoas: string[]; entrada: string; intervalo_min: number };

export type Cenario = {
  contratacoes: { setor: string; quantidade: number; sexo?: string }[];
  remanejamentos: { colaborador: string; destino: string; inicio: string; fim: string }[];
  minimos: Record<string, number>;
  indisponiveis: { colaborador: string; inicio: string; fim: string }[];
  travados: Record<string, Record<string, string>>;
  /** O que havia em cada dia antes da edição, e quando ela foi feita (lib/edicoes.ts). */
  antes?: Record<string, Record<string, { de: string; em: string }>>;
  jornada_40?: boolean;
  /** 42h só neste mês, numa unidade que as Preferências deixam em 40h. */
  jornada_42?: boolean;
  escala_12x36?: Escala12x36 | null;
  /** Réplica: o cenário salvo de onde veio. */
  origem?: { unidade: string; nome: string; ano: number; mes: number } | null;
};

export const CENARIO_VAZIO: Cenario = { contratacoes: [], remanejamentos: [], minimos: {}, indisponiveis: [], travados: {} };
/** Fim da transição da EC 141/2026: daqui em diante a jornada é 40h. */
export const JORNADA_40H_DESDE = { ano: 2027, mes: 12 };

export type AvisoEscala = { tipo: string; texto: string };
export type Escala = {
  unidade: Unidade; status: string; mensagem: string; avisos: AvisoEscala[]; regras: Regras;
  dias: Dia[]; pessoas: Pessoa[]; celulas: Record<string, Record<string, string>>;
  minimo: Record<string, number | number[]>; problemas: Problema[];
  resumo: Record<string, { folgas: number; domingos_folga: number; domingos: number; feriados_trabalhados: number; convocacoes: number; horas_mes: number }>;
  cobertura: Record<string, Record<string, Cobertura>>;
  turnos_dia: TurnoDia[];
  deficit: Record<string, { abaixo_do_minimo: number; abaixo_da_demanda: number; dias_abaixo_do_minimo: number }>;
  custos?: { convocacoes: number; feriados_trabalhados: number; horas_noturnas: number };
  modelo_folga?: ModeloFolga | null;
  /** Só na validação: férias, expediente ou quadro mudaram depois que a grade foi montada. */
  desatualizada?: boolean;
};

export type ChaveRegra = "folgas_semana" | "max_dias_seguidos" | "max_folgas_seguidas" | "domingo_a_cada" | "domingo_mulher_a_cada" | "horas_semana_max" | "horas_dia_max"
  | "horas_semana_max_final" | "horas_dia_max_final" | "interjornada_h" | "intervalo_min_acima_6h" | ChavePreferencia;
export type ChavePreferencia = "margem_demanda" | "evitar_pico" | "evitar_fds" | "evitar_feriado" | "equilibrar_fds" | "pedido_folga"
  | "jornada_40" | "entrada_12x36" | "intervalo_12x36";
/** `folgas_dias`: dias da semana (0 = segunda) em que as folgas semanais têm de cair. */
export type Regras = Record<Exclude<ChaveRegra, ChaveTexto | ChaveSimNao>, number> & Record<ChaveSimNao, boolean> & Record<ChaveTexto, string> & { folgas_dias?: number[] };
type ChaveSimNao = "equilibrar_fds" | "jornada_40";
type ChaveTexto = "entrada_12x36";

/** Dias da semana (0 = segunda) em que a unidade não quer folga, por grupo, e as unidades que usam o modelo. */
export type ModeloFolga = { nome: string; todos: number[]; M: number[]; F: number[]; unidades: string[] };

/** O que a empresa personalizou. `movimento`: como ela chama o que conta por dia ("pedidos", "consultas"...). */
export type Aparencia = { empresa: string; cor: string; logo: string | null; movimento: string; usa_movimento: boolean; tipos_ausencia: string[] };
export const APARENCIA: Aparencia = { empresa: "", cor: "azul", logo: null, movimento: "movimento", usa_movimento: true, tipos_ausencia: [] };
export const maiuscula = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

/** Pessoa do cadastro. `dias`, `ciclico`, `intervalo_min`, `regime` e `rodizio` vêm do turno (null = sem turno). */
export type Colaborador = {
  id: string; nome: string; unidade: string; setor: string | null; cargo: string | null; sexo: string | null; admissao: string | null; turno: string | null;
  dias: Record<string, [string, string]> | null; ciclico: number | null; intervalo_min: number | null; regime: string | null; rodizio: Rodizio | null;
};

/** Telas abertas sem login. */
export const PUBLICAS = ["/entrar", "/definir-senha"];

export type Usuario = { id: number; email: string; nome: string; papel: "admin" | "dp" | "gestora"; papel_nome: string; unidades: string[]; ativo: boolean; pendente: boolean; criado_em: string; ultimo_acesso: string | null; convite_ate?: string | null };

type Opcoes = { metodo?: string; corpo?: unknown; form?: FormData };
/** Falha ao falar com o servidor. A mensagem já vem pronta para a tela. */
export class ErroApi extends Error {}

const SEM_CONEXAO = "Sem conexão com o servidor. Confira a internet e tente de novo.";
const SEM_RESPOSTA = "O servidor não respondeu. Tente de novo em instantes. Se continuar, avise quem cuida do sistema: a API pode estar desligada.";
const VERSAO_ANTIGA = "O servidor está com uma versão mais antiga que esta tela. Avise quem cuida do sistema: é preciso reiniciar a API.";

/** O que dizer quando a resposta veio com erro. O servidor explica em `detail` (erros.py); sem isso, quem respondeu foi o caminho até ele. */
export function mensagemDeErro(status: number, corpo: unknown) {
  const detalhe = (corpo as { detail?: unknown } | null)?.detail;
  if (detalhe === "Not Found" || detalhe === "Method Not Allowed") return VERSAO_ANTIGA;  // API anterior ao erros.py
  if (typeof detalhe === "string") return detalhe;
  if (status === 413) return "O arquivo é grande demais. Divida em partes menores.";
  return status >= 500 ? SEM_RESPOSTA : "O servidor não aceitou o pedido. Recarregue a página e tente de novo.";
}

async function pedir(caminho: string, opcoes?: Opcoes): Promise<Response> {
  const r = await fetch(`/api${caminho}`, {
    method: opcoes?.metodo ?? (opcoes?.corpo || opcoes?.form ? "POST" : "GET"),
    headers: opcoes?.corpo ? { "Content-Type": "application/json" } : undefined,
    body: opcoes?.form ?? (opcoes?.corpo ? JSON.stringify(opcoes.corpo) : undefined),
  }).catch(() => { throw new ErroApi(SEM_CONEXAO); });
  if (r.status === 401 && !PUBLICAS.some((x) => location.pathname.startsWith(x))) {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa: menu e dados recomeçam com a sessão nova
    location.href = `/entrar?volta=${encodeURIComponent(location.pathname)}`;  // sessão acabou: volta ao login
    return new Promise<Response>(() => {});
  }
  if (!r.ok) throw new ErroApi(mensagemDeErro(r.status, await r.json().catch(() => null)));
  return r;
}

export async function api<T>(caminho: string, opcoes?: Opcoes): Promise<T> {
  const r = await pedir(caminho, opcoes);
  return r.json().catch(() => { throw new ErroApi(SEM_RESPOSTA); });  // conexão caiu no meio da resposta
}

/** Resposta que é um arquivo para baixar. */
export const apiArquivo = async (caminho: string, corpo: unknown) => (await pedir(caminho, { corpo })).blob().catch(() => { throw new ErroApi(SEM_CONEXAO); });

/** Manda ao registro do servidor um erro que aconteceu na tela. Devolve o código, ou "" se nem isso deu. */
export const registrarErro = (e: unknown) => api<{ codigo: string }>("/erro-tela", {
  corpo: { mensagem: String(e instanceof Error ? e.stack ?? e.message : e).slice(0, 2000), pagina: location.pathname.slice(0, 200) },
}).then((r) => r.codigo).catch(() => "");

export const num = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("pt-BR"));
/** "hoje às 14:32", "ontem às 05:00", "em 20/12 às 05:00" */
export function quandoFoi(iso: string) {
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5);
  return `${dias === 0 ? "hoje" : dias === 1 ? "ontem" : `em ${dataBR(iso)}`} às ${iso.slice(11, 16)}`;
}
export const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
