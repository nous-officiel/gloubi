import type { AbstractEngine, ArcRotateCamera, Scene } from "@babylonjs/core";
import type { BaseContext, ComponentName, Components } from "@gloubi/shared";

/** Lecture d'un composant côté client. Les valeurs sont mises à jour par le serveur. */
export interface ComponentView<T> {
  get(entity: string): T | undefined;
  /** [id d'entité, valeur] pour chaque entité qui porte ce composant. */
  entries(): IterableIterator<[string, T]>;
  /**
   * Appelé pour chaque entité qui a (déjà ou plus tard) ce composant. Protégé.
   * Garde `value` : c'est un objet vivant, lis ses champs dans `onFrame`.
   */
  onAdd(fn: (value: T, entity: string) => void): () => void;
  /** Appelé quand le composant est retiré (ou l'entité détruite). Protégé. */
  onRemove(fn: (value: T, entity: string) => void): () => void;
}

export type Reliability = "reliable" | "unreliable";

/** Contexte reçu par `plugins/<nom>/client.ts`. */
export interface ClientContext extends BaseContext {
  /** Scène Babylon.js (une caméra et une lumière existent déjà, rien d'autre). */
  readonly scene: Scene;
  readonly engine: AbstractEngine;
  readonly canvas: HTMLCanvasElement;
  /** Caméra par défaut (orbite à la souris). Un plugin peut la déplacer ou la remplacer. */
  readonly camera: ArcRotateCamera;
  /** id de l'entité du joueur local (= son id de session). */
  readonly selfId: string;
  /** Composant défini côté serveur, par n'importe quel plugin ou par le cœur. */
  component<K extends ComponentName>(name: K): ComponentView<Components[K]>;
  /** Appelé à chaque image avant le rendu, avec le temps écoulé en ms. Protégé. */
  onFrame(fn: (dtMs: number) => void): () => void;
  /** Reçoit les messages envoyés par le server.ts du MÊME plugin. Protégé. */
  onMessage<P = unknown>(type: string, fn: (payload: P) => void): () => void;
  /**
   * Envoie un message au server.ts du MÊME plugin.
   * `reliability: "unreliable"` pour ce qui part en continu (ex. directions) :
   * sans effet tant qu'on est en WebSocket, mais documente l'intention.
   */
  send(type: string, payload?: unknown, options?: { reliability?: Reliability }): void;
  /** Calque HTML réservé à ce plugin, au-dessus du jeu (pointer-events: none par défaut). */
  readonly ui: HTMLElement;
}

export type { BaseContext, ComponentName, Components, GameEvents } from "@gloubi/shared";
