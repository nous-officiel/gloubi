declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Jouer un son (côté client). `son` : un nom (`saut`, `pop`, `piece`, `choc`, `explosion`,
     * `laser`, `bonus`, ou défini par `son:definir`), des paramètres ZzFX, ou l'URL d'un fichier.
     * `sur` : l'entité d'où il vient (plus faible au loin, à gauche ou à droite).
     * `volume` : 1 par défaut. `hauteur` : 1 par défaut, 2 = une octave plus haut.
     */
    "son:jouer": { son: string | number[]; sur?: string; volume?: number; hauteur?: number };
    /** Donner un nom à un son (paramètres ZzFX ou URL), pour le jouer ensuite par son nom. */
    "son:definir": { nom: string; son: string | number[] };
  }
}
export {};
