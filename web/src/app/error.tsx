"use client";

import { useEffect, useState } from "react";
import { Falha } from "@/components/blocos";
import { registrarErro } from "@/lib/api";

/** A página quebrou: o menu continua, o erro vai para o registro do servidor e dá para tentar de novo. */
export default function ErroDaPagina({ error, retry }: { error: unknown; retry: () => void }) {
  const [codigo, setCodigo] = useState("");
  useEffect(() => { registrarErro(error).then(setCodigo); }, [error]);
  return <Falha erro={`Esta página parou de funcionar. O que você já tinha salvo continua salvo.${codigo && ` Se acontecer de novo, avise quem cuida do sistema (código ${codigo}).`}`} denovo={retry} />;
}
