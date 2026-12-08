import type { Room } from "@colyseus/core";
import type { BaseContext } from "@gloubi/shared";

export type RoomClass = new (...args: any[]) => Room;

/** Contexte reçu par `plugins/<nom>/server.ts`. */
export interface ServerContext extends BaseContext {
  /**
   * Déclare une room Colyseus complète (un mode de jeu entier).
   * Elle est enregistrée après la room "game" ; un nom déjà pris est écrasé
   * (le plugin chargé en dernier a le dernier mot).
   */
  defineRoom(name: string, room: RoomClass): void;
}

export type {
  BaseContext,
  GameEvents,
  GameHooks,
  GameState,
  HookResult,
  InputPayload,
  Player,
  PlayerPayload,
  RoomPayload,
  RoomView,
  TickPayload,
} from "@gloubi/shared";
