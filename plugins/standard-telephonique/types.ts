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
      /** Le numéro de ligne (le jack du haut où sonne l'appel). */
      line: number;
      /** Secondes de patience qui restent à l'abonné avant qu'il raccroche. */
      reste: number;
    };
    /**
     * Le tableau blanc à côté du standard : c'est lui, et pas le HUD, qui dit qui
     * demande quoi. Les appels en cours se lisent dans `switchboardCall` ; le
     * journal garde les derniers dénouements.
     */
    switchboardBoard: {
      /** JSON d'un tableau de `EntreeJournal` (le plus récent en premier). */
      journal: string;
    };
    /** Un jack du standard : une ligne entrante ou un poste à joindre. */
    switchboardJack: {
      /** « line » (rangée du haut) ou « dest » (rangée du bas). */
      kind: string;
      /** Numéro de ligne (1-6) ou index de poste dans POSTS. */
      index: number;
    };
    /** Un cordon sorti : fiché sur sa ligne, en attente de poste (ou fiché). */
    switchboardCord: {
      /** La ligne sur laquelle le cordon est pris. */
      line: number;
      /** Le poste visé (index dans POSTS), une fois fiché. */
      dest: number;
      /** Vrai quand les deux bouts sont fichés. */
      plugged: boolean;
      /** Le joueur qui tient le cordon (id de session). */
      holder: string;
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

/** Une ligne du journal du tableau blanc. */
export type EntreeJournal = {
  /** « patche » (bien branché), « mauvais-poste » ou « impatience ». */
  issue: "patche" | "mauvais-poste" | "impatience";
  caller: string;
  dest: string;
  /** Pseudo de qui a branché (absent quand l'abonné a raccroché seul). */
  par?: string;
  /** Le poste branché par erreur. */
  vers?: string;
};

export {};
