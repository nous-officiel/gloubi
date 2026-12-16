import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  server: {
    host: true, // accessible depuis le réseau local (les copains)
    port: 5173,
    proxy: { "/api/plugins": "http://127.0.0.1:2567" },
    fs: { allow: [repoRoot] }, // pour lire plugins/ et plugins.config.json
  },
  build: {
    target: "es2022",
    rolldownOptions: { input: ["index.html", "gloubios.html"] },
  },
  plugins: [
    {
      // plugins/ est hors de la racine Vite : sans ça, un nouveau dossier de
      // plugin n'est pas détecté par import.meta.glob avant un redémarrage.
      name: "gloubi-watch-plugins",
      configureServer(server) {
        server.watcher.add([`${repoRoot}plugins`, `${repoRoot}plugins.config.json`]);
      },
    },
  ],
});
