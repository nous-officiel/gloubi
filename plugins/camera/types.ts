declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Côté client, émis à chaque image par le plugin camera avant de placer la caméra : modifie
     * le payload pour la régler. `epaule` : 0 = derrière le joueur, 1 = par-dessus l'épaule droite
     * (le viseur au centre de l'écran tombe à côté de la tête, pas dessus). `distance` : impose
     * une distance (m), sinon celle choisie à la molette. `recul` : multiplie la distance choisie à
     * la molette (1,5 = moitié plus loin : pour voir tout un véhicule), sans la remplacer. `beta` : impose l'angle vertical
     * (0 = à la verticale au-dessus du joueur, vue de dessus ; PI = en dessous) ; la souris le
     * reprend dès qu'on la bouge. `fov` : champ de vision (rad, 0.8 par défaut ; plus petit = zoom).
     * `sensibilite` : multiplie la vitesse de la souris.
     */
    "camera:reglage": { epaule: number; distance?: number; recul?: number; beta?: number; fov: number; sensibilite: number };
  }
}
export {};
