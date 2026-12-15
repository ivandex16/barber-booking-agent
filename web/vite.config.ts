// Configuración de Vite para la web de reservas.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        // El contrato vive en la API (../src/api/contract.ts): web y API usan EXACTAMENTE los mismos tipos.
        "@contract": fileURLToPath(new URL("../src/api/contract.ts", import.meta.url)),
      },
    },
    server: {
      port: 5173,
      // Túneles para probar con WhatsApp real desde el celular (cloudflared tunnel --url http://localhost:5173).
      // Vite rechaza por seguridad los dominios que no conoce; estos son las direcciones temporales de Cloudflare.
      allowedHosts: [".trycloudflare.com"],
      // Permite leer archivos fuera de web/ (el contrato está en ../src/api).
      fs: { allow: [".."] },
      // /api/catalog -> http://localhost:3001/catalog. Así no hace falta CORS en desarrollo.
      proxy: {
        "/api": {
          target: env.API_PROXY_TARGET || "http://localhost:3001",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
  };
});
