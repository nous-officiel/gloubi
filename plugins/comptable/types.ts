declare module "@gloubi/shared" {
  interface Components {
    /**
     * Le cabinet (une entité sans forme), pour l'affichage : `embauche`, secondes avant la prochaine
     * facture (`dans`), tâches faites, factures impayées d'affilée, et le solde du 512 (centimes).
     */
    cabinet: { embauche: boolean; dans: number; taches: number; impayes: number; solde: number };
    /** La comptable en personne (entité du corps, au poste de travail) ; `message` : ce qu'elle dit. */
    comptable: { message: string };
  }
  interface GameEvents {
    /** Serveur : la comptable a fait quelque chose (embauche, régularisation, facture, départ). */
    "comptable:action": { type: "embauche" | "regularisation" | "honoraires" | "impaye" | "depart" | "demission"; texte: string; montant?: number };
  }
}
export {};
