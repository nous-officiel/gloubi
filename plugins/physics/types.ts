declare module "@gloubi/shared" {
  interface Components {
    /**
     * Corps physique. `shape` : "box" (sx, sy, sz = dimensions) | "sphere" (sx = diamètre).
     * `mass` 0 = immobile (sol, murs). `lockRotation` : ne tourne jamais (personnages).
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
    };
  }
  interface GameEvents {
    /** Demande d'impulsion (ex. explosion, saut). Ignoré si l'entité n'a pas de corps. */
    "physics:impulse": { id: string; x: number; y: number; z: number };
  }
}
export {};
