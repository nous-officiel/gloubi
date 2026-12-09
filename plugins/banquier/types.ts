declare module "@gloubi/shared" {
  interface Components {
    /**
     * Le banquier en visite (entité du corps). `phase` : arrivee | attente | saisie | depart.
     * `offre` : montant proposé (centimes) quand il attend une réponse, sinon 0.
     */
    banquier: { phase: string; message: string; offre: number };
    /**
     * L'agence (une entité sans forme) : l'état du prêt et de la saisie, pour l'affichage.
     * `restant` : capital restant dû ; `echeance` : montant de la prochaine ; `dans` : secondes avant elle.
     */
    agence: { restant: number; echeance: number; dans: number; impayes: number; saisie: number; refus: number };
  }
  interface GameEvents {
    /** Serveur : la banque a fait quelque chose (prêt, échéance, rejet, saisie, restitution). */
    "banquier:operation": { type: "pret" | "echeance" | "rejet" | "saisie" | "restitution"; montant: number };
  }
}
export {};
