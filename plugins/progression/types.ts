/**
 * Progression : les objectifs de la carte, communs à tous les joueurs.
 *
 * Un plugin déclare ses objectifs quand on les lui demande, et signale ses progrès. Il n'a pas
 * besoin de dépendre de progression : si progression est éteint, personne ne demande, et ses
 * `emit` ne vont nulle part.
 *
 *   import type {} from "../progression/types.js";
 *   ctx.on("progression:declarer", (d) => {
 *     d.objectifs.push({ id: "mon-plugin:truc", titre: "Faire le truc", cible: 10 * (1 + d.prestige) });
 *   });
 *   ctx.emit("progression:avance", { id: "mon-plugin:truc", ajoute: 1, par: nom });
 */

/** Un objectif, tel qu'un plugin le déclare. */
export interface Objectif {
  /** Unique, préfixé par le nom du plugin : "maestro:vaincre". */
  id: string;
  /** Court, à l'infinitif : « Vaincre le Maestro Baguette ». */
  titre: string;
  /** Une phrase pour dire où et comment. */
  detail?: string;
  /** Valeur à atteindre (1 par défaut : fait / pas fait). */
  cible?: number;
  /** Unité affichée avec la valeur (« gloubis », « € », « appels »). */
  unite?: string;
  /**
   * Son pictogramme dans le ciel : un chemin SVG au trait dans un carré 100 × 100 (y vers le bas),
   * en commandes absolues, chaque « M » commençant un trait. Les traits s'allument dans l'ordre
   * avec l'avancement, comme une constellation qu'on trace. Sans dessin : une étoile.
   *   dessin: "M20 45 L80 45 L74 80 Q50 90 26 80 Z M38 35 Q42 25 38 18"
   */
  dessin?: string;
}

/** Un objectif et où on en est, tel que les clients le reçoivent. */
export interface ObjectifVu {
  id: string;
  plugin: string;
  titre: string;
  detail: string;
  cible: number;
  unite: string;
  /** Chemin SVG (100 × 100) ; "" = l'étoile par défaut. */
  dessin: string;
  valeur: number;
  fait: boolean;
  /** Qui l'a terminé (nom), et quand (ms). */
  par: string;
  quand: number;
}

/** L'état de la progression envoyé aux clients. */
export interface Etat {
  prestige: number;
  difficulte: number;
  faits: number;
  total: number;
  objectifs: ObjectifVu[];
  /** Le bouton de prestige est sorti (100 %). */
  bouton: boolean;
}

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Une seule entité porte ce composant : le résumé de la progression, lisible par tous les
     * plugins (serveur et client). `difficulte` : 1 au prestige 0, puis +0,5 par prestige.
     */
    progression: { prestige: number; difficulte: number; faits: number; total: number };
  }
  interface GameEvents {
    /**
     * Serveur : progression demande la liste des objectifs (au démarrage, et à chaque relance
     * pour que les cibles suivent le prestige). Chaque plugin ajoute les siens dans `objectifs`.
     */
    "progression:declarer": { prestige: number; difficulte: number; objectifs: Objectif[] };
    /**
     * Serveur : un plugin signale un progrès. `ajoute` : à ajouter (compteurs) ; `valeur` : la
     * valeur atteinte (on garde la plus grande). Un objectif fini ne bouge plus. `par` : le nom
     * du joueur à qui on le doit.
     */
    "progression:avance": { id: string; ajoute?: number; valeur?: number; par?: string };
    /** Serveur : un objectif vient d'être terminé. */
    "progression:fait": { id: string; titre: string; par: string };
    /**
     * Serveur : à émettre pour connaître la difficulté du moment (facteur ≥ 1). Après `emit`,
     * `facteur` est rempli ; sans progression il reste à la valeur que tu as mise (1).
     *   const d = { facteur: 1, prestige: 0 }; ctx.emit("progression:difficulte", d);
     */
    "progression:difficulte": { facteur: number; prestige: number };
    /**
     * Serveur : le bouton a été pressé, la partie repart au prestige `prestige`. Les objectifs
     * sont déjà remis à zéro (et redéclarés avec les nouvelles cibles). Tout le reste repart de
     * zéro aussi : chaque plugin qui garde un état de partie (marmite, livre comptable, prêts,
     * records…) l'efface en écoutant ceci. Ce qui n'est pas de la partie (le chat) reste.
     */
    "progression:relance": { prestige: number; par: string };
  }
}
export {};
