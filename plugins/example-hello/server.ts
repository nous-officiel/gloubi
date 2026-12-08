/**
 * ============================================================
 *  PLUGIN D'EXEMPLE — `pnpm new-plugin mon-idee` en crée un neuf.
 * ============================================================
 *
 * Ce que fait ce plugin :
 *  - souhaite la bienvenue à chaque joueur, avec son nombre de visites
 *    (gardé en base, donc conservé entre les redémarrages) ;
 *  - quand un joueur appuie sur H, tout le monde voit « X fait coucou ».
 *
 * Règles d'or :
 *  - Les types du cœur s'importent avec `import type`.
 *  - Si ton code lève une exception, SEUL ton plugin est désactivé
 *    (message clair dans la console et dans le HUD). Le jeu continue.
 *  - Passe par ctx.on / ctx.onMessage : ce qui tourne ailleurs
 *    (setTimeout, setInterval…) n'est pas protégé.
 */
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";

/*
 * (Facultatif) Déclarer un nouvel événement par "declaration merging" :
 * n'importe quel plugin pourra l'écouter avec ctx.on("hello:waved", …), typé.
 */
declare module "@gloubi/shared" {
  interface GameEvents {
    "hello:waved": { id: string; name: string };
  }
}

export default function setup(ctx: ServerContext) {
  ctx.log("chargé !"); // affiche "[example-hello] chargé !" dans le terminal du serveur

  // --- ÉVÉNEMENTS du cœur : "world:ready", "player:join", "player:leave", "tick" ---
  ctx.on("player:join", ({ id, name }) => {
    // ctx.store : clé -> valeur JSON, propre à ce plugin, conservé en base.
    const visits = (ctx.store.get<number>(`visits:${name}`) ?? 0) + 1;
    ctx.store.set(`visits:${name}`, visits);

    // sendTo : message vers le client.ts de CE plugin, chez un seul joueur.
    ctx.sendTo(id, "welcome", { text: `Bienvenue ${name} ! (visite n°${visits})` });
  });

  // --- MESSAGES venant du client.ts de ce plugin ---
  // Le second argument est un schéma zod : un message mal formé est ignoré
  // AVANT d'arriver ici. Ne fais jamais confiance au client.
  ctx.onMessage("wave", z.object({}), (from) => {
    const name = ctx.component("player")?.get(from)?.name ?? "quelqu'un";
    ctx.broadcast("waved", { text: `${name} fait coucou 👋` }); // vers tous les clients
    ctx.emit("hello:waved", { id: from, name }); // vers les autres plugins serveur
  });
}
