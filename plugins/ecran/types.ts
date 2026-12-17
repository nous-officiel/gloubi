/** Les zones de l'écran (plugin `ecran`, côté client). */
export type Zone =
  /** Barre du haut, à gauche : pseudo, plein écran, micro, qualité, liste des plugins. */
  | "outils"
  /** Barre du haut, au centre : l'événement du moment (boss, course, lune…). */
  | "evenement"
  /** Barre du haut, à droite : une monnaie par élément (€, gloubis, gloubi coins, B$…). */
  | "monnaies"
  /** Colonne de gauche, sous la barre : ce qui dure (manif, prêt, quête, objectif, bestiole…). */
  | "encours"
  /** En bas au centre : « E : parler à … », une ligne par élément visible. */
  | "action";

/** Ton d'une notification ou d'une ligne « En cours » : la couleur de son liseré. */
export type Ton = "alerte" | "ok" | "info" | "neutre";

export interface Notif {
  /** Le texte (une ou deux lignes). */
  texte: string;
  /** Titre en gras au-dessus du texte (facultatif). */
  titre?: string;
  /** Un emoji à gauche. */
  icone?: string;
  /** alerte (rouge), ok (vert), info (jaune), neutre (violet, par défaut). */
  ton?: Ton;
  /** Secondes à l'écran (6 par défaut). Elle reste ensuite dans le journal du chat. */
  duree?: number;
  /**
   * Une notification qui en remplace une autre de même clé (un compte à rebours, un état qui change)
   * au lieu de s'empiler.
   */
  cle?: string;
  /** Rempli par `ecran` : vrai si la notification a été affichée (sinon, à toi de l'afficher). */
  vue?: boolean;
}

declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Côté client : range ton élément (que tu continues de remplir, montrer, cacher) dans une zone
     * de l'écran. Le plugin `ecran` annule sa position (left, top, transform…) et l'habille comme
     * ses voisins ; `ordre` le place parmi eux (petit d'abord, 0 par défaut). `place` : rempli par
     * `ecran`, vrai si c'est fait (sans le plugin ecran, ton élément reste où tu l'avais mis).
     * `ton` : la couleur du liseré dans « En cours ».
     */
    "ecran:placer": { el: HTMLElement; zone: Zone; ordre?: number; ton?: Ton; place?: boolean };
    /**
     * Côté client : une notification à droite sous la barre (3 au plus, elle s'efface seule) ; elle
     * est aussi écrite dans le journal du chat (onglet « Jeu »). Voir `Notif`.
     */
    "ecran:notif": Notif;
    /** Côté client : `ecran` demande au chat d'ouvrir un onglet du journal (la cloche ouvre « jeu »). */
    "ecran:journal": { onglet: "tout" | "chat" | "jeu" };
  }
}
export {};
