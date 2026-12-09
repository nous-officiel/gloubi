declare module "@gloubi/shared" {
  interface Components {
    /** Sur l'entité du joueur : il est affiché en peep (sa tête est l'entité elle-même). */
    peep: { color: string };
    /** Un membre du pantin d'un peep : `owner` = id du joueur, `part` = nom dans rig.ts. */
    peepPart: { owner: string; part: string };
  }
}
export {};
