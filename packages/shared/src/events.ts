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
  /**
   * Serveur : un joueur arrive. Son entité (id = `id`) a déjà le composant `player`.
   * `compte` : son identifiant stable (le même d'une partie à l'autre, et d'une machine à l'autre
   * s'il est connecté). C'est la clé à utiliser pour ranger sa progression, pas le pseudo.
   */
  "player:join": { id: string; name: string; compte: string };
  /** Serveur : un joueur part. Son entité est détruite juste après. */
  "player:leave": { id: string; name: string; compte: string };
  /**
   * Serveur : le compte invité `de` rejoint le compte `vers` (le joueur jouait en invité sur cette
   * machine, puis s'est connecté à un compte qui existait déjà). Aucun joueur n'est en jeu avec
   * l'un ou l'autre à ce moment. Fusionne ce que tu ranges sous `de` dans `vers`, puis oublie `de`.
   */
  "compte:fusion": { de: string; vers: string };
  /** Serveur : pas de simulation fixe (30 par seconde). `dt` en secondes. */
  tick: { dt: number; tick: number };
  /** Libre : à émettre par le plugin qui gère les pv. */
  "player:died": { id: string; by?: string };
}

export type EventName = keyof GameEvents & string;
