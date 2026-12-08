/**
 * Événements du jeu. Un plugin en ajoute par declaration merging :
 *
 *   declare module "@gloubi/shared" {
 *     interface GameEvents { "mon-plugin:boum": { x: number } }
 *   }
 *
 * Les événements sont locaux à un processus : ceux émis côté serveur ne
 * vont pas au client (pour ça : ctx.broadcast / ctx.onMessage).
 */
export interface GameEvents {
  /** Serveur : le monde est créé, les composants sont utilisables. Une seule fois. */
  "world:ready": Record<string, never>;
  /** Serveur : un joueur arrive. Son entité (id = `id`) a déjà le composant `player`. */
  "player:join": { id: string; name: string };
  /** Serveur : un joueur part. Son entité est détruite juste après. */
  "player:leave": { id: string; name: string };
  /** Serveur : pas de simulation fixe (30 par seconde). `dt` en secondes. */
  tick: { dt: number; tick: number };
  /** Libre : à émettre par le plugin qui gère les pv. */
  "player:died": { id: string; by?: string };
}

export type EventName = keyof GameEvents & string;
