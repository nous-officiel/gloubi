declare module "@gloubi/shared" {
  interface Components {
    /**
     * Corps physique. `shape` : "box" (sx, sy, sz = dimensions) | "sphere" (sx = diamètre)
     * | "cylinder" (sx = diamètre, sy = hauteur, axe vertical).
     * `mass` 0 = immobile (sol, murs). `lockRotation` : ne tourne jamais (personnages).
     * `kinematic` (avec mass 0) : objet qui bouge parce qu'un plugin modifie son `transform` à
     * chaque tick (plateforme, bras tournant) ; il pousse ce qu'il touche et porte ce qui est dessus.
     */
    body: {
      shape: string;
      sx: number;
      sy: number;
      sz: number;
      mass: number;
      friction: number;
      restitution: number;
      lockRotation: boolean;
      kinematic: boolean;
    };
  }
  interface GameEvents {
    /** Demande d'impulsion (ex. explosion). Ignoré si l'entité n'a pas de corps. */
    "physics:impulse": { id: string; x: number; y: number; z: number };
    /**
     * Fixe la vitesse d'un corps (tremplin, canon, rebond). Si la vitesse a une composante
     * horizontale, un joueur vole sans contrôle jusqu'à ce qu'il retouche le sol.
     */
    "physics:launch": { id: string; x: number; y: number; z: number };
  }
}
export {};
