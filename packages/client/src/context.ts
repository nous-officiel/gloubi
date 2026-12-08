import type { Scene } from "@babylonjs/core";
import type { BaseContext } from "@gloubi/shared";
import type { GameState, Player } from "@gloubi/shared/state";
import type { Room } from "colyseus.js";

export type Reliability = "reliable" | "unreliable";

/** Contexte reçu par `plugins/<nom>/client.ts`. */
export interface ClientContext extends BaseContext {
  /** Scène Babylon.js (caméra, lumière et sol existent déjà). */
  scene: Scene;
  canvas: HTMLCanvasElement;
  /**
   * Room Colyseus rejointe. Pour recevoir un message du serveur :
   * `ctx.room.onMessage("type", (msg) => ...)`. Attention : ce callback-là
   * n'est PAS protégé par le PluginHost (mets un try/catch si besoin).
   */
  room: Room<GameState>;
  /** sessionId du joueur local (clé dans room.state.players). */
  selfId: string;
  /** Appelé à chaque frame avant le rendu, avec le temps écoulé en ms. Protégé. */
  onFrame(fn: (dtMs: number) => void): () => void;
  players: {
    /** Appelé pour chaque joueur présent ou qui arrive (y compris soi). Protégé. */
    onAdd(fn: (player: Player, id: string) => void): () => void;
    /** Appelé quand un joueur part. Protégé. */
    onRemove(fn: (player: Player, id: string) => void): () => void;
  };
  /**
   * Envoie un message au serveur. Le cœur serveur ne transforme que le type
   * "input" en hook ; les autres types ne sont reçus par personne.
   * `reliability: "unreliable"` est sans effet tant qu'on est en WebSocket.
   */
  send(type: string, payload?: unknown, opts?: { reliability?: Reliability }): void;
}

export type { BaseContext, GameEvents, GameHooks, GameState, Player } from "@gloubi/shared";
