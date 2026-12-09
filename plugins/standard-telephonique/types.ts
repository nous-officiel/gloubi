declare module "@gloubi/shared" {
  interface Components {
    /** Un appel en attente sur le standard. Une entité = un appel (une ligne). */
    switchboardCall: {
      /** Nom de l'abonné qui appelle (ex. « M. Durand »). */
      caller: string;
      /** D'où il appelle (ex. « Mulhouse »). */
      city: string;
      /** Le poste qu'il demande (ex. « Clamart-3140 »). */
      dest: string;
      /** Ce qu'il vient chercher, pour la petite phrase (ex. « sa tante »). */
      reason: string;
      /** Le numéro de ligne (le jack de gauche où sonne l'appel). */
      line: number;
    };
    /** Appels correctement patchés par un joueur. */
    operatorScore: { points: number };
  }

  interface GameEvents {
    /** Un joueur a patché un appel sur le bon poste (serveur). */
    "standard:patched": { id: string; caller: string; city: string; dest: string };
    /**
     * Un appel est perdu (serveur) : mauvais poste (`id` = le joueur qui a mal branché)
     * ou abonné qui raccroche faute de réponse.
     */
    "standard:perdu": { id?: string; caller: string; city: string; dest: string; raison: "mauvais-poste" | "impatience" };
  }
}

export {};
