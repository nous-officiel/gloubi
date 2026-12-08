import type { GameState, Player } from "./state.js";

/** Vue minimale d'une room, donnée aux hooks serveur. */
export interface RoomView {
  roomId: string;
  state: GameState;
  /** Envoie un message à tous les clients de la room. */
  broadcast(type: string, message?: unknown): void;
}

export interface RoomPayload {
  room: RoomView;
}
export interface PlayerPayload extends RoomPayload {
  /** sessionId du joueur. */
  id: string;
  player: Player;
}
export interface InputPayload extends PlayerPayload {
  /** Ce que le client a envoyé. NON FIABLE : à valider. */
  input: unknown;
}
export interface TickPayload extends RoomPayload {
  /** Temps écoulé depuis le tick précédent, en millisecondes. */
  dt: number;
}

export type HookResult = void | Promise<void>;

/**
 * Hooks : appels en série, attendus, dans l'ordre de chargement des plugins.
 * Le payload est un objet que chaque plugin peut lire ou modifier, donc un plugin
 * chargé plus tard « a le dernier mot ».
 *
 * Le cœur serveur appelle les 5 hooks ci-dessous. Un plugin peut en déclarer
 * d'autres par declaration merging, puis les appeler avec `ctx.callHook` :
 *
 *   declare module "@gloubi/shared" {
 *     interface GameHooks { "monplugin:degats": (p: { cible: string; montant: number }) => HookResult }
 *   }
 */
export interface GameHooks {
  "room:create": (p: RoomPayload) => HookResult;
  "player:join": (p: PlayerPayload) => HookResult;
  "player:leave": (p: PlayerPayload) => HookResult;
  input: (p: InputPayload) => HookResult;
  tick: (p: TickPayload) => HookResult;
}

/**
 * Événements découplés entre plugins (emittery). Extensible par declaration merging :
 *
 *   declare module "@gloubi/shared" {
 *     interface GameEvents { "monplugin:boom": { x: number } }
 *   }
 */
export interface GameEvents {
  "player:died": { id: string; by?: string };
  chat: { id: string; text: string };
}
