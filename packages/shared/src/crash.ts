/**
 * Pannes de plugins montrées à TOUS les joueurs (bandeau rouge), pour qu'un
 * plugin cassé ne passe pas inaperçu. Les plugins éteints volontairement
 * (plugins.config.json) n'y figurent pas.
 */
export interface Crash {
  plugin: string;
  /** Où le plugin a planté. Côté client, `by` dit chez qui. */
  side: "serveur" | "client";
  reason: string;
  by?: string;
}

/** Serveur → clients : liste des pannes (complète à l'arrivée, puis une par une). */
export const CRASHES_MESSAGE = "$gloubi:crashes";
/** Client → serveur : un plugin vient de planter chez moi. */
export const CRASH_REPORT_MESSAGE = "$gloubi:crash";
/** Nombre maximal de pannes retenues par le serveur (un client pourrait en inventer). */
export const MAX_CRASHES = 50;
