declare module "@gloubi/shared" {
  interface Components {
    /**
     * Sur un joueur : il est au sol, affiché en piéton (debout, animé) et non en peep. Son corps
     * physique reste la boule du joueur ; `depuis` = le pas du serveur où il s'est changé.
     */
    pieton: { depuis: number };
  }
  interface GameEvents {
    /** Un joueur se change en piéton (`pieton` vrai) ou redevient un peep. Côté serveur. */
    "pieton:change": { id: string; pieton: boolean };
  }
}
export {};
