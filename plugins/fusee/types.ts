import type { Resultat } from "./physique.js";

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Le centre spatial (une entité sans forme) : où en est la mission, pour l'affichage.
     * `etat` : pret | compte | vol | fin. `compte` : secondes avant le décollage pendant le compte à rebours.
     * `x, y, z` : le milieu de la fusée dessinée dans le monde (pour la suivre des yeux), `taille` sa hauteur.
     */
    centreSpatial: { etat: string; compte: number; nom: string; altitude: number; vitesse: number; warp: number; x: number; y: number; z: number; taille: number };
    /** Une flamme de moteur (entité invisible à la sortie des tuyères). Le client la dessine (cône + fumée). */
    tuyere: { taille: number; gaz: number; allume: boolean };
  }
  interface GameEvents {
    /** Serveur : une fusée décolle (prix HT en centimes, contrat éventuel). */
    "fusee:lancement": { nom: string; prix: number; joueur: string; contrat?: string };
    /** Serveur : le vol est fini. `rempli` : le contrat (s'il y en avait un) est honoré. */
    "fusee:resultat": { nom: string; resultat: Resultat; altitudeMax: number; charge: number; contrat?: string; rempli: boolean };
  }
}
export {};
