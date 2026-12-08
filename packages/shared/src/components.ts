/**
 * Composants : des données attachées à une entité, synchronisées vers tous
 * les clients. Uniquement des champs « plats » (nombres, textes, booléens).
 */
export type NumericFieldType = "number" | "float32" | "float64" | "int8" | "uint8" | "int16" | "uint16" | "int32" | "uint32";
export type FieldType = NumericFieldType | "string" | "boolean";
export type FieldSpec = FieldType | { type: FieldType; default: number | string | boolean };
export type ComponentSpec = Record<string, FieldSpec>;

export interface ComponentOptions {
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
  /** Défini par le cœur : position et rotation (quaternion). Éphémère. */
  transform: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number };
}

export type ComponentName = keyof Components & string;

/** Spécification attendue pour un composant de type T (vérifiée par TypeScript). */
export type SpecFor<T> = {
  [K in keyof T]: T[K] extends string
    ? "string" | { type: "string"; default: string }
    : T[K] extends boolean
      ? "boolean" | { type: "boolean"; default: boolean }
      : NumericFieldType | { type: NumericFieldType; default: number };
};

export const CORE_COMPONENTS = {
  player: { spec: { name: "string" }, options: {} },
  transform: {
    spec: {
      x: "float32",
      y: "float32",
      z: "float32",
      qx: "float32",
      qy: "float32",
      qz: "float32",
      qw: { type: "float32", default: 1 },
    },
    options: { ephemeral: true },
  },
} satisfies { [K in "player" | "transform"]: { spec: SpecFor<Components[K]>; options: ComponentOptions } };

export const COMPONENT_NAME = /^[a-z][a-zA-Z0-9]*$/;
