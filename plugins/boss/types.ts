/**
 * Le socle des boss : ce qu'une espèce de boss (plugin maestro…) reçoit et fournit.
 * Une espèce s'enregistre au démarrage : `ctx.emit("boss:espece", { id, espece })`.
 */

/** Une représentation en cours : un boss, sa salle, les joueurs enfermés avec lui. */
export interface Representation {
  /** Numéro de la salle (une copie de la salle par groupe). */
  readonly salle: number;
  /** L'entité du boss (transform, vie, boss, body). */
  readonly boss: string;
  /** Multiplicateur fixé à la fermeture des portes. */
  readonly mult: number;
  /** Centre du sol de la salle (y = le sol). */
  readonly centre: { x: number; y: number; z: number };
  /** Demi-largeur (x), demi-profondeur (z) et hauteur de la salle (m). La scène est vers -z, l'entrée vers +z. */
  readonly demi: { x: number; z: number; h: number };
  /** Secondes depuis le lever de rideau. */
  readonly temps: number;
  /** Joueurs encore en vie dans la salle. */
  vivants(): string[];
  /** Joueurs morts, dans les gradins. */
  fantomes(): string[];
  /** Ce que dit le boss (bulle au-dessus de lui, et bandeau du combat). */
  dire(texte: string): void;
  /** Pesanteur des joueurs vivants de la salle (1 normal, 0 flotte, -1 au plafond). */
  gravite(g: number): void;
  /** Fait tomber des miettes magiques dans la salle : qui les ramasse ressuscite un fantôme. */
  miettes(): void;
  /** Un message à tous les joueurs de la salle (gros texte au milieu de l'écran). */
  annonce(texte: string, sous?: string): void;
  /** Ce que l'espèce veut retenir pendant la représentation. */
  readonly etat: Record<string, unknown>;
}

/** Une espèce de boss. */
export interface Espece {
  /** "Le Maestro Baguette" */
  nom: string;
  /** Son bâtiment sur l'Île Sauvage : le hall où l'on se retrouve, avec le pupitre. */
  lieu: { x: number; z: number; rot: number; nom: string; couleur: string; accent: string };
  /** Points de vie à ×1 (réglé pour 3 joueurs). */
  pv: number;
  /** Corps de collision (capsule debout) : on le vise, il bouscule. */
  corps: { diametre: number; hauteur: number };
  /** Son pictogramme dans le ciel des objectifs (chemin SVG 100 × 100, voir progression/types.ts). */
  dessin?: string;
  /** Ses objets uniques (armes ou atours du plugin combat). */
  uniques: string[];
  /** Lever de rideau : le boss vient d'apparaître au centre de la scène. */
  debut(r: Representation): void;
  /** À chaque pas (1/30 s) : bouger le boss (son transform), attaquer… */
  tick(r: Representation, dt: number): void;
  /** Le boss tombe à 0 pv. Renvoie true s'il est vaincu ; false s'il se relève (lui rendre des pv). */
  ko(r: Representation): boolean;
  /** Fin de la représentation (victoire ou relâche) : nettoyer ce que l'espèce a créé. */
  fin?(r: Representation): void;
}

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Un boss (entité qui porte aussi `vie`, du plugin combat). `mult` : son multiplicateur ;
     * `phase` : nom libre donné par l'espèce ; `message` : ce qu'il dit ; `teinte` : couleur du
     * moment (#rrggbb, "" = la sienne) ; `haut` : sa hauteur (m), pour placer l'étiquette.
     */
    boss: { espece: string; nom: string; mult: number; phase: string; message: string; teinte: string; haut: number; salle: number };
    /** Un joueur enfermé dans une salle de boss ; `fantome` : mort, dans les gradins. */
    enSalle: { salle: number; fantome: boolean };
    /**
     * Le pupitre d'un hall. `chef` : qui dirige (nom, "" = personne) ; `jauge` 0 à 1 ;
     * `joueurs` : dans le hall en ce moment ; `mult` : le multiplicateur si on fermait maintenant ;
     * `message` : ce qu'affiche le pupitre ; `rayon` : distance pour diriger.
     */
    pupitre: { espece: string; nom: string; chef: string; jauge: number; joueurs: number; mult: number; message: string; rayon: number; record: string };
    /** Une sortie de secours (rester dessus 2 s pour revenir au hall). */
    sortie: { salle: number; rayon: number };
    /** Un texte qui flotte dans le monde, toujours tourné vers la caméra (enseigne, panneau). `taille` : hauteur (m). */
    etiquette: { texte: string; taille: number; couleur: string };
  }
  interface GameEvents {
    /** Une espèce de boss se déclare (au setup de son plugin, qui dépend de boss). */
    "boss:espece": { id: string; espece: Espece };
    /** Un boss vient d'être vaincu. */
    "boss:vaincu": { espece: string; mult: number; joueurs: string[] };
  }
}
export {};
