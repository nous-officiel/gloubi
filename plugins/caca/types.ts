declare module "@gloubi/shared" {
  interface Components {
    /** Le gros caca (porté par son étage du bas) : combien de fois quelqu'un a marché dedans. */
    caca: { marches: number };
    /** Un joueur qui pue : secondes de puanteur qu'il lui reste. */
    pue: { reste: number };
  }
  interface GameEvents {
    /** Serveur : `id` vient de marcher dans le caca (`total` : le compteur de la Place). */
    "caca:marche": { id: string; total: number };
  }
}
export {};
