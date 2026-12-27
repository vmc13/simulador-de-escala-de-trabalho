import Link from "next/link";
import { Vazio } from "@/components/blocos";
import { Button } from "@/components/ui/button";

export default function NaoEncontrada() {
  return <Vazio texto="Esta página não existe. Use o menu ou a busca para achar o que precisa." acao={<Button nativeButton={false} render={<Link href="/" />}>Ir para o Início</Button>} />;
}
