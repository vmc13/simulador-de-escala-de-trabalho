"use client";

/** Último recurso, quando nem o menu abre. Sem estilos nem componentes do sistema: eles podem ser a causa. */
export default function ErroGeral() {
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, textAlign: "center" }}>
        <title>O sistema não abriu</title>
        <div style={{ padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>O sistema não abriu</h1>
          <p>O que você já tinha salvo continua salvo.</p>
          {/* recarga completa: aqui o roteador do Next também pode ter parado */}
          <button type="button" onClick={() => location.reload()} style={{ font: "inherit", padding: "8px 16px", cursor: "pointer" }}>Recarregar</button>
        </div>
      </body>
    </html>
  );
}
