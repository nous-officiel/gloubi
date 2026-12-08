/**
 * ============================================================
 *  PLUGIN D'EXEMPLE — copie ce dossier pour démarrer le tien.
 * ============================================================
 *
 * Anatomie d'un plugin (dossier `plugins/<nom>/`) :
 *
 *   plugin.json  -> { "name": "<nom du dossier>", "description": "...",
 *                     "dependsOn": [], "priority": 0 }
 *   server.ts    -> (optionnel) export default function setup(ctx: ServerContext)
 *   client.ts    -> (optionnel) export default function setup(ctx: ClientContext)
 *
 * Règles d'or :
 *   - On n'importe les types du cœur qu'avec `import type`.
 *   - Si ton code lève une exception, SEUL ton plugin est désactivé
 *     (avec un message clair dans la console et le HUD). Le jeu continue.
 *   - Passe toujours par ctx.hook / ctx.on : ce qui est fait ailleurs
 *     (setTimeout, setInterval...) n'est pas protégé.
 */
import type { ServerContext } from "@gloubi/server/context";

/*
 * (Facultatif) Déclarer un nouvel événement par "declaration merging".
 * N'importe quel plugin peut ensuite l'écouter avec ctx.on("hello:greeted", ...)
 * en étant typé. Même principe pour un nouveau hook avec `interface GameHooks`.
 */
declare module "@gloubi/shared" {
  interface GameEvents {
    "hello:greeted": { id: string; name: string };
  }
}

export default function setup(ctx: ServerContext) {
  // ctx.log préfixe la sortie par le nom du plugin : "[example-hello] ...".
  ctx.log("bonjour, je suis chargé !");

  // --- HOOKS : appelés par le cœur, en série, dans l'ordre de chargement. ---
  // Hooks disponibles : "room:create", "player:join", "player:leave", "input", "tick".
  ctx.hook("room:create", ({ room }) => {
    ctx.log(`room ${room.roomId} créée`);
  });

  ctx.hook("player:join", ({ room, id, player }) => {
    // broadcast : message envoyé à tous les clients de la room.
    // Côté client, on le reçoit avec ctx.room.onMessage("hello", ...).
    room.broadcast("hello", { text: `Bienvenue ${player.name} !` });

    // emit : prévient les autres plugins, sans savoir qui écoute.
    void ctx.emit("hello:greeted", { id, name: player.name });
  });

  // --- ÉVÉNEMENTS : communication découplée entre plugins. ---
  ctx.on("hello:greeted", ({ name }) => {
    ctx.log(`${name} a été salué·e`);
  });

  // Les événements du jeu (voir GameEvents) s'écoutent pareil :
  ctx.on("player:died", ({ id }) => {
    ctx.log(`paix à l'âme de ${id}`);
  });
}
