import { Input } from "@/components/ui/input";

/** Escolhe um nome que já existe ou escreve um novo. */
export function ComSugestao({ id, opcoes, ...props }: { id: string; opcoes: string[] } & React.ComponentProps<typeof Input>) {
  return <><Input list={id} autoComplete="off" {...props} /><datalist id={id}>{opcoes.map((o) => <option key={o} value={o} />)}</datalist></>;
}
