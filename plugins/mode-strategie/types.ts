declare module "@gloubi/shared" {
  interface Components {
    /**
     * L'état de la grande bataille (plugin mode-strategie, une seule entité). `phase` :
     * "place" (pas de partie en cours), "decompte" (elle va commencer), "bataille" (on se bat).
     * `chrono` : secondes restantes avant le début, puis avant la fin. `lanceur` : le joueur qui
     * voit la bataille du dessus (celui qui l'a lancée, ou son successeur s'il est parti).
     */
    partie: { phase: string; chrono: number; lanceur: string };
    /** Le camp d'un joueur ou d'un soldat pnj de la bataille : "bleus" ou "gris". */
    camp: { nom: string };
  }
  interface GameEvents {
    /** La bataille commence : les joueurs sont dans les tranchées, les soldats pnj débarquent. */
    "strategie:debut": { joueurs: number };
    /** La bataille est finie : `vainqueur` ("bleus", "gris", ou "" pour un match nul). */
    "strategie:fin": { vainqueur: string; pertesBleues: number; pertesGrises: number };
  }
}
export {};
