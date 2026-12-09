import type { AbstractEngine, ArcRotateCamera, Scene } from "@babylonjs/core";
import type { BaseContext, ComponentName, Components, InputName, Inputs } from "@gloubi/shared";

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

/** Position et rotation (quaternion) d'une entité, telles qu'il faut les afficher. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Une entrée de chaque sorte, telle qu'envoyée pour un pas (`frame.move.x`…). */
export type InputFrame = { readonly [K in InputName]: Readonly<Inputs[K]> };

/** Le pas simulé par `Predictor.step`. */
export interface PredictStep {
  /** Durée du pas en secondes (celle du serveur : 1/30). */
  dt: number;
  /** Numéro du pas. */
  tick: number;
  /** Vrai quand on REJOUE une entrée déjà jouée (après recalage sur le serveur) : pas d'effet visible ni de son ici. */
  isReplay: boolean;
}

/**
 * Ce qu'un plugin fournit pour prédire des entités (voir `ctx.predict`). Le cœur
 * appelle `step` à chaque entrée envoyée, puis, à chaque état reçu du serveur,
 * `adopt` et à nouveau `step` pour chaque entrée pas encore prise en compte.
 * `step` doit donc faire EXACTEMENT ce que fait le serveur pour une entrée.
 */
export interface Predictor {
  /** Entités prédites (relu à chaque image ; un changement de liste recrée la prédiction). */
  entities(): readonly string[];
  /** Remettre la simulation locale dans l'état reçu du serveur (composants à jour). */
  adopt(): void;
  /** Appliquer une entrée et avancer d'un pas. */
  step(input: InputFrame, step: PredictStep): void;
  /** Pose simulée d'une entité prédite. */
  read(entity: string, out: Pose): void;
}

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
  /**
   * Entrée à envoyer au serveur (déclarée côté serveur par `defineInput`). Modifie ses
   * champs quand tu veux : le cœur en envoie une copie à chaque pas (30 par seconde).
   * Nombres tenus ; booléens remis à false après chaque envoi (un appui = un pas).
   */
  input<K extends InputName>(name: K): Inputs[K];
  /**
   * Prédire des entités (en général celles du joueur local) : elles réagissent aux
   * entrées tout de suite au lieu d'attendre l'aller-retour serveur. Voir `Predictor`.
   * Renvoie une fonction qui arrête la prédiction.
   */
  predict(predictor: Predictor): () => void;
  /**
   * Où afficher une entité MAINTENANT : prédite si un plugin la prédit, sinon
   * interpolée entre deux états du serveur (légèrement dans le passé, mais fluide).
   * À utiliser pour tout ce qui se dessine. Pour la logique, lis plutôt `transform`.
   */
  pose(entity: string, out?: Pose): Pose | undefined;
  /** État du réseau : aller-retour mesuré (ms) et prédiction active ou non. */
  readonly net: { readonly rtt: number; readonly predicting: boolean };
  /** Calque HTML réservé à ce plugin, au-dessus du jeu (pointer-events: none par défaut). */
  readonly ui: HTMLElement;
}

export type { BaseContext, ComponentName, Components, GameEvents, InputName, Inputs } from "@gloubi/shared";
