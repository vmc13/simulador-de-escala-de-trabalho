import {
  CalendarCheck, CalendarDays, CalendarHeart, CalendarOff, CalendarX2, ChartLine, Clock, FolderOpen, Gauge, History, House, MapPin, Palette, Repeat, Sunrise,
  SlidersHorizontal, Tags, TreePalm, Upload, UserCog, Users, UsersRound,
} from "lucide-react";
import type { Aparencia, Usuario } from "@/lib/api";

type Papel = Usuario["papel"];
/** `sub`: a frase curta do topo da página. `busca`: outras palavras que levam a ela. `mes`: a página mostra uma unidade num mês (barra no topo). */
export type Item = { href: string; rotulo: string; sub: string; busca: string; icone: typeof Users; papeis?: Papel[]; mes?: boolean };
export type GrupoMenu = { titulo: string; itens: Item[] };

const ADMIN: Papel[] = ["admin"], DP: Papel[] = ["admin", "dp"];

/** O menu inteiro. Página nova = uma linha aqui: menu, busca, título e permissão saem todos desta lista. */
export const menu = (a: Aparencia): GrupoMenu[] => [
  { titulo: "", itens: [
    { href: "/", rotulo: "Início", sub: "", busca: "home painel resumo passos", icone: House },
    { href: "/importar", rotulo: "Importar planilhas", sub: "Traga seus dados de outro sistema, do Excel ou com ajuda de IA.", busca: "dados excel csv modelo ia chatgpt subir upload", icone: Upload, papeis: ADMIN },
  ] },
  { titulo: "Escala", itens: [
    { href: "/escala", rotulo: "Escala do mês", sub: "Quem trabalha e quem folga em cada dia.", busca: "grade gerar imprimir excel exportar 12x36 contratar remanejar", icone: CalendarDays, mes: true },
    { href: "/cenarios", rotulo: "Escalas salvas", sub: "Abra, compare, copie ou aprove.", busca: "cenários versões aprovar comparar replicar histórico", icone: FolderOpen, mes: true },
  ] },
  { titulo: "Equipe", itens: [
    { href: "/pessoas", rotulo: "Pessoas e turnos", sub: "Quem trabalha, onde e em que horário.", busca: "funcionários colaboradores equipe horário jornada cadastro admissão demissão", icone: Users },
    { href: "/ferias", rotulo: "Férias e afastamentos", sub: "Dias em que a pessoa não pode ser escalada.", busca: "atestado licença ausência falta", icone: TreePalm },
    { href: "/pedidos", rotulo: "Pedidos de folga", sub: "Dias em que a pessoa prefere folgar.", busca: "preferência troca solicitação", icone: CalendarHeart },
    { href: "/unidades", rotulo: "Unidades", sub: "Lojas, filiais ou locais de trabalho.", busca: "loja filial local posto escritório ativar", icone: MapPin, papeis: ADMIN },
    { href: "/setores", rotulo: "Setores", sub: "Os grupos em que a equipe se divide.", busca: "departamento área renomear", icone: Tags, papeis: DP },
  ] },
  { titulo: "Regras da escala", itens: [
    { href: "/tipos", rotulo: "Tipos de escala", sub: "5x2, 4x3, 12x36, 24x72, 4x2 ou o seu próprio, por setor ou por pessoa.", busca: "plantão rodízio revezamento turno 6x1 5x1 4x4 24x48 regime jornada", icone: Repeat, papeis: DP },
    { href: "/turnos", rotulo: "Turnos do dia", sub: "Manhã, tarde, noite: as partes do dia que precisam de gente.", busca: "abertura fechamento madrugada período horário cobertura", icone: Sunrise, papeis: ADMIN },
    { href: "/minimos", rotulo: "Mínimo de pessoas", sub: "Quantas pessoas cada setor precisa por dia e por turno.", busca: "cobertura quantidade equipe necessária", icone: UsersRound, papeis: ADMIN },
    { href: "/folgas", rotulo: "Folgas e domingos", sub: "Quantas folgas por semana e de quanto em quanto tempo no domingo.", busca: "5x2 descanso semanal dias seguidos repouso lei clt", icone: CalendarCheck, papeis: ADMIN },
    { href: "/horas", rotulo: "Horas e intervalos", sub: "Limite de horas, descanso entre dias e pausa no turno.", busca: "jornada 42h 40h interjornada almoço clt noturno", icone: Clock, papeis: ADMIN },
    { href: "/dias-sem-folga", rotulo: "Dias sem folga", sub: "Dias da semana em que você quer a equipe completa.", busca: "bloquear sexta sábado", icone: CalendarX2, papeis: ADMIN },
    { href: "/feriados", rotulo: "Feriados e fechamentos", sub: "Datas especiais e dias em que não se trabalha.", busca: "feriado municipal estadual expediente fechar inventário", icone: CalendarOff, papeis: DP },
    { href: "/preferencias", rotulo: "Preferências", sub: "Como o sistema escolhe entre as escalas possíveis.", busca: "evitar pico fim de semana dividir 12x36 margem", icone: SlidersHorizontal, papeis: ADMIN },
  ] },
  ...(a.usa_movimento ? [{ titulo: "Movimento", itens: [
    { href: "/previsao", rotulo: `Previsão de ${a.movimento}`, sub: "O que esperar de cada dia e quanta gente é preciso.", busca: "movimento demanda pico futuro", icone: ChartLine, mes: true },
    { href: "/historico", rotulo: `Histórico de ${a.movimento}`, sub: "O que aconteceu em cada dia.", busca: "movimento passado gráfico vendas", icone: History, mes: true },
    { href: "/produtividade", rotulo: "Produtividade", sub: `Quanto de ${a.movimento} uma pessoa atende por dia.`, busca: "movimento capacidade por pessoa rendimento", icone: Gauge, papeis: ADMIN },
  ] }] : []),
  { titulo: "Sistema", itens: [
    { href: "/personalizar", rotulo: "Personalizar", sub: "Nome, logo, cor e palavras do seu jeito.", busca: "marca aparência tema configurações ausência", icone: Palette, papeis: ADMIN },
    { href: "/usuarios", rotulo: "Usuários", sub: "Quem entra no sistema e o que pode fazer.", busca: "acesso senha convite permissão login", icone: UserCog, papeis: ADMIN },
  ] },
];

export const pode = (i: Item, papel?: Papel) => !i.papeis || (!!papel && i.papeis.includes(papel));
export const aqui = (href: string, caminho: string) => (href === "/" ? caminho === "/" : caminho === href || caminho.startsWith(`${href}/`));
const limpo = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
/** Todas as palavras digitadas aparecem no nome, na frase ou nas palavras de busca. */
export const combina = (i: Item, texto: string) => limpo(texto).split(/\s+/).every((p) => limpo(`${i.rotulo} ${i.sub} ${i.busca}`).includes(p));
