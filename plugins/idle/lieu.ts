/**
 * Géographie de l'Île du Gloubi, partagée par server.ts (sol, passerelle, collisions)
 * et scene3d.ts (marmite, machines, effets). Fonctions pures.
 *
 * L'île flotte au nord-ouest de la Place (plugin arena, rayon 24 autour de l'origine),
 * entre la Tour du Vertige (nord) et le Flipper Géant (ouest) de l'archipel.
 */

export const ILE = { x: -44, y: 0, z: 44, r: 13 };
/** Rayon de la Place (plugin arena) : la passerelle part de son bord. */
export const PLACE_R = 24;

/** La marmite est au centre de l'île. */
export const MARMITE = { x: ILE.x, y: ILE.y, z: ILE.z };
/** Distance au centre de la marmite pour pouvoir touiller (client). */
export const STIR_RADIUS = 4.5;
/** Tolérance côté serveur (latence, interpolation). */
export const STIR_RADIUS_SERVER = 6.5;

/** Direction de la Place vers l'île (unitaire) et passerelle entre les deux bords. */
const len = Math.hypot(ILE.x, ILE.z);
export const DIR = { x: ILE.x / len, z: ILE.z / len };
export const PASSERELLE = (() => {
  const from = PLACE_R - 1.5; // un peu dans la Place
  const to = len - ILE.r + 1.5; // un peu dans l'île
  const mid = (from + to) / 2;
  return { x: DIR.x * mid, z: DIR.z * mid, longueur: to - from, largeur: 3.2, rot: Math.atan2(DIR.x, DIR.z) };
})();

export const distXZ = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Taille de la marmite affichée selon les agrandissements (plafonnée pour rester sur l'île). */
export const potScale = (cuve: number) => 1 + Math.min(0.8, cuve * 0.1);

/**
 * Où afficher chaque machine : un anneau par sorte autour de la marmite.
 * `max` = combien on en dessine au plus (les suivantes ne se voient plus, le chiffre est dans la fenêtre).
 */
export const ANNEAUX: Record<string, { r: number; max: number }> = {
  cuillere: { r: 5.4, max: 16 },
  mixeur: { r: 7.2, max: 12 },
  marmite: { r: 9, max: 8 },
  usine: { r: 10.9, max: 5 },
  fusee: { r: 10.9, max: 4 },
  // Le trou noir flotte au-dessus de l'île : un seul, qui grossit.
  "trou-noir": { r: 0, max: 1 },
};

/** Angle (cos = x, sin = z) par lequel la passerelle arrive sur l'île : on y laisse un couloir libre. */
export const ENTREE = Math.atan2(-DIR.z, -DIR.x);
const COULOIR = 0.9; // rad

/** Position du i-ème emplacement d'une sorte de machine (xz monde) et son angle. */
export function slot(key: string, i: number): { x: number; z: number; a: number } {
  const ring = ANNEAUX[key] ?? { r: 6, max: 1 };
  // Usines et fusées se partagent le grand anneau : on les intercale.
  const shared = key === "usine" || key === "fusee";
  const n = shared ? 10 : ring.max;
  const k = shared ? i * 2 + (key === "fusee" ? 1 : 0) : i;
  const arc = Math.PI * 2 - COULOIR;
  const a = ENTREE + COULOIR / 2 + ((k + 0.5) / n) * arc;
  return { x: MARMITE.x + Math.cos(a) * ring.r, z: MARMITE.z + Math.sin(a) * ring.r, a };
}
