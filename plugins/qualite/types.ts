declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Côté client : la qualité d'affichage a changé (plugin `qualite`). Chaque plugin qui a des
     * effets coûteux les règle là-dessus ; le plugin qualite s'occupe lui-même de la résolution.
     * `niveau` : 0 = haute, 1 = moyenne, 2 = basse, 3 = minimale.
     * `ombres` : taille de la carte d'ombres (0 = pas d'ombres portées).
     * `halo` : effets de lueur (GlowLayer).
     */
    "qualite:niveau": { niveau: number; nom: string; ombres: number; halo: boolean };
  }
}
export {};
