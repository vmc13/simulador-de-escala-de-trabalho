"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Aviso } from "@/components/aviso";
import { TelaAcesso } from "@/components/tela-acesso";
import { api } from "@/lib/api";

/** Entrar com e-mail e senha; "Esqueci a senha" manda um link de troca para o e-mail. */
function Entrar() {
  const volta = useSearchParams().get("volta");
  const [modo, setModo] = useState<"entrar" | "esqueci" | "enviado">("entrar");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(""); setOcupado(true);
    try {
      if (modo === "entrar") {
        await api("/auth/entrar", { corpo: { email, senha } });
        // Só volta para caminhos internos (nunca para outro site).
        location.href = volta?.startsWith("/") && !volta.startsWith("//") ? volta : "/escala";
        return;
      }
      await api("/auth/esqueci", { corpo: { email } });
      setModo("enviado");
    } catch (x) {
      setErro((x as Error).message);
    }
    setOcupado(false);
  };

  if (modo === "enviado") return (
    <TelaAcesso titulo="Confira seu e-mail" sub={<>Se <b>{email}</b> tiver acesso, chega um link para criar uma senha nova. O link vale 1 hora.</>}>
      <Button variant="outline" className="w-full" onClick={() => setModo("entrar")}>Voltar para entrar</Button>
    </TelaAcesso>
  );

  return (
    <TelaAcesso titulo={modo === "entrar" ? "Entrar" : "Esqueci a senha"}
      sub={modo === "esqueci" ? "Informe seu e-mail da empresa. Enviamos um link para criar uma senha nova." : "Use seu e-mail da empresa."}>
      <form onSubmit={enviar} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail</Label>
          <Input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="nome@empresa.com.br" />
        </div>
        {modo === "entrar" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="senha">Senha</Label>
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setModo("esqueci"); setErro(""); }}>Esqueci a senha</button>
            </div>
            <Input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
          </div>
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Button type="submit" className="w-full" disabled={ocupado}>{modo === "entrar" ? "Entrar" : "Enviar link"}</Button>
        {modo === "esqueci" && <Button type="button" variant="ghost" className="w-full" onClick={() => setModo("entrar")}>Voltar</Button>}
      </form>
      {modo === "entrar" && <p className="text-xs text-muted-foreground">Sem acesso? Peça um convite a um administrador.</p>}
    </TelaAcesso>
  );
}

export default function Pagina() {
  return <Suspense><Entrar /></Suspense>;
}
