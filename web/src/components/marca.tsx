export const NOME = "Quadraturno";

/** Símbolo (um quadro de escala com a folga em destaque) e o nome. */
export function Marca({ compacta }: { compacta?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-marca-escura">
      <svg viewBox="0 0 24 24" className="size-6 shrink-0" role={compacta ? "img" : undefined} aria-label={compacta ? NOME : undefined} aria-hidden={!compacta}>
        <rect x="1" y="1" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="13" y="1" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="1" y="13" width="10" height="10" rx="2.5" fill="currentColor" />
        <rect x="14.25" y="14.25" width="7.5" height="7.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      {!compacta && <span className="text-lg font-bold tracking-tight">{NOME}</span>}
    </span>
  );
}
