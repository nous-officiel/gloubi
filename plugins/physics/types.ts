declare module "@gloubi/shared" {
  interface Components {
    /**
     * Corps physique. `shape` : "box" (sx, sy, sz = dimensions) | "sphere" (sx = diamètre)
     * | "capsule" (sx = diamètre, sy = longueur totale le long de l'axe Y local, bouts compris)
     * | "cylinder" (sx = diamètre, sy = hauteur, axe Y local).
     * `mass` 0 = immobile (sol, murs). `lockRotation` : ne tourne jamais (personnages).
     * Filtres de collision (masques de bits) : deux corps se touchent si
     * `a.layers & b.collidesWith` et `b.layers & a.collidesWith` sont non nuls.
     * Par défaut tout le monde est sur la couche 1 et touche tout.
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
      layers: number;
      collidesWith: number;
      kinematic: boolean;
    };
    /**
     * Articulation : attache CETTE entité (qui a un `body`) à l'entité `to` (qui a un `body`).
     * Pivot : `px py pz` dans le repère local de cette entité, `tx ty tz` dans celui de `to`.
     * Rotation : `swing` = angle max de pliage (radians), `twist` = torsion max autour de
     * l'axe Y local de cette entité ; 0 ou moins = libre. La pose de repos est celle du moment
     * où l'articulation est créée. Les deux corps ne se touchent plus entre eux.
     * Une seule articulation par entité : de quoi faire des chaînes et des pantins.
     */
    joint: {
      to: string;
      px: number;
      py: number;
      pz: number;
      tx: number;
      ty: number;
      tz: number;
      swing: number;
      twist: number;
    };
    /**
     * Mouvement d'un corps du joueur (et de ce qui lui est articulé), pour que son client
     * puisse reprendre la simulation exactement là où en est le serveur (prédiction).
     * Vitesse linéaire (vx vy vz, m/s), angulaire (wx wy wz, rad/s), et vol après un
     * lancer : `fly` = secondes écoulées (-1 = pas en vol), `fvx fvz` = vitesse tenue.
     * Posé et lu par le plugin physics seulement.
     */
    motion: { vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; fly: number; fvx: number; fvz: number };
  }
  interface GameEvents {
    /** Demande d'impulsion (ex. explosion, saut). Ignoré si l'entité n'a pas de corps. */
    "physics:impulse": { id: string; x: number; y: number; z: number };
    /**
     * Fixe la vitesse d'un corps (tremplin, canon, rebond). Si la vitesse a une composante
     * horizontale, un joueur vole sans contrôle jusqu'à ce qu'il retouche le sol.
     */
    "physics:launch": { id: string; x: number; y: number; z: number };
  }
}
export {};
