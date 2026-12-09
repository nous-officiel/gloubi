import { existsSync } from "node:fs";
import { join } from "node:path";
import { matchMaker, Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import type { LoadReport } from "@gloubi/shared";
import express from "express";
import { loadPlugins, printReport, ROOT } from "./loader.js";
import { WorldRoom } from "./room.js";
import { Runtime } from "./runtime.js";
import { Database } from "./store.js";

export interface StartOptions {
  port: number;
  /** Fichier SQLite, ou ":memory:". */
  dbPath: string;
  /** Sert le client buildé (packages/client/dist) sur le même port. */
  serveClient: boolean;
  version: string;
}

export interface Gloubi {
  runtime: Runtime;
  report: LoadReport;
  stop(): Promise<void>;
}

/** Démarre le serveur complet : plugins, monde, HTTP + WebSocket sur un seul port. */
export async function startGloubi(opts: StartOptions): Promise<Gloubi> {
  const db = new Database(opts.dbPath);
  const runtime = new Runtime(db);
  const report = await loadPlugins(runtime);
  printReport(report);

  const clientDist = join(ROOT, "packages/client/dist");
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: false,
    express: (app) => {
      app.get("/version", (_req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.json({ version: opts.version });
      });
      if (opts.serveClient && existsSync(clientDist)) app.use(express.static(clientDist));
    },
  });
  // Arrêt (SIGTERM d'un déploiement, Ctrl+C…) : Colyseus ferme les salles, puis on sauvegarde.
  server.onShutdown(() => db.close());
  WorldRoom.runtime = runtime;
  server.define("world", WorldRoom);
  await server.listen(opts.port);
  await matchMaker.createRoom("world", {});

  return {
    runtime,
    report,
    async stop() {
      await server.gracefullyShutdown(false);
      db.close();
    },
  };
}
