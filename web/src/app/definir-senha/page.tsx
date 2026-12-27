"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Aviso } from "@/components/aviso";
import { Carregando } from "@/components/blocos";
import { TelaAcesso } from "@/components/tela-acesso";
import { api } from "@/lib/api";

type Link_ = { email: string; nome: string; tipo: "convite" | "senha" };

/** Aberta pelo link do e-mail (convite ou troca de senha): a pessoa cria a própria senha. */
function DefinirSenha() {
  const token = useSearchParams().get("token") ?? "";
  const [info, setInfo] = useState<Link_ | null>(null);
  const [invalido, setInvalido] = useState("");
  const [senha, setSenha] = useState("");
  const [repete, setRepete] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api<Link_>(`/auth/link?token=${encodeURIComponent(token)}`).then(setInfo).catch((e) => setInvalido(e.message));
  }, [token]);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (senha !== repete) return setErro("As duas senhas não são iguais.");
    setErro(""); setOcupado(true);
    try {
      await api("/auth/definir-senha", { corpo: { token, senha } });
      await api("/auth/entrar", { corpo: { email: info!.email, senha } });
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa: menu e dados recomeçam com a sessão nova
      location.href = "/escala";
    } catch (x) {
      setErro((x as Error).message);
      setOcupado(false);
    }
  };

  if (invalido) return (
    <TelaAcesso titulo="Link inválido" sub={invalido}>
      <Button className="w-full" render={<Link href="/entrar" />}>Ir para entrar</Button>
    </TelaAcesso>
  );
  if (!info) return <TelaAcesso titulo="Criar senha"><Carregando /></TelaAcesso>;

  return (
    <TelaAcesso titulo={info.tipo === "convite" ? `Olá, ${info.nome.split(" ")[0]}!` : "Criar senha nova"}
      sub={<>Crie a senha para entrar com <b>{info.email}</b>.</>}>
      <form onSubmit={salvar} className="space-y-4">
        {/* campo oculto para o gerenciador de senhas do navegador guardar o par e-mail/senha */}
        <input type="email" autoComplete="username" value={info.email} readOnly hidden />
        <div className="space-y-1.5">
          <Label htmlFor="senha">Senha</Label>
          <Input id="senha" type="password" autoComplete="new-password" required autoFocus minLength={8} value={senha} onChange={(e) => setSenha(e.target.value)} />
          <p className="text-xs text-muted-foreground">Pelo menos 8 caracteres, com letras e números.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="repete">Repita a senha</Label>
          <Input id="repete" type="password" autoComplete="new-password" required value={repete} onChange={(e) => setRepete(e.target.value)} />
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Button type="submit" className="w-full" disabled={ocupado}>Salvar senha e entrar</Button>
      </form>
    </TelaAcesso>
  );
}

export default function Pagina() {
  return <Suspense><DefinirSenha /></Suspense>;
}
