import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig({
  server: {
    host: true, // accessible depuis le réseau local (les copains)
    port: 5173,
    fs: { allow: [repoRoot] }, // pour lire plugins/ et plugins.config.json
  },
  build: { target: "es2022" },
});
