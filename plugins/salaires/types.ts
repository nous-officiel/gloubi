declare module "@gloubi/shared" {
  interface Components {
    /**
     * Sur chaque joueur : ce qu'il a gagné et ce qu'on lui doit (en centimes).
     * `greve` : deux paies (ou plus) non versées, il débraye (et traîne des pieds).
     * `motif` : "impaye" (salaire non versé), "volontaire" (touche G) ou "" (au travail).
     * `enCours` : brut gagné depuis la dernière paie ; `paieDans` : secondes avant la prochaine.
     */
    salarie: { brutCumule: number; du: number; greve: boolean; motif: string; enCours: number; paieDans: number };
  }
  interface GameEvents {
    /** Serveur : une paie vient d'être passée en compta. */
    "salaires:paie": { bulletins: Bulletin[] };
    /** Serveur : un joueur entre en grève (`greve: true`) ou reprend le travail. */
    "salaires:greve": { id: string; nom: string; greve: boolean };
  }
}

/** Un bulletin de paie, montants en centimes. */
export interface Bulletin {
  nom: string;
  compte: string;
  minutes: number;
  brut: number;
  salariales: number;
  patronales: number;
  net: number;
}
export {};
