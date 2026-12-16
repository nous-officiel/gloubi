declare module "@gloubi/shared" {
  interface Components {
    /** Le gros caca (porté par son étage du bas) : combien de fois quelqu'un a marché dedans. */
    caca: { marches: number };
    /** Un joueur qui pue : secondes de puanteur qu'il lui reste. */
    pue: { reste: number };
    /**
     * Le gros chat (porté par son corps) : ce qu'il fait (`promene`, `assis`, `envie`, `pousse`,
     * `fier`), quand il fera le prochain caca (secondes Unix) et combien de crottes traînent.
     */
    chatGeant: { action: string; prochain: number; crottes: number };
    /** Une crotte du chat (portée par sa pièce du bas) : coups de brosse qu'il reste. */
    crotte: { sale: number };
  }
  interface GameEvents {
    /** Serveur : `id` vient de marcher dans le caca (`total` : le compteur de la Place). */
    "caca:marche": { id: string; total: number };
    /** Serveur : le chat vient de faire une crotte (`id` : sa pièce du bas ; `total` : crottes sur la Place). */
    "caca:plop": { id: string; total: number };
    /** Serveur : `id` vient de finir de nettoyer une crotte (`restantes` : celles qui traînent encore). */
    "caca:nettoye": { id: string; restantes: number };
  }
}
export {};
