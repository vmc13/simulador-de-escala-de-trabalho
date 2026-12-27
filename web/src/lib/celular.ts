import { useSyncExternalStore } from "react";

const CONSULTA = "screen and (max-width: 767px)";  // abaixo do `md` do Tailwind; `screen`: no papel sai sempre a grade
const assinar = (f: () => void) => { const m = matchMedia(CONSULTA); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };

/** Tela de celular? Só para trocar de componente; para esconder ou reorganizar, use as classes `md:`. */
export const useCelular = () => useSyncExternalStore(assinar, () => matchMedia(CONSULTA).matches, () => false);
