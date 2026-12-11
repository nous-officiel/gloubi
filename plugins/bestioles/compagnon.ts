/**
 * La bestiole qui t'accompagne marche derrière toi, au sol (les volantes un peu au-dessus) :
 * règles pures de son pas, partagées par client.ts et les tests. Chaque client la fait suivre
 * de son côté (c'est du décor : le serveur ne sait que qui accompagne qui).
 */

/** À quelle distance (m) elle se tient de son dresseur : plus loin pour les grosses. */
export const distanceSuivi = (taille: number) => 1.3 + taille * 0.65;

/** Au-delà (m), elle ne court plus : elle te rejoint d'un coup (une bulle qui éclate à côté de toi). */
export const TROP_LOIN = 24;
/** Au-delà (m) d'écart de hauteur, une fois son dresseur au sol (une île flottante, une falaise) : pareil. */
export const TROP_HAUT = 6;

/** Son échelle, en compagnon : un peu plus petite que sauvage, et le Ronflaon reste raisonnable. */
export const echelleCompagnon = (taille: number) => Math.min(0.85, 1.25 / taille);

/**
 * La vitesse qu'elle vise (m/s) selon son retard sur la distance de suivi (m) : rien tant
 * qu'elle est assez près, puis de plus en plus vite (un joueur court à 5 m/s, elle va jusqu'à 9
 * pour le rattraper).
 */
export function vitesseSuivi(retard: number): number {
  if (retard <= 0) return 0;
  return Math.min(9, 1.4 + retard * 2.4);
}

/** Tourner un cap vers un autre, au plus `max` rad, par le plus court. */
export function tourner(de: number, vers: number, max: number): number {
  let d = vers - de;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return de + Math.max(-max, Math.min(max, d));
}
