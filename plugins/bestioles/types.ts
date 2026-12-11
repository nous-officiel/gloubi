declare module "@gloubi/shared" {
  interface Components {
    /**
     * Une bestiole sauvage de l'Île Sauvage (elle porte aussi `transform`). `espece` : sa clé
     * dans plugins/bestioles/especes.ts ; `etat` : 0 flâne, 1 fuit, 2 essoufflée (le Canigun :
     * il recharge), 3 dort, 4 prise dans une bulle (le verdict va tomber), 5 en garde (le Canigun
     * gronde), 6 il tire, 7 sonnée. `trempe` : trempée par une Éclaboussure (plus lente, plus
     * facile à prendre).
     */
    bestiole: { espece: string; etat: number; trempe: boolean };
    /**
     * Sur chaque joueur : sa collection ("bondouille:3,pelotin:1", formes évoluées comprises) et la
     * bestiole qui l'accompagne (`actif`, "" = aucune), dont il peut utiliser le pouvoir (F) ;
     * `carapace` : protégé par le pouvoir du Galetou ; `liens` : ses points de lien par lignée
     * ("canigun:34"), qui donnent les étoiles (especes.ts, `niveauLien`).
     */
    dresseur: { collection: string; actif: string; carapace: boolean; liens: string };
  }
  interface GameEvents {
    /**
     * Serveur : un joueur vient de capturer une bestiole. `nouvelle` : première de cette espèce pour
     * lui. Un Ronflaon soulevé à deux : un événement pour chacun des deux.
     */
    "bestioles:capture": { id: string; espece: string; nouvelle: boolean };
    /** Serveur : un joueur vient d'utiliser le pouvoir de sa bestiole. */
    "bestioles:pouvoir": { id: string; espece: string };
    /** Serveur : la bestiole d'un joueur évolue (`de` -> `vers`, deux clés d'especes.ts). */
    "bestioles:evolution": { id: string; de: string; vers: string };
  }
}
export {};
