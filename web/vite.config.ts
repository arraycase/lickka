import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const api = `http://localhost:${process.env.PORT ?? 8787}`;

export default defineConfig({
  root: here,
  plugins: [react(), tailwindcss()],
  build: { outDir: path.join(here, "dist"), emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { "/api": api, "/files": api, "/mcp": api },
  },
});
