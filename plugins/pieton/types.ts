declare module "@gloubi/shared" {
  interface Components {
    /**
     * Sur un joueur : il est au sol, affiché en piéton (debout, animé) et non en peep. Son corps
     * physique reste la boule du joueur ; `depuis` = le pas du serveur où il s'est changé.
     */
    pieton: { depuis: number };
  }
  interface GameEvents {
    /** Un joueur se change en piéton (`pieton` vrai) ou redevient un peep. Côté serveur. */
    "pieton:change": { id: string; pieton: boolean };
    /**
     * Côté client, émis à chaque image pour chaque piéton affiché, avant de le poser : un plugin
     * qui l'installe sur quelque chose (un bateau, une monture) modifie le payload.
     * `assis` (0 à 1) : assis, les mains devant lui ; il ne marche plus et ne « tombe » plus.
     * `face` : vers où il regarde (monde) au lieu de là où il va ; `haut` : son haut (monde), s'il
     * penche avec ce qui le porte. `dx dy dz` : décalage de ses pieds (m) vers sa droite, son haut,
     * son avant. `penche` (-1 à 1) : il se couche vers sa gauche (-1) ou sa droite (1), dans un virage.
     */
    "pieton:tenue": {
      id: string;
      assis: number;
      face?: { x: number; y: number; z: number };
      haut?: { x: number; y: number; z: number };
      dx: number;
      dy: number;
      dz: number;
      penche: number;
    };
  }
}
export {};
