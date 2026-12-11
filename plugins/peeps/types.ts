declare module "@gloubi/shared" {
  interface Components {
    /**
     * Sur l'entité du joueur : il est affiché en peep (sa tête est l'entité elle-même).
     * `pantin` à false : le pantin est rangé (membres détruits, modèle caché), pour un plugin qui
     * affiche le joueur autrement (ex. `pieton`, au sol). La tête reste le corps physique du joueur.
     */
    peep: { color: string; pantin: boolean };
    /** Un membre du pantin d'un peep : `owner` = id du joueur, `part` = nom dans rig.ts. */
    peepPart: { owner: string; part: string };
  }
}
export {};
