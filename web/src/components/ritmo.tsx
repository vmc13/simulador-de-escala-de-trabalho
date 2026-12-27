import { cn } from "cn";
import { familia, volta, type Turno } from "@/lib/turno";

/** Duas semanas do tipo de escala, em quadradinhos: escuro trabalha, verde folga. Nas escalas por semana é só um exemplo de dias. */
export function Ritmo({ turno, className }: { turno: Pick<Turno, "tipo" | "variavel"> & { dias?: Turno["dias"] }; className?: string }) {
  const f = familia(turno);
  const [a, n] = turno.tipo ? volta(turno.tipo) : [5, 7];
  const folgaVariavel = [[2, 5, 0], [6, 3, 1]].map((s) => s.slice(0, n - a));  // dias diferentes em cada semana
  const trabalha = (i: number) => f === "fixo" ? (turno.dias ? i % 7 in turno.dias : i % 7 < 5)
    : f === "semana" ? !(n - a > 3 ? i % 7 >= a : folgaVariavel[Math.floor(i / 7)].includes(i % 7)) : i % n < a;
  const dias = Array.from({ length: 14 }, (_, i) => trabalha(i));
  return (
    <div role="img" aria-label={`Exemplo de 14 dias: ${dias.map((t) => (t ? "trabalha" : "folga")).join(", ")}`} className={cn("flex gap-0.5", className)}>
      {dias.map((t, i) => <span key={i} className={cn("flex h-5 min-w-0 flex-1 items-center justify-center rounded-sm text-[10px] font-semibold", i === 7 && "ml-1.5", t ? "bg-marca/25" : "bg-emerald-100 text-emerald-800")}>{!t && "F"}</span>)}
    </div>
  );
}
