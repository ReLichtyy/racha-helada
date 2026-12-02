import { defineConfig } from "vite";

// GitHub Pages sirve el sitio desde /racha-helada/ y la carpeta docs/ de main.
export default defineConfig({
  base: "./",
  build: {
    outDir: "../docs",
    emptyOutDir: true,
  },
});
