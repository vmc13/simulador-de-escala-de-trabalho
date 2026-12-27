import type { Aparencia } from "@/lib/api";

export const NOME = "Quadraturno";

/** Símbolo (um quadro de escala com a folga em destaque) e o nome. Com `aparencia`, o logo e o nome da empresa entram no lugar. */
export function Marca({ compacta, aparencia }: { compacta?: boolean; aparencia?: Aparencia }) {
  const nome = aparencia?.empresa || NOME;
  if (aparencia?.logo) return (
    <span className="flex min-w-0 items-center gap-2 text-marca-escura">
      {/* eslint-disable-next-line @next/next/no-img-element -- imagem enviada pela empresa, guardada como data URL */}
      <img src={aparencia.logo} alt={compacta || !aparencia.empresa ? nome : ""} className={compacta ? "size-7 object-contain" : "h-8 max-w-24 object-contain"} />
      {!compacta && aparencia.empresa && <span className="min-w-0 truncate text-base font-bold tracking-tight">{nome}</span>}
    </span>
  );
  return (
    <span className="flex min-w-0 items-center gap-2 text-marca-escura">
      <svg viewBox="0 0 24 24" className="size-6 shrink-0" role={compacta ? "img" : undefined} aria-label={compacta ? nome : undefined} aria-hidden={!compacta}>
        <rect x="1" y="1" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="13" y="1" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="1" y="13" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="14.25" y="14.25" width="7.5" height="7.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      {!compacta && <span className="min-w-0 truncate text-lg font-bold tracking-tight">{nome}</span>}
    </span>
  );
}
