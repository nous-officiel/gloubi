/**
 * Le Centre spatial gloubique : géographie (partagée par server.ts et client.ts), et passage des
 * mètres du simulateur aux unités du monde (la fusée doit rester visible en montant).
 * L'île flotte au nord-est de la Place (plugin arena, rayon 24), entre la Tour et les Champignons.
 */
export const ILE = { x: 46, y: 0, z: 46, r: 15 };
export const PLACE_R = 24;
const len = Math.hypot(ILE.x, ILE.z);
/** De la Place vers l'île (unitaire). */
export const DIR = { x: ILE.x / len, z: ILE.z / len };
export const PASSERELLE = (() => {
  const from = PLACE_R - 1.5;
  const to = len - ILE.r + 1.5;
  const mid = (from + to) / 2;
  return { x: DIR.x * mid, z: DIR.z * mid, longueur: to - from, largeur: 3.6, rot: Math.atan2(DIR.x, DIR.z) };
})();
/** Pas de tir : au fond de l'île, loin de la passerelle. Le dessus de la dalle est à `y`. */
export const PAD = { x: ILE.x + DIR.x * 5, y: 0.6, z: ILE.z + DIR.z * 5 };
/** Pupitre du centre de contrôle : près de l'arrivée de la passerelle, sur le côté. */
const cote = { x: -DIR.z, z: DIR.x };
export const CONTROLE = { x: ILE.x - DIR.x * 8 + cote.x * 6, z: ILE.z - DIR.z * 8 + cote.z * 6 };
export const PORTEE_CONTROLE = 3.5;
/**
 * Grand écran de télémétrie, tourné vers la passerelle. `rot` : rotation autour de Y qui amène
 * la face avant d'un plan Babylon (normale -Z) face à la Place.
 */
export const ECRAN = { x: ILE.x - DIR.x * 3 - cote.x * 8, y: 5, z: ILE.z - DIR.z * 3 - cote.z * 8, largeur: 8, hauteur: 4.5, rot: Math.atan2(DIR.x, DIR.z) };
/** Le mur des écussons (les succès du joueur), sous le grand écran, dans le même plan. */
export const MUR = { x: ECRAN.x, y: 1.5, z: ECRAN.z, largeur: 6.4, hauteur: 2.1, rot: ECRAN.rot };

/** Taille des fusées dans le monde (1 m réel = ECHELLE unité). */
export const ECHELLE = 0.4;
const LINEAIRE = 60;
/**
 * Mètres → unités : à l'échelle jusqu'à 60 unités (150 m), puis logarithmique, pour que la fusée
 * reste visible depuis l'île en montant (1 km ≈ 175 u, 100 km ≈ 450 u, l'orbite ≈ 500 u).
 */
export function comprimer(m: number): number {
  const u = m * ECHELLE;
  if (Math.abs(u) <= LINEAIRE) return u;
  return Math.sign(u) * (LINEAIRE + LINEAIRE * Math.log(Math.abs(u) / LINEAIRE));
}
