/**
 * Les règles de la grande bataille, en fonctions pures (testées sans serveur).
 * Les camps, le champ et ses mesures ; qui est de quel camp ; qui gagne.
 */

export interface Camp {
  nom: "bleus" | "gris";
  /** La couleur de l'uniforme (bleu horizon / feldgrau). */
  couleur: string;
  /** Le z local de la tranchée du camp (les deux camps se font face le long de x). */
  z: number;
}

export const BLEUS: Camp = { nom: "bleus", couleur: "#5578b8", z: -26 };
export const GRIS: Camp = { nom: "gris", couleur: "#6f7261", z: 26 };
export const CAMPS = [BLEUS, GRIS];

/** Durée d'une bataille (s), compte à rebours avant d'y être téléporté (s), soldats pnj par camp. */
export const DUREE = 180;
export const DECOMPTE = 8;
export const SOLDATS_PAR_CAMP = 8;
/** Pv d'un soldat pnj, secondes avant qu'un camp ne renvoie le suivant à la vague suivante. */
export const PV_SOLDAT = 60;
export const VAGUE = 8;

/** Le champ de bataille : une poche plate « hors du monde » (physics/planete.ts), jamais croisée. */
export const ORIGINE = { x: 2000, y: 0, z: 600 };
export const LARG = 74;
export const LONG = 120;

/** Portée de vue et de tir des soldats pnj (m), dégâts d'une balle de fusil, chance de la rater. */
export const VUE = 42;
export const TIR = 34;
export const BALLE = [10, 16] as const;
export const RATAGE = 0.35;
/** Secondes entre deux décisions d'un soldat (et deux vérifications de ligne de vue). */
export const REFLEXION = 0.4;

/** Le camp d'en face. */
export const ennemi = (camp: Camp): Camp => (camp.nom === BLEUS.nom ? GRIS : BLEUS);

/**
 * Répartit les joueurs présents en deux camps, équilibrés (un sur deux, ordre mélangé).
 * Renvoie une liste [id, camp] ; un joueur seul est quand même des Bleus.
 */
export function repartir(ids: string[]): Array<[string, Camp]> {
  const melanges = [...ids];
  for (let i = melanges.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [melanges[i], melanges[j]] = [melanges[j]!, melanges[i]!];
  }
  return melanges.map((id, i) => [id, i % 2 ? GRIS : BLEUS] as [string, Camp]);
}

/** La place d'un rang dans sa tranchée : étalée le long de x, un peu de mou au hasard. */
export function tranchee(camp: Camp, rang: number, combien: number): { x: number; y: number; z: number } {
  const x = combien <= 1 ? 0 : -20 + (40 * rang) / (combien - 1);
  return { x: x + (Math.random() - 0.5) * 2, y: 1.5, z: camp.z + (Math.random() - 0.5) };
}

/** Un point du monde est-il dans le champ de bataille (avec un peu de marge pour les murs) ? */
export function dansLeChamp(x: number, y: number, z: number): boolean {
  return Math.abs(x - ORIGINE.x) <= LARG / 2 + 4 && Math.abs(z - ORIGINE.z) <= LONG / 2 + 4 && y > -4 && y < 50;
}

/** Le vainqueur d'après les pertes de chaque camp : "" pour un match nul. */
export function bilan(pertes: { bleus: number; gris: number }): "bleus" | "gris" | "" {
  if (pertes.bleus === pertes.gris) return "";
  return pertes.bleus < pertes.gris ? BLEUS.nom : GRIS.nom;
}

/** Le chrono, affiché en m:ss. */
export function horloge(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
