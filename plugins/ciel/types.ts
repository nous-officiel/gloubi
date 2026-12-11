declare module "@gloubi/shared" {
  interface Components {
    /**
     * Décalage de l'horloge du ciel (plugin ciel), sur une seule entité : voir `ciel/heure.ts`
     * (`instant(horloge)` donne l'instant du ciel). Ne l'écris pas : émets `ciel:avancer`.
     */
    horloge: { decalage: number; ajout: number; debut: number; duree: number };
  }
  interface GameEvents {
    /**
     * Serveur : faire avancer le ciel de `ms` millisecondes (jusqu'à une journée), en `duree`
     * secondes (0 = d'un coup). Tout le monde voit le soleil filer en même temps.
     */
    "ciel:avancer": { ms: number; duree: number };
  }
}
export {};
