declare module "@gloubi/shared" {
  interface Components {
    /**
     * Forme visible. Tailles en unités. `kind` :
     * - "box" : sx, sy, sz = largeur, hauteur, profondeur ;
     * - "sphere" : sx = diamètre ;
     * - "ellipsoid" : sx, sy, sz = diamètres sur chaque axe (champignon, nuage, galet) ;
     * - "cylinder" : sx = diamètre, sy = hauteur ;
     * - "cone" : sx = diamètre du bas, sy = hauteur, sz = diamètre du haut (0 = pointe) ;
     * - "torus" : sx = diamètre, sy = épaisseur de l'anneau (couché à plat).
     * `glow` (0 à 1) : l'objet brille de sa propre couleur, même la nuit.
     */
    shape: { kind: string; sx: number; sy: number; sz: number; color: string; glow: number };
  }
}
export {};
