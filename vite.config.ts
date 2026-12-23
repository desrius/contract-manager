import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: [
    { find: /^@desrius\/app-shell$/, replacement: fileURLToPath(new URL("../imantas-platform/packages/app-shell/src/index.tsx", import.meta.url)) },
    { find: /^@desrius\/app-shell\/styles\.css$/, replacement: fileURLToPath(new URL("../imantas-platform/packages/app-shell/src/styles.css", import.meta.url)) },
    { find: /^@desrius\/app-config$/, replacement: fileURLToPath(new URL("../imantas-platform/packages/app-config/src/index.ts", import.meta.url)) },
    { find: /^@desrius\/design-tokens\/styles\.css$/, replacement: fileURLToPath(new URL("../imantas-platform/packages/design-tokens/src/styles.css", import.meta.url)) }
  ] },
  server: {
    proxy: {
      "/api": "http://localhost:8787"
    }
  }
});

