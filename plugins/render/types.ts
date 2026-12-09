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
    /**
     * Modèle 3D (.glb) affiché à la place (ou en plus) d'une forme. `nom` : un nom donné côté
     * client par `ctx.emit("render:modele", { nom, url })` (url = `import x from "./assets/x.glb?url"`).
     * `echelle` : agrandissement ; `dy` : décalage vertical (m) ; `tourne` : rotation sur lui-même
     * (rad/s, côté client : un objet à ramasser qui tourne).
     */
    modele: { nom: string; echelle: number; dy: number; tourne: number };
    /**
     * Une lumière qui éclaire vraiment ce qui l'entoure (lampe, lampadaire, feu de camp).
     * `portee` (m), `intensite` (1 = une bonne lampe), `dy` : hauteur au-dessus de l'entité.
     * `nuit` : allumée seulement la nuit (plugin ciel ; sans ciel, toujours). `vacille` : une flamme.
     * Pour rester fluide, seules les plus proches de la caméra éclairent (une poignée) : pour
     * qu'on voie aussi les autres de loin, mets une petite forme qui brille (`shape.glow`) dessus.
     */
    lumiere: { couleur: string; portee: number; intensite: number; dy: number; nuit: boolean; vacille: boolean };
  }
  interface GameEvents {
    /** Côté client : associe un nom de modèle (composant `modele`) au fichier à charger. */
    "render:modele": { nom: string; url: string };
  }
}
export {};
