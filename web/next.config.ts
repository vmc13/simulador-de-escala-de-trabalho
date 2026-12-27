import type { NextConfig } from "next";

// O Python (FastAPI) roda em 127.0.0.1:8000; o navegador fala só com o Next, que repassa /api.
const API = process.env.API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Imagem Docker enxuta: só o servidor e o que ele usa.
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  rewrites() {
    return [{ source: "/api/:caminho*", destination: `${API}/api/:caminho*` }];
  },
};

export default nextConfig;
