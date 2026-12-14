import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The bridge serves the built UI at /ui/.
export default defineConfig({
  base: "/ui/",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", rollupOptions: { input: ["index.html", "premiere.html"] } },
});
