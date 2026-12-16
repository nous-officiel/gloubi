declare module "@gloubi/shared" {
  interface Components {
    /**
     * L'état du Grand Jeûne de la Bueno Bank (une seule entité, sans forme).
     * `depuis` : moment (ms) où le coffre s'est vidé, 0 s'il ne l'est pas. `signatures` : signatures de la pétition.
     * `quete` : snacks perdus déjà rendus au banquier (objectif : QUETE.objectif).
     */
    buenoJeune: { depuis: number; signatures: number; quete: number };
    /** Un snack perdu du banquier, posé dans le monde (à ramasser en passant dessus). */
    snackPerdu: { cle: string };
    /** Une pancarte du cortège de la Bueno Bank (l'entité du panneau). */
    pancarteBueno: { slogan: string };
  }
}
export {};
