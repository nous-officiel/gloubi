declare module "@gloubi/shared" {
  interface Components {
    /** Une pancarte du cortège (l'entité du panneau). */
    pancarte: { slogan: string };
    /**
     * La table des négociations. `etat` : calme | manif | treve.
     * `prime` : prime brute demandée par gréviste (centimes) ; `grevistes` : combien ils sont.
     */
    negociation: { etat: string; prime: number; grevistes: number; durcissement: number };
  }
  interface GameEvents {
    /** Serveur : la manif commence (`debut`) ou se termine (`accord`, `dispersion`). */
    "syndicat:manif": { evenement: "debut" | "accord" | "refus" | "dispersion"; par?: string };
  }
}
export {};
