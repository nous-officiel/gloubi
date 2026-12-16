import { existsSync } from "node:fs";
import { join } from "node:path";
import { matchMaker, Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { CODE_COMPTE_AILLEURS, CODE_COMPTE_FUSIONNE, type LoadReport } from "@gloubi/shared";
import express from "express";
import { Authentification, type Fournisseur, lireFournisseurs } from "./auth.js";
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
  /** Fournisseurs OIDC (défaut : lus dans les variables d'environnement, voir auth.ts). */
  fournisseurs?: Fournisseur[];
  /** Adresse publique du jeu (défaut : GLOUBI_URL). */
  urlPublique?: string;
}

export interface Gloubi {
  runtime: Runtime;
  report: LoadReport;
  auth: Authentification;
  stop(): Promise<void>;
}

/** Démarre le serveur complet : plugins, monde, HTTP + WebSocket sur un seul port. */
export async function startGloubi(opts: StartOptions): Promise<Gloubi> {
  const db = new Database(opts.dbPath);
  const runtime = new Runtime(db);
  const api = express.Router();
  const report = await loadPlugins(runtime, api);
  printReport(report);

  let fournisseurs = opts.fournisseurs;
  if (!fournisseurs) {
    const lu = lireFournisseurs();
    for (const e of lu.erreurs) console.error(`[gloubi] connexion OIDC : ${e}`);
    fournisseurs = lu.fournisseurs;
  }
  const urlPublique = opts.urlPublique ?? (process.env.GLOUBI_URL?.trim() || undefined);
  const auth = new Authentification({
    comptes: runtime.comptes,
    fournisseurs,
    urlPublique,
    // Un invité rejoint un compte existant : personne ne doit jouer avec l'un ou l'autre pendant
    // que les plugins fusionnent (ils gardent en mémoire l'état des joueurs en jeu).
    async fusion(de, vers) {
      for (const [compte, code] of [[de, CODE_COMPTE_FUSIONNE], [vers, CODE_COMPTE_AILLEURS]] as const) {
        for (const id of runtime.joueursDuCompte(compte)) runtime.clientOf(id)?.leave(code, "compte fusionné");
      }
      for (let i = 0; i < 50 && (runtime.joueursDuCompte(de).length || runtime.joueursDuCompte(vers).length); i++) {
        await new Promise((r) => setTimeout(r, 40));
      }
      runtime.host.emit("compte:fusion", { de, vers });
    },
  });
  if (auth.actif) {
    console.log(`[gloubi] connexion OIDC : ${fournisseurs.map((f) => `${f.nom} (${f.issuer.href})`).join(", ")}`);
    if (!urlPublique) console.warn("[gloubi] connexion OIDC : GLOUBI_URL absent, l'adresse de retour est déduite de chaque requête (bien en local, pas en production)");
  }

  const clientDist = join(ROOT, "packages/client/dist");
  const server = new Server({
    transport: new WebSocketTransport(),
    greet: false,
    express: (app) => {
      app.get("/version", (_req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.json({ version: opts.version });
      });
      app.use(auth.router());
      app.use("/api/plugins", express.json({ limit: "2kb" }), api);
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
    auth,
    async stop() {
      await server.gracefullyShutdown(false);
      db.close();
    },
  };
}
