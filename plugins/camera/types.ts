declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Côté client, émis à chaque image par le plugin camera avant de placer la caméra : modifie
     * le payload pour la régler. `epaule` : 0 = derrière le joueur, 1 = par-dessus l'épaule droite
     * (le viseur au centre de l'écran tombe à côté de la tête, pas dessus). `distance` : impose
     * une distance (m), sinon celle choisie à la molette. `fov` : champ de vision (rad, 0.8 par
     * défaut ; plus petit = zoom). `sensibilite` : multiplie la vitesse de la souris.
     */
    "camera:reglage": { epaule: number; distance?: number; fov: number; sensibilite: number };
  }
}
export {};
