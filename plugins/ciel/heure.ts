/**
 * L'heure du ciel, en fonctions pures (serveur et client, sans Babylon) : la même pour tout le
 * monde, calée sur l'horloge, plus un décalage partagé (composant `horloge`, voir server.ts) que
 * d'autres plugins peuvent faire avancer (événement serveur `ciel:avancer`).
 *
 * Le soleil se lit dans le repère LOCAL (haut = celui de l'endroit, sur la planète) : partout
 * où l'on est, il fait jour 80 % du temps et nuit 20 % (4 min sur 20), tous en même temps.
 */

/** Durée d'une journée complète. */
export const JOURNEE_MS = 20 * 60 * 1000;
/** Part du cycle passée de jour (le reste : la nuit, aube et crépuscule à cheval sur les deux). */
export const PART_JOUR = 0.8;
/** Heures du lever et du coucher : là où le ciel passe à moitié jour (voir `directionSoleil`). */
export const LEVER = 0.233;
export const COUCHER = 0.767;

/** Le décalage de l'horloge du ciel (composant `horloge`) : `decalage`, plus `ajout` étalé sur `duree` s depuis `debut`. */
export interface Horloge {
  decalage: number;
  ajout: number;
  debut: number;
  duree: number;
}

const lisse = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Le décalage (ms) à ajouter à l'horloge à l'instant `now` (une avance en cours glisse doucement). */
export function decalage(h: Horloge | undefined, now = Date.now()): number {
  if (!h) return 0;
  const t = h.duree > 0 ? (now - h.debut) / (h.duree * 1000) : 1;
  return h.decalage + h.ajout * lisse(t);
}

/** L'instant du ciel : l'horloge, décalée. */
export const instant = (h: Horloge | undefined, now = Date.now()) => now + decalage(h, now);

/** Où en est le cycle (0..1, 0 = lever) à l'instant du ciel `t`. */
export const phase = (t: number) => (((t % JOURNEE_MS) + JOURNEE_MS) % JOURNEE_MS) / JOURNEE_MS;

/**
 * Heure du jour (0..1, 0 = minuit, 0.5 = midi) à l'instant du ciel `t`. Le soleil n'avance pas à
 * vitesse constante : il traverse le ciel lentement (80 % du cycle) et file sous l'horizon (20 %).
 */
export function heureDuJour(t = Date.now()): number {
  const p = phase(t);
  const heure = p < PART_JOUR ? LEVER + (p / PART_JOUR) * (COUCHER - LEVER) : COUCHER + ((p - PART_JOUR) / (1 - PART_JOUR)) * (1 - COUCHER + LEVER);
  return heure % 1;
}

/** La phase (0..1, 0 = lever) où il est cette heure-là, en journée (LEVER..COUCHER). */
export const phaseDe = (heure: number) => ((heure - LEVER) / (COUCHER - LEVER)) * PART_JOUR;

/** Direction du soleil dans le repère local pour une heure donnée (y > 0 : au-dessus de l'horizon). */
export function directionSoleil<T extends { x: number; y: number; z: number }>(heure: number, out: T): T {
  const a = (heure - 0.25) * Math.PI * 2; // 0.25 = lever à l'est, 0.5 = midi
  // Le soleil monte haut : on décale vers le haut pour des journées plus longues que les nuits.
  out.x = Math.cos(a);
  out.y = Math.sin(a) * 0.9 + 0.18;
  out.z = 0.35;
  const n = Math.hypot(out.x, out.y, out.z);
  out.x /= n;
  out.y /= n;
  out.z /= n;
  return out;
}

/** Le soleil est-il couché (ou presque) ? */
export function estNuit(t = Date.now()): boolean {
  const a = (heureDuJour(t) - 0.25) * Math.PI * 2;
  return Math.sin(a) * 0.9 + 0.18 < 0.05;
}
