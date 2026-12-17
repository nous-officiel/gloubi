declare module "@gloubi/shared" {
  interface Components {
    /**
     * Une affaire de la Place (plugin affaires), sur l'entité posée à son emplacement.
     * `caisse` : recette TTC en caisse (centimes). `stock` : secondes de vente qui restent (distributeur).
     * `panne` : vandalisée (cabine). `arret` : à l'arrêt faute de gloubis (soupe).
     */
    affaire: { cle: string; achetee: boolean; caisse: number; stock: number; panne: boolean; arret: boolean };
  }
  interface GameEvents {
    /** Serveur : une affaire vient d'être achetée (montant TTC en centimes). */
    "affaires:achat": { cle: string; par: string; prix: number };
    /** Serveur : une caisse vient d'être vidée et encaissée (montant TTC en centimes). */
    "affaires:recette": { cle: string; par: string; montant: number };
  }
}
export {};
