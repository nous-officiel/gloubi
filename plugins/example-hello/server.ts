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
  ctx.on("player:join", ({ id, name, compte }) => {
    // ctx.store : clé -> valeur JSON, propre à ce plugin, conservé en base.
    // Ce qui appartient à un joueur se range sous son `compte` (stable, et le même sur toutes ses
    // machines s'il s'est connecté), jamais sous son pseudo, qui peut changer.
    const visits = (ctx.store.get<number>(`visits:${compte}`) ?? 0) + 1;
    ctx.store.set(`visits:${compte}`, visits);

    // sendTo : message vers le client.ts de CE plugin, chez un seul joueur.
    ctx.sendTo(id, "welcome", { text: `Bienvenue ${name} ! (visite n°${visits})` });
  });

  // Un joueur qui jouait en invité se connecte à un compte qui existait déjà : on additionne.
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = ctx.store.get<number>(`visits:${de}`) ?? 0;
    ctx.store.set(`visits:${vers}`, (ctx.store.get<number>(`visits:${vers}`) ?? 0) + a);
    ctx.store.delete(`visits:${de}`);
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
