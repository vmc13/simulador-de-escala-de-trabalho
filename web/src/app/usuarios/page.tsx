"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Ellipsis, KeyRound, MailPlus, Pencil, Search, UserCheck, UserMinus, UserPlus } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Aviso } from "@/components/aviso";
import { Carregando, Vazio } from "@/components/blocos";
import { Cabecalho } from "@/components/cabecalho";
import { Segmentado } from "@/components/segmentado";
import { iniciais, useSelecao } from "@/components/shell";
import { api, quandoFoi, type Usuario } from "@/lib/api";

type Lista = { usuarios: Usuario[]; papeis: Record<string, string>; email_configurado: boolean };
type Envio = { enviado: boolean; link: string | null };
type Papel = Usuario["papel"];

const PAPEL: Record<Papel, { pode: string; avatar: string }> = {
  admin: { pode: "Faz tudo, inclusive Configurações e Usuários.", avatar: "bg-marca-escura text-white" },
  dp: { pode: "Monta, salva e aprova escalas de todas as unidades. Lança férias e pedidos de folga.", avatar: "bg-tinta text-white" },
  gestora: { pode: "Só consulta as unidades escolhidas e lança os pedidos de folga da equipe.", avatar: "bg-accent text-marca-escura" },
};

type Situacao = "ativo" | "pendente" | "desativado";
const situacaoDe = (u: Usuario): Situacao => (!u.ativo ? "desativado" : u.pendente ? "pendente" : "ativo");
/** "26/12 às 14:32" */
const diaHora = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} às ${iso.slice(11, 16)}`;
const venceu = (u: Usuario) => !u.convite_ate || new Date(u.convite_ate) < new Date();

/** Usuários do sistema: convidar por e-mail, mudar perfil e unidades, desativar. Só administrador. */
export default function Usuarios() {
  const { todasUnidades: unidades, usuario: eu } = useSelecao();
  const [lista, setLista] = useState<Lista | null>(null);
  const [erro, setErro] = useState("");
  const [filtro, setFiltro] = useState<"todos" | Situacao>("todos");
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<Usuario | "novo" | null>(null);
  const [desativando, setDesativando] = useState<Usuario | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ler = () => api<Lista>("/usuarios").then((l) => { setLista(l); setErro(""); }).catch((e) => setErro(e.message));
  useEffect(() => { ler(); }, []);

  const resultado = (r: Envio, oque: string, para: string) => {
    if (r.enviado) toast.success(`${oque} enviado para ${para}.`);
    else if (r.link) setLink(r.link);
    else toast.error("O acesso foi criado, mas o e-mail não saiu. Abra o menu ⋯ da pessoa e use Reenviar convite.", { duration: 10000 });
  };
  const rodar = async (f: () => Promise<unknown>) => {
    setOcupado(true);
    try { await f(); return true; } catch (e) { toast.error((e as Error).message); return false; } finally { setOcupado(false); }
  };
  const reenviar = (u: Usuario) => rodar(async () => {
    resultado(await api<Envio>(`/usuarios/${u.id}/reenviar`, { corpo: {} }), u.pendente ? "Convite" : "Link para trocar a senha", u.email);
    await ler();
  });
  const ativar = (u: Usuario, ativo: boolean) => rodar(async () => {
    await api(`/usuarios/${u.id}`, { metodo: "PUT", corpo: { ativo } });
    toast.success(ativo ? `${u.nome} voltou a ter acesso.` : `${u.nome} não acessa mais o sistema.`);
    await ler();
  });

  if (eu && eu.papel !== "admin") return <Aviso tipo="erro">Só administradores gerenciam usuários.</Aviso>;
  if (!lista) return erro
    ? <Vazio texto={`Não consegui abrir os usuários. ${erro}`} acao={<Button variant="outline" onClick={ler}>Tentar de novo</Button>} />
    : <Carregando />;

  const conta = (s: Situacao) => lista.usuarios.filter((u) => situacaoDe(u) === s).length;
  const termo = busca.trim().toLowerCase();
  const visiveis = lista.usuarios.filter((u) => (filtro === "todos" || situacaoDe(u) === filtro)
    && (!termo || [u.nome, u.email, ...u.unidades].some((x) => x.toLowerCase().includes(termo))));
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Cabecalho titulo="Usuários" sub="Quem entra no sistema e o que cada pessoa pode fazer."
        acao={<Button onClick={() => setEditando("novo")}><UserPlus /> Convidar pessoa</Button>} />
      {!lista.email_configurado && (
        <Aviso tipo="info">O envio de e-mail não está configurado. Ao convidar, o sistema mostra o link para você mandar à pessoa.</Aviso>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-full overflow-x-auto">
          <Segmentado rotulo="Situação" valor={filtro} aoMudar={(v) => setFiltro(v as typeof filtro)} opcoes={[
            { valor: "todos", rotulo: `Todos ${lista.usuarios.length}` }, { valor: "ativo", rotulo: `Ativos ${conta("ativo")}` },
            { valor: "pendente", rotulo: `Convite enviado ${conta("pendente")}` }, { valor: "desativado", rotulo: `Desativados ${conta("desativado")}` },
          ]} />
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Buscar usuário" placeholder="Nome, e-mail ou unidade" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
      </div>

      {visiveis.length === 0
        ? <Vazio texto="Ninguém aqui com esse filtro." acao={<Button variant="outline" onClick={() => { setFiltro("todos"); setBusca(""); }}>Mostrar todos</Button>} />
        : (
          <ul className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
            {visiveis.map((u) => (
              <li key={u.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3.5 md:grid-cols-[auto_1.5fr_1.1fr_1.1fr_auto]">
                <span aria-hidden className={cn("flex size-10 items-center justify-center rounded-full text-sm font-semibold", u.ativo ? PAPEL[u.papel].avatar : "bg-muted text-muted-foreground")}>{iniciais(u.nome)}</span>
                <div className="min-w-0">
                  <div className={cn("flex items-center gap-1.5 font-medium", !u.ativo && "text-muted-foreground")}><span className="truncate">{u.nome}</span>{u.id === eu?.id && <Badge variant="secondary">você</Badge>}</div>
                  <div className="truncate text-sm text-muted-foreground">{u.email}</div>
                </div>
                <div className="col-start-2 min-w-0 text-sm md:col-start-auto">
                  <div>{u.papel_nome}</div>
                  <div className="text-muted-foreground">{u.papel === "gestora" ? u.unidades.join(", ") : "Todas as unidades"}</div>
                </div>
                <div className="col-start-2 text-sm md:col-start-auto"><Status u={u} /></div>
                <div className="col-start-3 row-start-1 md:col-start-auto md:row-start-auto">
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon" disabled={ocupado} aria-label={`Ações de ${u.nome}`}><Ellipsis /></Button>} />
                    <DropdownMenuContent align="end" className="min-w-56">
                      {u.ativo ? <>
                        <DropdownMenuItem onClick={() => setEditando(u)}><Pencil /> Editar perfil e unidades</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => reenviar(u)}>{u.pendente ? <><MailPlus /> Reenviar convite</> : <><KeyRound /> Enviar link para trocar a senha</>}</DropdownMenuItem>
                        {u.id !== eu?.id && <><DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => setDesativando(u)}><UserMinus /> {u.pendente ? "Cancelar convite" : "Desativar acesso"}</DropdownMenuItem></>}
                      </> : <DropdownMenuItem onClick={() => ativar(u, true)}><UserCheck /> Reativar acesso</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            ))}
          </ul>
        )}

      {editando && <FormUsuario key={editando === "novo" ? 0 : editando.id} u={editando === "novo" ? null : editando} papeis={lista.papeis} porEmail={lista.email_configurado}
        unidades={unidades.map((x) => x.nome)} fechar={() => setEditando(null)}
        salvo={(email, r) => { setEditando(null); ler(); if (r) resultado(r, "Convite", email); else toast.success("Alterações salvas."); }} />}

      <Dialog open={!!desativando} onOpenChange={(o) => !o && setDesativando(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{desativando?.pendente ? `Cancelar o convite de ${desativando.nome}?` : `Desativar o acesso de ${desativando?.nome}?`}</DialogTitle>
            <DialogDescription>{desativando?.pendente ? "O link que a pessoa recebeu para de funcionar." : "A pessoa sai do sistema na hora e não consegue mais entrar. As escalas salvas continuam."} Dá para reativar depois.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDesativando(null)}>Voltar</Button>
            <Button variant="destructive" disabled={ocupado} onClick={async () => { if (desativando && await ativar(desativando, false)) setDesativando(null); }}>{desativando?.pendente ? "Cancelar convite" : "Desativar acesso"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!link} onOpenChange={(o) => !o && setLink(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mande este link para a pessoa</DialogTitle>
            <DialogDescription>É com ele que a pessoa cria a senha. Vale 48 horas (convite) ou 1 hora (troca de senha) e só funciona uma vez.</DialogDescription>
          </DialogHeader>
          <Input readOnly aria-label="Link" value={link ?? ""} onFocus={(e) => e.target.select()} />
          <DialogFooter>
            <Button onClick={() => navigator.clipboard.writeText(link ?? "").then(() => toast.success("Link copiado."), () => toast.error("Não consegui copiar. Selecione o link e use Ctrl+C."))}><Copy /> Copiar link</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Status({ u }: { u: Usuario }) {
  const s = situacaoDe(u);
  const [cor, titulo, detalhe] = s === "desativado" ? ["bg-muted-foreground/40", "Desativado", "Sem acesso"]
    : s === "pendente" ? (venceu(u) ? ["bg-red-500", "Convite vencido", "Reenvie pelo menu ⋯"] : ["bg-amber-500", "Convite enviado", `Vale até ${diaHora(u.convite_ate!)}`])
    : ["bg-emerald-500", "Ativo", u.ultimo_acesso ? `Entrou ${quandoFoi(u.ultimo_acesso)}` : "Ainda não entrou"];
  return <>
    <div className="flex items-center gap-1.5"><span className={cn("size-2 shrink-0 rounded-full", cor)} />{titulo}</div>
    <div className="text-muted-foreground">{detalhe}</div>
  </>;
}

function FormUsuario({ u, papeis, unidades, porEmail, fechar, salvo }: {
  u: Usuario | null; papeis: Record<string, string>; unidades: string[]; porEmail: boolean; fechar: () => void; salvo: (email: string, r?: Envio) => void;
}) {
  const [nome, setNome] = useState(u?.nome ?? "");
  const [email, setEmail] = useState(u?.email ?? "");
  const [papel, setPapel] = useState<Papel>(u?.papel ?? "gestora");
  const [uns, setUns] = useState<string[]>(u?.unidades ?? []);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const semLoja = papel === "gestora" && !uns.length;
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (semLoja) return setErro("Escolha pelo menos uma unidade.");
    // Só a parte antes do @ também serve: o domínio é sempre o da empresa.
    const endereco = email.trim();
    setErro(""); setOcupado(true);
    try {
      if (u) { await api(`/usuarios/${u.id}`, { metodo: "PUT", corpo: { nome, papel, unidades: uns } }); salvo(u.email); }
      else salvo(endereco, await api<Envio>("/usuarios", { corpo: { nome, email: endereco, papel, unidades: uns } }));
    } catch (x) { setErro((x as Error).message); setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{u ? `Editar ${u.nome}` : "Convidar pessoa"}</DialogTitle>
          <DialogDescription>{u ? "A mudança vale na hora." : porEmail ? "A pessoa recebe um e-mail e cria a própria senha." : "Você recebe um link para mandar à pessoa, e ela cria a própria senha."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={salvar} className="space-y-4">
          <div className="space-y-1.5"><Label htmlFor="nome">Nome</Label><Input id="nome" required maxLength={80} pattern=".*\S.*" title="Escreva o nome da pessoa" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail da empresa</Label>
            <Input id="email" type="email" required inputMode="email" autoCapitalize="none" disabled={!!u} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@empresa.com.br" />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">O que a pessoa pode fazer?</legend>
            <div className="space-y-2">
              {(Object.keys(papeis) as Papel[]).toReversed().map((p) => (
                <label key={p} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring", p === papel ? "border-primary bg-accent/60" : "hover:bg-muted")}>
                  <input type="radio" name="papel" className="mt-0.5 accent-primary" checked={p === papel} onChange={() => { setPapel(p); setErro(""); }} />
                  <span><span className="block font-medium">{papeis[p]}</span><span className="text-muted-foreground">{PAPEL[p].pode}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          {papel === "gestora" && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Quais unidades essa pessoa vê?</legend>
              <div className="flex flex-wrap gap-1.5">
                {unidades.map((n) => {
                  const on = uns.includes(n);
                  return <button key={n} type="button" aria-pressed={on} onClick={() => { setUns(on ? uns.filter((x) => x !== n) : [...uns, n]); setErro(""); }}
                    className={cn("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{n}</button>;
                })}
              </div>
            </fieldset>
          )}
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar}>Cancelar</Button>
            <Button type="submit" disabled={ocupado}>{ocupado ? "Aguarde…" : u ? "Salvar" : porEmail ? "Enviar convite" : "Criar convite"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
