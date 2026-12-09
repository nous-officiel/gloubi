declare module "@gloubi/shared" {
  interface Components {
    /** Points de vie d'un joueur (plugin combat). À 0, il meurt : retour sur la Place, sac vidé. */
    vie: { pv: number; max: number };
    /**
     * Ce que porte un joueur. `arme` : l'arme en main ("" = poings) ; `armes` : celles qu'il a,
     * séparées par des virgules ; `munitions` : une réserve commune à toutes les armes.
     */
    sac: { arme: string; armes: string; munitions: number };
    /**
     * Un objet à ramasser en passant dessus. `sorte` : une arme (voir `armes.ts` du plugin
     * combat), "soin" ou "munitions". `retour` : secondes avant qu'il réapparaisse une fois
     * ramassé (0 = ne revient pas, l'entité disparaît). `attente` > 0 : ramassé, revient dans
     * tant de secondes (invisible d'ici là). Pose-le où tu veux, le plugin combat s'occupe du reste.
     */
    butin: { sorte: string; retour: number; attente: number };
  }
  interface Inputs {
    /** Visée (direction, longueur 1) et gâchette (un pas = un tir ; tenue pour la mitraillette). */
    tir: { dx: number; dy: number; dz: number; feu: boolean };
  }
  interface GameEvents {
    /**
     * À émettre pour blesser (montant > 0) ou soigner (< 0) un joueur. `par` : l'auteur.
     * `cause` : "tir", "chute", "noyade"… Les écouteurs peuvent changer `montant` (armure,
     * bouclier) ; le plugin combat l'applique en dernier.
     */
    "combat:degats": { id: string; montant: number; par?: string; cause?: string; arme?: string };
    /**
     * Demandé avant chaque tir et chaque dégât : `sure` = true interdit de tirer et de blesser
     * ici. Par défaut, tout ce qui est au-dessus de y = -40 (l'archipel) est sûr.
     */
    "combat:zone": { x: number; y: number; z: number; sure: boolean };
  }
}
export {};
