declare module "@gloubi/shared" {
  interface Components {
    /** Le contrôleur fiscal en visite (entité « racine », le corps). `phase` : arrivee | examen | verdict | depart. */
    controleur: { phase: string; message: string };
  }
  interface GameEvents {
    /** Serveur : fait venir le contrôleur tout de suite (s'il n'est pas déjà là). */
    "controleur-fiscal:convoquer": Record<string, never>;
    /** Serveur : le contrôleur a rendu son verdict. `total` en centimes. */
    "controleur-fiscal:verdict": { total: number; infractions: string[] };
  }
}
export {};
