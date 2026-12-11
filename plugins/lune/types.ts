declare module "@gloubi/shared" {
  interface Components {
    /** La lune (plugin lune), sur une seule entité : ses pv, et `tombee` jusqu'à la nuit suivante. */
    lune: { pv: number; max: number; tombee: boolean };
  }
  interface GameEvents {
    /** Serveur : la lune vient d'être abattue par `par` (un joueur). Le jour va se lever. */
    "lune:abattue": { par: string };
  }
}
export {};
