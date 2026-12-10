import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// O .env não vai mais para o git: na Vercel estas variáveis ficam em Settings → Environment Variables.
// Sem elas o site sobe sem conseguir falar com o Supabase, então o build falha aqui, com aviso claro.
const OBRIGATORIAS = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"];

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === "build" && mode !== "test") {
    const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
    const faltando = OBRIGATORIAS.filter((k) => !env[k]);
    if (faltando.length) {
      throw new Error(`Variáveis de ambiente ausentes: ${faltando.join(", ")}. Configure na Vercel ou no .env local (ver .env.example).`);
    }
  }
  return config(mode);
});

const config = (mode: string) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
});
