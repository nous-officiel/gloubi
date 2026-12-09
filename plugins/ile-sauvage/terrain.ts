/**
 * L'île sauvage, loin sous l'archipel : relief, lieux, arbres. Fonctions pures et
 * déterministes (une graine) : le serveur (collisions, bâtiments) et le client (affichage)
 * calculent exactement la même île, sans rien s'envoyer.
 *
 *   y = 0      l'archipel (la Place, zone sûre)
 *   y ≈ -30    mers de nuages (plugin ciel)
 *   y = MER    la mer ; l'île monte jusqu'à ~70 m au-dessus, au nord-est
 */

export const MER = -150;
/** Côté de la carte (m) et nombre de points par côté : un point tous les 3 m. */
export const TAILLE = 768;
export const N = 257;
const PAS = TAILLE / (N - 1);
/** Rayon de l'île (m), centrée sous l'archipel. */
const R = 290;

// --- Bruit ------------------------------------------------------------------------------------

/** Générateur pseudo-aléatoire à graine (mulberry32). */
export function hasard(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = (() => {
  const r = hasard(1789);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  return Uint8Array.from([...p, ...p]);
})();
const GRAD = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

/** Bruit de simplexe 2D, dans [-1, 1]. */
function simplexe(x: number, y: number): number {
  const s = (x + y) * F2;
  const i = Math.floor(x + s);
  const j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - (i - t);
  const y0 = y - (j - t);
  const [i1, j1] = x0 > y0 ? [1, 0] : [0, 1];
  const x1 = x0 - i1 + G2;
  const y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2;
  const y2 = y0 - 1 + 2 * G2;
  const ii = i & 255;
  const jj = j & 255;
  let n = 0;
  const coin = (gx: number, gy: number, g: number) => {
    const tt = 0.5 - gx * gx - gy * gy;
    if (tt <= 0) return 0;
    const [ax, ay] = GRAD[g % 8]!;
    return tt ** 4 * (ax * gx + ay * gy);
  };
  n += coin(x0, y0, PERM[ii + PERM[jj]!]!);
  n += coin(x1, y1, PERM[ii + i1 + PERM[jj + j1]!]!);
  n += coin(x2, y2, PERM[ii + 1 + PERM[jj + 1]!]!);
  return 70 * n;
}

/** Plusieurs octaves de bruit : des grandes formes et du détail. Dans [-1, 1] environ. */
function fbm(x: number, y: number, octaves: number): number {
  let somme = 0;
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    somme += amp * simplexe(x, y);
    total += amp;
    x = x * 2.03 + 17.1;
    y = y * 2.03 - 9.7;
    amp *= 0.5;
  }
  return somme / total;
}

/** Bruit « en crêtes » (lignes de montagnes), dans [0, 1]. */
function cretes(x: number, y: number, octaves: number): number {
  let somme = 0;
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const v = 1 - Math.abs(simplexe(x, y));
    somme += amp * v * v;
    total += amp;
    x = x * 2.1 - 3.3;
    y = y * 2.1 + 5.9;
    amp *= 0.5;
  }
  return somme / total;
}

const lisse = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --- Relief -----------------------------------------------------------------------------------

/** Hauteur naturelle au-dessus de la mer (m), avant d'aplanir les lieux habités. */
export function hauteurBrute(x: number, z: number): number {
  // Côte découpée : on déforme l'espace avant de mesurer la distance au centre.
  const wx = x + 45 * fbm(x * 0.003 + 11, z * 0.003 - 7, 3);
  const wz = z + 45 * fbm(x * 0.003 - 23, z * 0.003 + 5, 3);
  const d = Math.hypot(wx, wz) / R + 0.12 * fbm(x * 0.01, z * 0.01, 3);
  const terre = 1 - lisse(0.7, 1.02, d);

  const collines = fbm(x * 0.006 + 3, z * 0.006 + 9, 5) * 0.5 + 0.5;
  // Un massif au nord-est, avec des crêtes.
  const massif = 1 - lisse(0.15, 1, Math.hypot(x - 125, z - 115) / 175);
  const crete = cretes(x * 0.006 + 1.7, z * 0.006 - 2.2, 5);
  let sol = 5 + 16 * collines + massif * (10 + 62 * crete * crete);
  // Le cœur de l'île, sous l'archipel, reste plutôt doux (on y atterrit).
  sol *= 1 - 0.35 * (1 - lisse(0, 0.35, Math.hypot(x, z) / R));

  const fond = -24 + 6 * fbm(x * 0.01 + 40, z * 0.01, 2);
  let h = fond + (sol - fond) * terre;
  // Plages : la pente s'adoucit juste au-dessus de l'eau.
  if (h > 0 && h < 5) h = 5 * (h / 5) ** 1.7;
  return h;
}

/** Pente (dénivelé par mètre) de hauteurBrute, approchée. */
export function penteBrute(x: number, z: number): number {
  const e = 2;
  return Math.hypot(hauteurBrute(x + e, z) - hauteurBrute(x - e, z), hauteurBrute(x, z + e) - hauteurBrute(x, z - e)) / (2 * e);
}

// --- Lieux ------------------------------------------------------------------------------------

export type Sorte = "village" | "ferme" | "camp" | "port" | "phare" | "cabane";
export interface Lieu {
  nom: string;
  sorte: Sorte;
  x: number;
  z: number;
  /** Rayon aplani (m), et hauteur du sol aplani au-dessus de la mer. */
  r: number;
  sol: number;
  /** Orientation (rad) : vers où regardent les portes (port : vers la mer). */
  rot: number;
}

/** Premier point de la côte (hauteur ≤ 1 m) en partant du centre dans la direction `angle`. */
function cote(angle: number): { x: number; z: number; d: number } {
  for (let d = 60; d < TAILLE / 2; d += 2) {
    const x = Math.cos(angle) * d;
    const z = Math.sin(angle) * d;
    if (hauteurBrute(x, z) <= 1) return { x, z, d };
  }
  return { x: Math.cos(angle) * R, z: Math.sin(angle) * R, d: R };
}

function calculerLieux(): Lieu[] {
  const lieux: Lieu[] = [];
  const sol = (x: number, z: number) => Math.max(2.5, hauteurBrute(x, z));
  const ajoute = (nom: string, sorte: Sorte, x: number, z: number, r: number, rot: number, h = sol(x, z)) =>
    lieux.push({ nom, sorte, x, z, r, sol: h, rot });

  ajoute("Le Village", "village", -75, 85, 36, 0);
  ajoute("La Ferme", "ferme", 95, -100, 30, 0.6);
  ajoute("Le Camp des Crêtes", "camp", 150, 60, 18, -2.2);
  {
    const a = (225 * Math.PI) / 180;
    const c = cote(a);
    const d = c.d - 16;
    ajoute("Le Port", "port", Math.cos(a) * d, Math.sin(a) * d, 26, a, 2.5);
  }
  {
    const a = (100 * Math.PI) / 180;
    const c = cote(a);
    const d = c.d - 6;
    ajoute("Le Phare", "phare", Math.cos(a) * d, Math.sin(a) * d, 9, a);
  }
  // Cabanes isolées, là où c'est plat, loin des autres lieux.
  const r = hasard(42);
  let essais = 0;
  let n = 0;
  while (n < 8 && essais++ < 2000) {
    const a = r() * Math.PI * 2;
    const d = 40 + r() * (R * 0.75);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const h = hauteurBrute(x, z);
    if (h < 4 || h > 40 || penteBrute(x, z) > 0.3) continue;
    if (lieux.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 45)) continue;
    n++;
    ajoute(`La Cabane ${["du Pêcheur", "du Bûcheron", "Perdue", "aux Corbeaux", "du Garde", "Bancale", "du Sorcier", "d'Oncle Jo"][n - 1]}`, "cabane", x, z, 8, r() * Math.PI * 2, h);
  }
  return lieux;
}

export const LIEUX: readonly Lieu[] = calculerLieux();

/** Hauteur du sol au-dessus de la mer (m), lieux aplanis compris. C'est elle qui fait foi. */
export function hauteur(x: number, z: number): number {
  let h = hauteurBrute(x, z);
  for (const l of LIEUX) {
    const d = Math.hypot(x - l.x, z - l.z);
    if (d > l.r + 20) continue;
    const w = 1 - lisse(l.r, l.r + 20, d);
    h += (l.sol - h) * w;
  }
  return h;
}

/** Les hauteurs de la grille (au-dessus de la mer), rangées comme l'attend `physics:terrain`. */
export function grille(): Float32Array {
  const h = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) h[iz * N + ix] = hauteur(-TAILLE / 2 + ix * PAS, -TAILLE / 2 + iz * PAS);
  }
  return h;
}

/** Hauteur du sol telle que la voient les collisions (interpolée dans la grille), en y du monde. */
export function solMonde(x: number, z: number, g: Float32Array): number {
  const fx = Math.min(N - 1.0001, Math.max(0, (x + TAILLE / 2) / PAS));
  const fz = Math.min(N - 1.0001, Math.max(0, (z + TAILLE / 2) / PAS));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const h00 = g[iz * N + ix]!;
  const h10 = g[iz * N + ix + 1]!;
  const h01 = g[(iz + 1) * N + ix]!;
  const h11 = g[(iz + 1) * N + ix + 1]!;
  // Deux triangles par case (comme le maillage) : on reste sous la surface réelle à ±quelques cm.
  const h = tx + tz < 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  return MER + h;
}

// --- Végétation -------------------------------------------------------------------------------

/** Densité de forêt (> 0.05 : des arbres poussent), pour placer les arbres et assombrir leur sol. */
export function foret(x: number, z: number): number {
  return fbm(x * 0.008 + 50, z * 0.008 - 20, 3);
}

/** Variations douces du sol (herbe grasse ou sèche), dans [-1, 1] environ. */
export function nuance(x: number, z: number): number {
  return fbm(x * 0.012 - 7, z * 0.012 + 31, 3);
}

export interface Arbre {
  x: number;
  z: number;
  /** Taille (1 = un sapin de ~9 m). */
  h: number;
  sorte: "sapin" | "feuillu";
  /** Angle (rad), pour varier. */
  rot: number;
}

/** Les arbres : en forêts (bruit), pas sur les plages, les pentes raides ni les lieux habités. */
export function arbres(): Arbre[] {
  const r = hasard(2024);
  const out: Arbre[] = [];
  for (let i = 0; i < 9000 && out.length < 420; i++) {
    const x = (r() - 0.5) * TAILLE * 0.85;
    const z = (r() - 0.5) * TAILLE * 0.85;
    if (foret(x, z) < 0.05) continue;
    const h = hauteur(x, z);
    if (h < 4 || h > 62) continue;
    if (penteBrute(x, z) > 0.55) continue;
    if (LIEUX.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 6)) continue;
    if (out.some((a) => Math.abs(a.x - x) < 4 && Math.abs(a.z - z) < 4)) continue;
    const sapin = h > 22 || r() < 0.45;
    out.push({ x, z, h: 0.75 + r() * 0.6, sorte: sapin ? "sapin" : "feuillu", rot: r() * Math.PI * 2 });
  }
  return out;
}

/** Rochers éparpillés (surtout en montagne). */
export function rochers(): Array<{ x: number; z: number; t: number; rot: number }> {
  const r = hasard(77);
  const out: Array<{ x: number; z: number; t: number; rot: number }> = [];
  for (let i = 0; i < 3000 && out.length < 45; i++) {
    const x = (r() - 0.5) * TAILLE * 0.8;
    const z = (r() - 0.5) * TAILLE * 0.8;
    const h = hauteur(x, z);
    if (h < 1 || (h < 20 && r() < 0.7)) continue;
    if (LIEUX.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 4)) continue;
    out.push({ x, z, t: 1.2 + r() * 2.5, rot: r() * Math.PI * 2 });
  }
  return out;
}

/** Le lieu où l'on se trouve (pour annoncer « Le Village » en y entrant). */
export function lieuEn(x: number, z: number): Lieu | undefined {
  return LIEUX.find((l) => Math.hypot(l.x - x, l.z - z) < l.r + 10);
}
