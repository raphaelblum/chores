import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base './' is required: behind the HA ingress the app lives under a path
// prefix that is only known at runtime, so every URL has to be relative.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    port: Number(process.env.PORT ?? 5173),
    proxy: { "/api": `http://localhost:${process.env.API_PORT ?? 8099}` },
  },
});
