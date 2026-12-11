declare module "@gloubi/shared" {
  interface Components {
    /**
     * Points de vie (plugin combat). Un joueur à 0 meurt : retour sur la Place, sac vidé. Une autre
     * entité à 0 (un boss…) déclenche `combat:ko`, et c'est à son plugin de décider. `nom` : le nom
     * qu'on affiche quand elle tue quelqu'un (les joueurs gardent le leur).
     */
    vie: { pv: number; max: number; nom: string };
    /**
     * Ce que porte un joueur. `arme` : l'arme en main ("" = poings) ; `armes` : celles qu'il a,
     * séparées par des virgules ; `munitions` : une réserve commune à toutes les armes ;
     * `atours` : ce qu'on porte sur soi (cape…), séparés par des virgules (voir `ATOURS`).
     * Rangé sous le compte du joueur avec ses pv : il le retrouve en revenant. Perdu à la mort
     * (le sac tombe par terre) et à la relance de prestige.
     */
    sac: { arme: string; armes: string; munitions: number; atours: string };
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
    /**
     * Une entité qui n'est pas un joueur (un boss, un monstre) et qui porte `vie` est tombée à 0 pv.
     * Les tirs la touchent comme un joueur ; à 0, le plugin combat ne fait rien d'autre que
     * prévenir ici : à son plugin de décider (disparaître, se relever…).
     */
    "combat:ko": { id: string; par?: string; cause?: string; arme?: string };
    /**
     * Un joueur mort va réapparaître en (x, y, z) (par défaut : sur la Place). Les écouteurs
     * peuvent changer l'endroit (les gradins d'une salle de boss…).
     */
    "combat:reapparition": { id: string; x: number; y: number; z: number };
    /**
     * Un joueur passe sur un `butin` dont la sorte n'est ni une arme, ni un atour, ni "soin", ni
     * "munitions" : à toi de dire `pris = true` si ton plugin s'en occupe (l'objet disparaît alors).
     */
    "combat:ramasse": { id: string; sorte: string; pris: boolean };
    /**
     * Un coup vient de partir (après le rayon) : de (x, y, z), dans la direction (dx, dy, dz)
     * (longueur 1). `touche` : le rayon a heurté quelque chose avant sa portée (sinon : le ciel).
     * Pour viser ce qui n'a pas de corps (la lune…). Ne pas modifier.
     */
    "combat:tir": { de: string; arme: string; x: number; y: number; z: number; dx: number; dy: number; dz: number; portee: number; touche: boolean };
  }
}
export {};
