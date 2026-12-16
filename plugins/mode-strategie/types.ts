declare module "@gloubi/shared" {
  interface Components {
    /**
     * L'état de la grande bataille (plugin mode-strategie, une seule entité). `phase` :
     * "place" (pas de partie en cours), "decompte" (elle va commencer), "bataille" (les coureurs
     * traversent). `chrono` : secondes restantes avant le début, puis avant la fin.
     * `lanceur` : le meneur (il voit du dessus et défend le front). `coureurs` : combien de
     * joueurs doivent traverser ; `arrives` : combien y sont parvenus.
     */
    partie: { phase: string; chrono: number; lanceur: string; coureurs: number; arrives: number };
    /** Le camp d'un coureur : "bleus" ou "gris" (les soldats du meneur n'en portent pas). */
    camp: { nom: string };
  }
  interface GameEvents {
    /** La bataille commence : les coureurs sont dans les tranchées, le meneur voit du dessus. */
    "strategie:debut": { coureurs: number };
    /** La bataille est finie : `coureursGagnent` (tous les coureurs ont traversé) ou le front a tenu. */
    "strategie:fin": { coureursGagnent: boolean; arrives: number; coureurs: number };
  }
}
export {};
