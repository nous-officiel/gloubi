declare module "@gloubi/shared" {
  interface Components {
    /**
     * L'état du Grand Jeûne de la Bueno Bank (une seule entité, sans forme).
     * `depuis` : moment (ms) où le coffre s'est vidé, 0 s'il ne l'est pas. `signatures` : signatures de la pétition.
     */
    buenoJeune: { depuis: number; signatures: number };
    /** Une pancarte du cortège de la Bueno Bank (l'entité du panneau). */
    pancarteBueno: { slogan: string };
  }
}
export {};
