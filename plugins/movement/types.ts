declare module "@gloubi/shared" {
  interface Components {
    /**
     * Intention de déplacement : direction dans le monde (longueur ≤ 1 ; le plugin physics la
     * ramène sur l'horizontale locale, la planète étant ronde), vitesse en u/s, saut demandé.
     * `fall` > 0 : vitesse de chute maximale (m/s), pour planer (parachute) ; 0 = chute libre.
     */
    move: { x: number; y: number; z: number; speed: number; jump: boolean; jumpSpeed: number; fall: number };
  }
  interface Inputs {
    /**
     * Ce que le joueur envoie à chaque pas : direction voulue dans le monde (longueur ≤ 1,
     * déjà tournée selon la caméra ; y servira sur la planète) et appui sur saut (un seul pas).
     */
    move: { x: number; y: number; z: number; jump: boolean };
  }
}
export {};
