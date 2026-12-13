/**
 * Le lancer de bulle : la trajectoire, le jugement de la visée, la chance de capture. Règles
 * pures, partagées par server.ts (qui décide) et client.ts (qui dessine la trajectoire et annonce
 * la chance pendant qu'on vise).
 *
 * On vise un point (sur la bestiole, ou devant elle pour anticiper sa course). La bulle part de
 * la main, suit un arc et arrive sur ce point au bout de `dureeVol` secondes. Le serveur regarde
 * alors où est la bestiole : plus la bulle tombe près de son cœur, plus la capture est sûre.
 */
import { DORT, ENBULLE, type Espece, ESSOUFFLEE, FLANE, FUIT, GRONDE, MACONNE, SONNEE, TIRE } from "./especes.js";

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** Distance maximale d'un lancer (m), de la main au point d'arrivée. */
export const PORTEE_LANCER = 20;
/** Pesanteur de la bulle (m/s²) : un arc franc, lisible. */
export const GRAVITE_BULLE = 15;
/** Rayon de la bulle lancée (m). */
export const RAYON_BULLE = 0.22;
/** Au-delà du contact, jusqu'à cette distance (m) la bulle « frôle » : la bestiole sursaute. */
export const FROLE = 2.6;
/** Secondes entre deux lancers d'un même joueur. */
export const ENTRE_LANCERS = 0.9;

/** Le déroulé d'une capture (s) : la bulle enveloppe, se secoue N fois, puis se scelle ou éclate. */
export const ENGLOBE = 0.55;
export const SECOUSSE = 0.8;
export const VERDICT = 0.3;
/** Le Ronflaon : une bulle le retient ce temps-là (s), le temps qu'un second joueur lance la sienne. */
export const ATTENTE_RONFLAON = 8;

/** Temps de vol (s) pour `d` mètres : un lancer lointain met plus longtemps (il faut anticiper). */
export const dureeVol = (d: number) => Math.min(0.95, Math.max(0.3, 0.26 + d * 0.034));

/** Vitesse de départ pour aller de `de` à `a` en `t` secondes, avec `haut` le haut local (unitaire). */
export function vitesseDepart(de: V3, a: V3, haut: V3, t: number, out: V3 = { x: 0, y: 0, z: 0 }): V3 {
  const k = (GRAVITE_BULLE * t) / 2;
  out.x = (a.x - de.x) / t + haut.x * k;
  out.y = (a.y - de.y) / t + haut.y * k;
  out.z = (a.z - de.z) / t + haut.z * k;
  return out;
}

/** Position de la bulle `t` secondes après le départ. */
export function surArc(de: V3, v: V3, haut: V3, t: number, out: V3 = { x: 0, y: 0, z: 0 }): V3 {
  const g = (GRAVITE_BULLE * t * t) / 2;
  out.x = de.x + v.x * t - haut.x * g;
  out.y = de.y + v.y * t - haut.y * g;
  out.z = de.z + v.z * t - haut.z * g;
  return out;
}

/**
 * Distance (m) entre le point d'arrivée de la bulle et le corps de la bestiole : un segment qui
 * va de ses pieds (`pied`) jusqu'à sa hauteur, le long du haut local. 0 = en plein dedans.
 */
export function ecartAuCorps(impact: V3, pied: V3, haut: V3, e: Pick<Espece, "taille" | "vol">): number {
  // Les volantes ont le corps centré sur leur position ; les autres, les pieds.
  const bas = e.vol > 0 ? -e.taille * 0.35 : e.taille * 0.2;
  const hautCorps = e.vol > 0 ? e.taille * 0.35 : e.taille * 0.7;
  const dx = impact.x - pied.x;
  const dy = impact.y - pied.y;
  const dz = impact.z - pied.z;
  const le = Math.max(bas, Math.min(hautCorps, dx * haut.x + dy * haut.y + dz * haut.z));
  return Math.hypot(dx - haut.x * le, dy - haut.y * le, dz - haut.z * le);
}

export type Precision = "parfait" | "touche" | "frole" | "rate";

/** Rayon du corps (m) : la bulle le touche si elle arrive à moins de ça (plus son propre rayon). */
export const rayonCorps = (e: Pick<Espece, "taille">) => e.taille * 0.5;

/**
 * Juge un lancer à partir de l'écart au corps. `qualite` (0 à 1) : 1 au cœur, ~0.6 au bord.
 * « Parfait » : au cœur de la bestiole (moins de 45 % de son rayon).
 */
export function juger(ecart: number, e: Pick<Espece, "taille">): { precision: Precision; qualite: number } {
  const r = rayonCorps(e);
  const coeur = r * 0.45;
  if (ecart <= coeur) return { precision: "parfait", qualite: 1 };
  const bord = r + RAYON_BULLE;
  if (ecart <= bord) return { precision: "touche", qualite: 0.95 - (0.35 * (ecart - coeur)) / (bord - coeur) };
  if (ecart <= bord + FROLE) return { precision: "frole", qualite: 0 };
  return { precision: "rate", qualite: 0 };
}

/**
 * Chance de base selon l'état : endormie, essoufflée (le Canigun : il recharge), sonnée,
 * tranquille (elle ne t'a pas vu), en fuite (le Canigun : en garde, ou en train de tirer).
 */
export function chanceDeBase(e: Espece, etat: number): number {
  if (e.cle === "ronflaon") return e.chance; // seul ; à deux, à coup sûr (server.ts)
  if (etat === DORT) return 1;
  if (etat === ESSOUFFLEE || etat === SONNEE || etat === MACONNE) return 0.9;
  if (etat === FLANE) return 0.75;
  if (etat === FUIT || etat === GRONDE || etat === TIRE) return e.chance;
  return 0; // ENBULLE : déjà prise dans une bulle
}

/** Trempée (la vague de la Flaquette) : des points de chance en plus. */
export const BONUS_TREMPEE = 0.15;

/**
 * Chance de capturer une bestiole de l'espèce `e` dans l'état `etat`, touchée avec cette
 * précision (et trempée ou non). Un lancer parfait ajoute 15 points ; un lancer au bord en retire
 * jusqu'à 40 %.
 */
export function chanceDeCapture(e: Espece, etat: number, precision: Precision, qualite: number, trempee = false): number {
  if (etat === ENBULLE) return 0;
  if (precision === "frole" || precision === "rate") return 0;
  const base = Math.min(1, chanceDeBase(e, etat) + (trempee && e.cle !== "ronflaon" ? BONUS_TREMPEE : 0));
  if (e.cle === "ronflaon") return base;
  if (precision === "parfait") return Math.min(1, base + 0.15);
  return Math.min(1, base * qualite);
}

/**
 * Combien de fois la bulle se secoue avant le verdict. Réussie : trois fois. Ratée : d'autant plus
 * de fois que c'est passé près (le tirage `tirage`, entre 0 et 1, était juste au-dessus de la chance).
 */
export function secousses(chance: number, tirage: number): { reussi: boolean; n: number } {
  if (tirage < chance) return { reussi: true, n: 3 };
  const pres = 1 - (tirage - chance) / Math.max(1e-6, 1 - chance);
  return { reussi: false, n: 1 + Math.min(2, Math.floor(pres * 3)) };
}

/** Durée (s) d'une capture qui se secoue `n` fois, de l'enveloppe au verdict. */
export const dureeCapture = (n: number) => ENGLOBE + n * SECOUSSE + VERDICT;

/** Les mots du jugement, pour les retours à l'écran. */
export const MOTS: Record<Precision, string> = { parfait: "Parfait !", touche: "Touché", frole: "Frôlé", rate: "Raté" };
