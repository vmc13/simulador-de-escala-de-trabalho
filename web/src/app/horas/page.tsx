"use client";

import { PaginaRegras } from "@/components/pagina-regras";
import { GRUPOS_HORAS } from "@/components/regra";

export default function Pagina() {
  return <PaginaRegras grupos={GRUPOS_HORAS} />;
}
