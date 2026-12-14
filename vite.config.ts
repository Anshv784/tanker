import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis" },
  server: { port: 5202, proxy: { "/api": { target: process.env.API ?? "https://tanker.anshv784.workers.dev", changeOrigin: true } } },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 900,
  },
});
