import { join } from "node:path";
import { describeError } from "@gloubi/shared";
import { startGloubi } from "./app.js";
import { ROOT } from "./loader.js";

// Un plugin peut lancer du code hors des callbacks protégés (setTimeout…).
// On journalise au lieu de laisser le processus mourir : le jeu continue.
process.on("uncaughtException", (err) => console.error("[gloubi] exception non rattrapée :", describeError(err)));
process.on("unhandledRejection", (err) => console.error("[gloubi] promesse rejetée non gérée :", describeError(err)));

const port = Number(process.env.PORT ?? 2567);
await startGloubi({
  port,
  dbPath: process.env.GLOUBI_DB ?? join(ROOT, "data/gloubi.sqlite"),
  serveClient: process.env.GLOUBI_SERVE_CLIENT !== "0",
  version: process.env.GLOUBI_VERSION ?? "dev",
});
console.log(`[gloubi] prêt : http://localhost:${port} (WebSocket sur le même port)`);
