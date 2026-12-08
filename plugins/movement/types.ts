declare module "@gloubi/shared" {
  interface Components {
    /** Intention de déplacement : direction (longueur ≤ 1), vitesse en u/s, saut demandé. */
    move: { x: number; z: number; speed: number; jump: boolean; jumpSpeed: number };
  }
}
export {};
