declare module "@gloubi/shared" {
  interface Components {
    /**
     * Intention de déplacement : direction (longueur ≤ 1), vitesse en u/s, saut demandé.
     * `fall` > 0 : vitesse de chute maximale (m/s), pour planer (parachute) ; 0 = chute libre.
     */
    move: { x: number; z: number; speed: number; jump: boolean; jumpSpeed: number; fall: number };
  }
  interface Inputs {
    /**
     * Ce que le joueur envoie à chaque pas : direction voulue dans le monde (longueur ≤ 1,
     * déjà tournée selon la caméra) et appui sur saut (un seul pas).
     */
    move: { x: number; z: number; jump: boolean };
  }
}
export {};
