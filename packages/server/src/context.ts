import type {
  BaseContext,
  ComponentName,
  ComponentOptions,
  Components,
  InferOutput,
  InputName,
  Inputs,
  InputSpecFor,
  SpecFor,
  StandardSchemaV1,
} from "@gloubi/shared";

/**
 * Accès aux entités qui portent un composant donné. Les valeurs renvoyées sont
 * « vivantes » : modifier un champ (`t.x += 1`) le synchronise vers les clients.
 */
export interface ComponentStore<T> {
  readonly name: string;
  /** Ajoute le composant à l'entité (ou met à jour s'il existe) et renvoie la valeur vivante. */
  add(entity: string, init?: Partial<T>): T;
  get(entity: string): T | undefined;
  has(entity: string): boolean;
  remove(entity: string): void;
  /** [id d'entité, valeur] pour chaque entité qui porte ce composant. */
  entries(): IterableIterator<[string, T]>;
  readonly size: number;
}

export interface World {
  /** Crée une entité vide et renvoie son id. Ajoute-lui des composants ensuite. */
  create(): string;
  /** Détruit l'entité : tous ses composants sont retirés. */
  destroy(entity: string): void;
  exists(entity: string): boolean;
  /** Ids des entités qui portent TOUS les composants cités. */
  query(...components: ComponentName[]): string[];
}

/**
 * Stockage persistant clé → valeur (JSON), propre à chaque plugin. Survit aux redémarrages.
 * Tout se passe en mémoire ; le serveur sauvegarde en base toutes les heures et à l'arrêt.
 * `{ vite: true }` : sauvegardé dans les 10 s (ce qu'un joueur regretterait de perdre si le serveur
 * plantait : son sac, ses captures). À garder pour de petites valeurs.
 */
export interface StoreOptions {
  vite?: boolean;
}
export interface Store {
  get<T = unknown>(key: string): T | undefined;
  set(key: string, value: unknown, options?: StoreOptions): void;
  delete(key: string, options?: StoreOptions): void;
  /** Clés du plugin, éventuellement filtrées par préfixe. */
  keys(prefix?: string): string[];
}

export type MessageHandler<P> = (from: string, payload: P) => unknown;

/** Contexte reçu par `plugins/<nom>/server.ts`. */
export interface ServerContext extends BaseContext {
  /**
   * Déclare un composant synchronisé. Uniquement pendant le setup.
   * Déclare aussi son type dans `interface Components` (declaration merging).
   */
  defineComponent<K extends ComponentName>(name: K, spec: SpecFor<Components[K]>, options?: ComponentOptions): ComponentStore<Components[K]>;
  /** Accède à un composant défini par n'importe quel plugin (ou par le cœur). `undefined` s'il n'existe pas. */
  component<K extends ComponentName>(name: K): ComponentStore<Components[K]> | undefined;
  /**
   * Déclare une entrée : ce que le client.ts du joueur envoie à chaque pas (directions,
   * boutons). Uniquement pendant le setup. Les entrées voyagent avec un numéro d'ordre :
   * c'est ce qui permet au client de prédire (voir docs/plugins.md, « Prédiction »).
   * Nombres tenus d'un pas à l'autre, booléens valables un seul pas.
   */
  defineInput<K extends InputName>(name: K, spec: InputSpecFor<Inputs[K]>): void;
  /**
   * Entrée du joueur POUR LE PAS EN COURS (à lire dans "tick"). Valeurs par défaut
   * (0, false) tant que le joueur n'a rien envoyé. `undefined` si l'entrée n'existe pas.
   * Vient d'un client : les valeurs sont des nombres finis, à toi d'en borner le sens.
   */
  input<K extends InputName>(name: K, player: string): Readonly<Inputs[K]> | undefined;
  /** Création / destruction d'entités. Utilisable à partir de l'événement "world:ready". */
  readonly world: World;
  /**
   * Reçoit les messages envoyés par le `client.ts` du MÊME plugin (`ctx.send(type, …)`).
   * Le payload vient d'un client : valide-le, idéalement avec un schéma zod.
   */
  onMessage(type: string, handler: MessageHandler<unknown>): () => void;
  onMessage<S extends StandardSchemaV1>(type: string, schema: S, handler: MessageHandler<InferOutput<S>>): () => void;
  /** Envoie un message au client.ts de ce plugin, chez tous les joueurs. */
  broadcast(type: string, payload?: unknown, options?: { except?: string }): void;
  /** Envoie un message au client.ts de ce plugin, chez un seul joueur. */
  sendTo(player: string, type: string, payload?: unknown): void;
  /** POST JSON /api/plugins/<nom> (2 Ko). Public : valider le corps et autoriser chaque action.
   * Retourner undefined pour refuser. Ne donne aucun accès à la session du jeu. */
  onPost(handler: (body: unknown) => unknown): void;
  /** Stockage persistant propre au plugin. */
  readonly store: Store;
  /**
   * Compte d'un joueur en jeu (id de session → identifiant stable), `undefined` s'il n'est pas là.
   * Range la progression d'un joueur sous son compte, jamais sous son pseudo (qui change) ni son
   * id de session (qui change à chaque connexion). Aussi dans `player:join` / `player:leave`.
   */
  compte(player: string): string | undefined;
}

export type { BaseContext, ComponentName, Components, GameEvents, InputName, Inputs } from "@gloubi/shared";
