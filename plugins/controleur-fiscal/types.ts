declare module "@gloubi/shared" {
  interface Components {
    /**
     * Le contrôleur fiscal en visite (son `transform` : le centre du corps, 0,7 au-dessus des pieds).
     * `phase` : arrivee | examen | verdict | depart. `geste` : ce qu'il fait (voir gestes.ts).
     */
    controleur: { phase: string; message: string; geste: string };
  }
  interface GameEvents {
    /** Serveur : fait venir le contrôleur tout de suite (s'il n'est pas déjà là). */
    "controleur-fiscal:convoquer": Record<string, never>;
    /**
     * Serveur : émis à chaque pas du contrôleur vers le bureau. Mettre `bloque` (ce qu'il dit)
     * l'arrête sur place ; bloqué trop longtemps, il rebrousse chemin sans contrôler.
     */
    "controleur-fiscal:barrage": { x: number; z: number; bloque?: string };
    /** Serveur : le contrôleur a rendu son verdict. `total` en centimes. */
    "controleur-fiscal:verdict": { total: number; infractions: string[] };
  }
}
export {};
