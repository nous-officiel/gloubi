/**
 * Entrées : ce que le joueur VEUT faire (directions, boutons), envoyé au serveur
 * à chaque pas fixe (30 par seconde), dans l'ordre. C'est ce qui permet la
 * prédiction : le client applique ses entrées tout de suite, le serveur les
 * applique dans le même ordre, et le client se recale sur le résultat.
 *
 * Uniquement des champs plats :
 *   - nombres : TENUS (la dernière valeur vaut tant qu'on ne la change pas) ;
 *   - booléens : valent pour UN SEUL pas (remis à false après chaque envoi) :
 *     un appui, un tir. Pour un bouton tenu, remets-le à true à chaque image.
 */
import type { NumericFieldType } from "./components.js";
import { COMPONENT_NAME } from "./components.js";

export type InputFieldType = NumericFieldType | "boolean";
export type InputSpec = Record<string, InputFieldType>;

/**
 * Registre typé des entrées. Un plugin qui définit une entrée la déclare ici
 * (declaration merging), ce qui type `ctx.input("nom")` pour tout le monde :
 *
 *   declare module "@gloubi/shared" {
 *     interface Inputs { tir: { visee: number; feu: boolean } }
 *   }
 */
export interface Inputs {}

export type InputName = keyof Inputs & string;

/** Spécification attendue pour une entrée de type T (vérifiée par TypeScript). */
export type InputSpecFor<T> = { [K in keyof T]: T[K] extends boolean ? "boolean" : NumericFieldType };

/** Même règle que les composants : camelCase. */
export const INPUT_NAME = COMPONENT_NAME;

/** Nom du champ Colyseus qui porte `field` de l'entrée `input` (un seul schéma d'entrée par salle). */
export const inputKey = (input: string, field: string) => `${input}_${field}`;

/** Le serveur tient les nombres d'un joueur muet pendant ce nombre de pas, puis les remet à zéro. */
export const INPUT_HOLD_TICKS = 15;
