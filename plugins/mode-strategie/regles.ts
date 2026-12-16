/**
 * Les règles de la grande bataille, en fonctions pures (testées sans serveur).
 * Les camps, le champ et ses mesures ; qui est de quel camp ; les outils du meneur ; l'arrivée.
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

/**
 * Durée d'une bataille (s : si les coureurs n'ont pas tous traversé, le front a tenu),
 * compte à rebours avant d'y être téléporté (s).
 */
export const DUREE = 180;
export const DECOMPTE = 8;

/** Le champ de bataille : une poche plate « hors du monde » (physics/planete.ts), jamais croisée. */
export const ORIGINE = { x: 2000, y: 0, z: 600 };
export const LARG = 74;
export const LONG = 120;

/** Le meneur flotte au-dessus du champ, à cette hauteur (m), hors de portée des balles. */
export const HAUTEUR_MENEUR = 55;

/** La tribune des spectateurs : ceux qui ont atteint la tranchée d'en face y sont téléportés. */
export const TRIBUNE = { x: -(LARG / 2 + 9), y: 26, z: 0, demi: 30 };

/** Un coureur est arrivé à moins de tant de mètres du fond de la tranchée d'en face. */
export const ARRIVE = 4;

// --- Les soldats du meneur -------------------------------------------------------------------------

export const PV_SOLDAT = 60;
/** Portée de vue et de tir d'un soldat (m), dégâts d'une balle de fusil, chance de la rater. */
export const VUE = 42;
export const TIR = 34;
export const BALLE = [10, 16] as const;
export const RATAGE = 0.35;
/** Secondes entre deux décisions d'un soldat (et deux vérifications de ligne de vue). */
export const REFLEXION = 0.4;
/** Une vague débarque tant de soldats, toutes les tant de secondes au plus, tant au total sur le champ. */
export const VAGUE_N = 5;
export const VAGUE_EVERY = 12;
export const SOLDATS_MAX = 24;

// --- Les mitrailleuses et les bombes du meneur ------------------------------------------------------

export const MITR_MAX = 3;
export const MITR_PV = 80;
export const MITR_PORT = 28;
export const MITR_EVERY = 1.1;
export const MITR_BALLE = [8, 14] as const;
/** Une salve : avertissement tant de secondes, puis dégâts dans un rayon de tant de mètres. */
export const BOMBE = { delai: 2.2, rayon: 6, degats: 45 };
export const BOMBE_EVERY = 5;

/** L'arsenal posé au fond de chaque tranchée (des armes et de quoi les nourrir). */
export const ARSENAL = ["fusil", "fusil", "mitraillette", "pistolet", "munitions", "munitions", "munitions", "soin"] as const;

/** Le champ garde au plus tant de cratères laissés par les bombes (les plus vieux s'effacent). */
export const CICATRICES = 30;

/** Le camp d'en face. */
export const ennemi = (camp: Camp): Camp => (camp.nom === BLEUS.nom ? GRIS : BLEUS);

/**
 * Répartit les joueurs en deux camps, équilibrés (un sur deux, ordre mélangé).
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

/** Une place de spectateur sur la tribune, au hasard. */
export function tribune(): { x: number; y: number; z: number } {
  return { x: TRIBUNE.x + (Math.random() - 0.5) * 4, y: TRIBUNE.y + 1.6, z: TRIBUNE.z + (Math.random() - 0.5) * 2 * (TRIBUNE.demi - 3) };
}

/** Un point du monde est-il dans le champ de bataille (avec un peu de marge pour les murs) ? */
export function dansLeChamp(x: number, y: number, z: number): boolean {
  return Math.abs(x - ORIGINE.x) <= LARG / 2 + 4 && Math.abs(z - ORIGINE.z) <= LONG / 2 + 4 && y > -4 && y < 50;
}

/** Un coureur (à ces coordonnées du monde) est-il arrivé dans la tranchée d'en face ? */
export function estArrive(x: number, y: number, z: number, camp: Camp): boolean {
  return (
    Math.abs(z - ORIGINE.z - ennemi(camp).z) < ARRIVE &&
    Math.abs(x - ORIGINE.x) < LARG / 2 &&
    y - ORIGINE.y < 8 &&
    y - ORIGINE.y > -2
  );
}

/** Le chrono, affiché en m:ss. */
export function horloge(s: number): string {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
