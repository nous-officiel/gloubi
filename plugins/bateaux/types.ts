declare module "@gloubi/shared" {
  interface Components {
    /**
     * Un bateau libre (amarré, ou laissé là par son dernier pilote) : `sorte` = "voilier" ou
     * "jetski", `teinte` = la couleur de sa coque. Son `transform` : à la flottaison, l'étrave
     * vers +z. On embarque avec E.
     */
    navire: { sorte: string; teinte: string };
    /**
     * Sur un joueur : il est à bord (il pilote). Sa boule EST la coque (plugin physics, événement
     * `physics:conducteur`) : sa position et sa rotation sont celles du bateau. `voile` : hissée
     * (voilier).
     */
    aBord: { sorte: string; teinte: string; voile: boolean };
  }
  interface Inputs {
    /** La barre (-1 à gauche, 1 à droite) et les gaz (-1 à 1 ; voilier : ramer, reculer). */
    navire: { barre: number; gaz: number };
  }
  interface GameEvents {
    /** Côté serveur : un joueur embarque (`aBord` vrai) ou débarque. */
    "bateaux:bord": { id: string; aBord: boolean; sorte: string };
    /** Côté serveur : un joueur vient de boucler le tour du monde. `ms` : son temps ; `voile` : sans jamais toucher un jet-ski. */
    "bateaux:tour": { id: string; nom: string; ms: number; voile: boolean; record: boolean };
  }
}
export {};
