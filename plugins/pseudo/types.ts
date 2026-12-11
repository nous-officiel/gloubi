declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Un joueur demande à changer de pseudo (serveur), après les vérifications du plugin pseudo
     * (vide, longueur, doublon). Mets `refus` (une phrase pour le joueur) pour l'empêcher.
     */
    "pseudo:demande": { id: string; avant: string; apres: string; refus?: string };
    /** Un joueur vient de changer de pseudo (serveur) : le composant `player` porte déjà le nouveau. */
    "pseudo:change": { id: string; avant: string; apres: string };
  }
}

/** Réponse du serveur au joueur qui demande à changer de pseudo. */
export interface Reponse {
  ok: boolean;
  message: string;
  nom?: string;
}
