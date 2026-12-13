declare module "@gloubi/shared" {
  interface Components {
    /**
     * Une bestiole sauvage de l'Île Sauvage (elle porte aussi `transform`). `espece` : sa clé
     * dans plugins/bestioles/especes.ts ; `etat` : 0 flâne, 1 fuit, 2 essoufflée (le Canigun :
     * il recharge), 3 dort, 4 prise dans une bulle (le verdict va tomber), 5 en garde (le Canigun
     * gronde), 6 il tire, 7 sonnée, 8 il maçonne (le Limaçon monte son muret ; « fuit », pour lui :
     * tassé derrière). `trempe` : trempée par une Éclaboussure (plus lente, plus
     * facile à prendre).
     */
    bestiole: { espece: string; etat: number; trempe: boolean };
    /**
     * Sur chaque joueur : sa collection ("bondouille:3,pelotin:1", formes évoluées comprises) et la
     * bestiole qui l'accompagne (`actif`, "" = aucune), dont il peut utiliser le pouvoir (F) ;
     * `carapace` : protégé par le pouvoir du Galetou ; `liens` : ses points de lien par lignée
     * ("canigun:34"), qui donnent les étoiles (especes.ts, `niveauLien`). `equipe` : les trois
     * lignées au plus qu'il porte sur lui ("limacon,canigun,pelotin"), celles de la roue ; les
     * autres attendent à l'enclos du village. `actif` est toujours de l'équipe.
     */
    dresseur: { collection: string; actif: string; carapace: boolean; liens: string; equipe: string };
    /**
     * Un pan de mur bâti par un Limaçon (il porte aussi `transform`, un `body` immobile dont
     * `sx`, `sy` donnent sa largeur et sa hauteur, et `vie` si le plugin combat est là). `par` :
     * le joueur qui l'a fait bâtir, ou la bestiole sauvage. `coupe` : la moitié du modèle qu'on
     * montre (0 tout, -1 gauche, 1 droite : les deux côtés d'une meurtrière). `effrite` : il va
     * tomber dans quelques secondes.
     */
    mur: { par: string; coupe: number; effrite: boolean };
  }
  interface GameEvents {
    /**
     * Serveur : un joueur vient de capturer une bestiole. `nouvelle` : première de cette espèce pour
     * lui. Un Ronflaon soulevé à deux : un événement pour chacun des deux.
     */
    "bestioles:capture": { id: string; espece: string; nouvelle: boolean };
    /** Serveur : un joueur vient d'utiliser le pouvoir de sa bestiole. */
    "bestioles:pouvoir": { id: string; espece: string };
    /**
     * Serveur : un mur vient d'être bâti (`pans` : les entités, voir le composant `mur`), ou de
     * tomber (`cause` : "temps", "coups", "remplace").
     */
    "bestioles:mur": { par: string; pans: string[] };
    "bestioles:mur-tombe": { id: string; par: string; cause: string };
    /** Serveur : la bestiole d'un joueur évolue (`de` -> `vers`, deux clés d'especes.ts). */
    "bestioles:evolution": { id: string; de: string; vers: string };
  }
}
export {};
