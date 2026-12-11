/**
 * Composants : des données attachées à une entité, synchronisées vers tous
 * les clients. Uniquement des champs « plats » (nombres, textes, booléens).
 */
export type NumericFieldType = "number" | "float32" | "float64" | "int8" | "uint8" | "int16" | "uint16" | "int32" | "uint32";
export type FieldType = NumericFieldType | "string" | "boolean";
/**
 * Nombre borné envoyé comme un entier : 2 octets au lieu de 4 pour un `float32` (`bits: 16`, par
 * défaut), 1 octet avec `bits: 8`. Le serveur et les clients lisent la MÊME valeur arrondie
 * (pas de min/max) : pour ce qui change souvent et dont on connaît les bornes (rotation, jauge 0–1).
 * Une valeur hors bornes est ramenée à la borne.
 */
export interface QuantizedSpec {
  type: "quantized";
  min: number;
  max: number;
  bits?: 8 | 16;
  default?: number;
}
export type FieldSpec = FieldType | { type: FieldType; default: number | string | boolean } | QuantizedSpec;
export type ComponentSpec = Record<string, FieldSpec>;

export interface ComponentOptions {
  /**
   * Portée en mètres : le composant n'est envoyé qu'aux joueurs dont l'entité est à moins de
   * `portee` m de celle qui le porte (et toujours au joueur lui-même ; à tous si l'entité n'a pas de
   * `transform`). Au-delà, il disparaît chez ce client (onRemove), et revient en approchant.
   * Pour ce qui ne sert qu'à côté (vitesses pour la prédiction, détails fins) : la bande passante
   * ne grandit plus avec le nombre de joueurs éloignés. Sans portée : envoyé à tout le monde.
   */
  portee?: number;
  /**
   * Valeurs qui changent à chaque tick (position, vitesse…). Aujourd'hui sans
   * effet (WebSocket = tout est fiable). Le jour du passage à WebTransport,
   * ces champs passeront en `.unreliable()`. Toujours des valeurs complètes.
   */
  ephemeral?: boolean;
}

/**
 * Registre typé des composants. Un plugin qui définit un composant le déclare ici
 * (declaration merging), ce qui type `ctx.component("nom")` pour tout le monde :
 *
 *   declare module "@gloubi/shared" {
 *     interface Components { fire: { intensity: number } }
 *   }
 */
export interface Components {
  /** Défini par le cœur : toute entité de joueur. id de l'entité = id de session. */
  player: { name: string };
  /** Défini par le cœur : position et rotation (quaternion, chaque composante arrondie à 1/32767). Éphémère. */
  transform: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number };
}

export type ComponentName = keyof Components & string;

/** Spécification attendue pour un composant de type T (vérifiée par TypeScript). */
export type SpecFor<T> = {
  [K in keyof T]: T[K] extends string
    ? "string" | { type: "string"; default: string }
    : T[K] extends boolean
      ? "boolean" | { type: "boolean"; default: boolean }
      : NumericFieldType | { type: NumericFieldType; default: number } | QuantizedSpec;
};

const QUATERNION = { type: "quantized", min: -1, max: 1, bits: 16 } as const satisfies QuantizedSpec;

export const CORE_COMPONENTS = {
  player: { spec: { name: "string" }, options: {} },
  transform: {
    spec: {
      x: "float32",
      y: "float32",
      z: "float32",
      // Un quaternion unitaire : composantes dans [-1, 1], 2 octets chacune suffisent (≈ 0,003° près).
      qx: QUATERNION,
      qy: QUATERNION,
      qz: QUATERNION,
      qw: { ...QUATERNION, default: 1 },
    },
    options: { ephemeral: true },
  },
} satisfies { [K in "player" | "transform"]: { spec: SpecFor<Components[K]>; options: ComponentOptions } };

export const COMPONENT_NAME = /^[a-z][a-zA-Z0-9]*$/;
