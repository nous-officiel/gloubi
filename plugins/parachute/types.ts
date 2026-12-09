declare module "@gloubi/shared" {
  interface Components {
    /** Sur un joueur qui tombe : `ouvert` = sous sa voile (il descend à `move.fall` m/s). */
    parachute: { ouvert: boolean };
  }
  interface GameEvents {
    /** Un parachute s'ouvre (`ouvert`) ou se referme. Côté serveur. */
    "parachute:change": { id: string; ouvert: boolean };
  }
}
export {};
