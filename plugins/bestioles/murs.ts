/**
 * Les murs du Limaçon : leurs mesures, le plan de chaque ouvrage (un mur, un mur à meurtrière, un
 * bastion, le muret d'un Limaçon sauvage) et de quoi juger où on a le droit de les poser. Règles
 * pures, partagées par chantier.ts (le serveur bâtit), client.ts (le fantôme de visée, le rendu)
 * et les tests.
 *
 * Un ouvrage est fait de pans. Chaque pan est une entité : un corps immobile (une boîte) que la
 * physique connaît (il arrête les joueurs, les tirs et l'arc des bulles) et des points de vie (le
 * plugin combat). Le repère d'un ouvrage : l'origine au point visé, +z dans le sens du regard du
 * bâtisseur (il est derrière, côté -z), +x le long du mur.
 */
import { haut, redresse, versLocal, versMonde, type Vec } from "../physics/planete.js";

/** Le mur tel qu'il sort du fichier (assets/mur.glb) : largeur, hauteur, épaisseur (m). */
export const MODELE_MUR = { l: 1, h: 0.6, e: 0.115 };
/** Un mur de joueur (m). */
export const LARGEUR = 3.2;
export const HAUTEUR = 1.92;
export const EPAISSEUR = 0.36;
/** Le mur à meurtrière (★★★) : sa largeur totale, et la fente (trop étroite pour un joueur). */
export const LARGEUR_MEURTRIERE = 4.2;
export const FENTE = 0.3;
/** Le muret d'un Limaçon sauvage. */
export const LARGEUR_MURET = 2.2;
export const HAUTEUR_MURET = 1.3;
/** On l'enfonce un peu : sur une pente, pas de jour dessous. */
export const ENFONCE = 0.22;
/** Jusqu'où on peut bâtir (m), combien de temps ça tient (s), combien d'ouvrages à la fois. */
export const PORTEE_MUR = 15;
export const DUREE_MUR = 20;
export const DUREE_MURET = 12;
export const OUVRAGES_MAX = 2;
/** Les dernières secondes, il s'effrite (les clients le montrent). */
export const EFFRITE_S = 3;
/** Le mur monte rang par rang (s) ; cinq rangs de parpaings. */
export const MONTEE_S = 0.6;
export const RANGS = 5;
/** La pente la plus raide où l'on bâtit (produit scalaire de la normale du sol et du haut). */
export const PENTE_MIN = 0.55;
/** Bien campé : à moins de ça (m) d'un de ses murs, on encaisse mieux. */
export const ABRI_M = 4;
export const ABRI_K = 0.85;

export type Ouvrage = "mur" | "meurtriere" | "bastion" | "muret";

export interface Pan {
  /** Son centre dans le repère de l'ouvrage (m), et son lacet (rad, > 0 : il tourne vers la gauche vu de dessus). */
  x: number;
  z: number;
  lacet: number;
  largeur: number;
  hauteur: number;
  pv: number;
  /** La moitié du modèle qu'on montre : 0 = tout, -1 = la gauche (x < 0), 1 = la droite. */
  coupe: -1 | 0 | 1;
}

const pan = (x: number, z: number, lacet: number, largeur: number, pv: number, coupe: -1 | 0 | 1 = 0, hauteur = HAUTEUR): Pan => ({ x, z, lacet, largeur, hauteur, pv, coupe });

/** Les deux demi-pans d'un mur à meurtrière, autour de (x, z), tournés de `lacet`. */
function meurtriere(x: number, z: number, lacet: number, pv: number): Pan[] {
  const l = (LARGEUR_MEURTRIERE - FENTE) / 2;
  const d = FENTE / 2 + l / 2;
  return [pan(x - Math.cos(lacet) * d, z + Math.sin(lacet) * d, lacet, l, pv, -1), pan(x + Math.cos(lacet) * d, z - Math.sin(lacet) * d, lacet, l, pv, 1)];
}

/** L'angle (rad) dont les ailes d'un bastion se referment vers le bâtisseur. */
export const AILE = (50 * Math.PI) / 180;

/** Le plan d'un ouvrage : ses pans. */
export function plan(o: Ouvrage): Pan[] {
  switch (o) {
    case "mur":
      return [pan(0, 0, 0, LARGEUR, 300)];
    case "meurtriere":
      return meurtriere(0, 0, 0, 180);
    case "bastion": {
      // Le pan du milieu (percé), et deux ailes accrochées à ses bouts, rabattues vers le bâtisseur.
      // (Elles mordent un peu sur lui : le coin est plein, malgré les bouts en quinconce du modèle.)
      const bout = LARGEUR_MEURTRIERE / 2 - 0.2;
      const dx = (Math.cos(AILE) * LARGEUR) / 2;
      const dz = (Math.sin(AILE) * LARGEUR) / 2;
      return [...meurtriere(0, 0, 0, 150), pan(-bout - dx, -dz, -AILE, LARGEUR, 250), pan(bout + dx, -dz, AILE, LARGEUR, 250)];
    }
    case "muret":
      return [pan(0, 0, 0, LARGEUR_MURET, 120, 0, HAUTEUR_MURET)];
  }
}

/** L'ouvrage que bâtit une espèce, selon la force de son lien (★★★ : 1,4). */
export function ouvrageDe(espece: string, force: number): Ouvrage {
  if (espece === "colimacon") return "bastion";
  return force > 1 ? "meurtriere" : "mur";
}

/**
 * Un vecteur du repère de l'ouvrage -> le repère horizontal local (x, z), pour un ouvrage tourné
 * de `cap` (rad, 0 = vers +z, comme le cap des bestioles).
 */
export function tourne(x: number, z: number, cap: number): { x: number; z: number } {
  const c = Math.cos(cap);
  const s = Math.sin(cap);
  return { x: x * c + z * s, z: -x * s + z * c };
}
/** L'inverse : un vecteur horizontal local -> le repère d'un pan tourné de `cap`. */
export function detourne(x: number, z: number, cap: number): { x: number; z: number } {
  const c = Math.cos(cap);
  const s = Math.sin(cap);
  return { x: x * c - z * s, z: x * s + z * c };
}

/**
 * Ce point (dans le repère du pan : x le long du mur, y vers le haut depuis son centre, z à
 * travers) est-il dans le pan, à `marge` m près ? Pour refuser de murer un joueur ou une bestiole.
 */
export function dansPan(p: { x: number; y: number; z: number }, largeur: number, hauteur: number, marge: number, margeHaut = marge): boolean {
  return Math.abs(p.x) < largeur / 2 + marge && Math.abs(p.z) < EPAISSEUR / 2 + marge && Math.abs(p.y) < hauteur / 2 + margeHaut;
}

/** Les marges autour d'un joueur (son rayon, sa demi-hauteur) et d'une bestiole (m). */
export const MARGE_JOUEUR = 0.5;
export const MARGE_JOUEUR_HAUT = 0.95;

/** Où en est la montée d'un mur né il y a `age` s : combien de rangs sont posés (0 à RANGS), et la part du mur visible (0 à 1). */
export function montee(age: number): { rangs: number; k: number } {
  const rangs = Math.max(0, Math.min(RANGS, Math.floor((age / MONTEE_S) * RANGS) + 1));
  return { rangs: age < 0 ? 0 : rangs, k: age < 0 ? 0 : rangs / RANGS };
}

/** L'état d'un mur d'après ses pv : 0 intact, 1 fissuré, 2 près de tomber. */
export const fissures = (pv: number, max: number) => (max <= 0 || pv > max * 0.66 ? 0 : pv > max * 0.33 ? 1 : 2);

// --- Poser un ouvrage sur le sol : le même calcul pour le serveur (qui bâtit) et le fantôme du client ---

/** Ce que rend un lancer de rayon vers le sol. */
export interface Sol {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** Faux : on ne bâtit pas là-dessus (une caisse qui roule, un autre mur). */
  ferme?: boolean;
}
/** Un pan posé : son centre dans le monde, le haut à cet endroit, son cap (rad), et le pan du plan. */
export interface Pose {
  centre: Vec;
  haut: Vec;
  cap: number;
  pan: Pan;
}
export type Refus = "sol" | "pente" | "quelquun" | "bestiole" | "loin";

/** Un point du monde dans le repère d'un pan posé (x le long, y vers le haut depuis son centre, z à travers). */
export function dansLeRepere(p: Vec, pose: { centre: Vec; haut: Vec; cap: number }): { x: number; y: number; z: number } {
  const l = versLocal(pose.haut, { x: p.x - pose.centre.x, y: p.y - pose.centre.y, z: p.z - pose.centre.z }, { x: 0, y: 0, z: 0 });
  const d = detourne(l.x, l.z, pose.cap);
  return { x: d.x, y: l.y, z: d.z };
}

/**
 * Pose chaque pan d'un ouvrage sur le sol : `point` est le point visé, `devant` la direction du
 * regard du bâtisseur (monde), `sol(de, a)` lance un rayon et rend le premier sol touché. Refuse
 * (sans rien poser) s'il manque du sol sous un pan, ou s'il est trop raide.
 */
export function poser(ouvrage: Ouvrage, point: Vec, devant: Vec, sol: (de: Vec, a: Vec) => Sol | undefined): Pose[] | { refus: Refus } {
  const up0 = haut(point.x, point.y, point.z, { x: 0, y: 0, z: 0 });
  const loc = versLocal(up0, devant, { x: 0, y: 0, z: 0 });
  if (Math.hypot(loc.x, loc.z) < 1e-4) return { refus: "sol" };
  const cap = Math.atan2(loc.x, loc.z);
  const poses: Pose[] = [];
  for (const p of plan(ouvrage)) {
    const d = tourne(p.x, p.z, cap);
    const e = versMonde(up0, d.x, d.z, { x: 0, y: 0, z: 0 });
    const au = { x: point.x + e.x, y: point.y + e.y, z: point.z + e.z };
    const s = sol({ x: au.x + up0.x * 1.4, y: au.y + up0.y * 1.4, z: au.z + up0.z * 1.4 }, { x: au.x - up0.x * 2.2, y: au.y - up0.y * 2.2, z: au.z - up0.z * 2.2 });
    if (!s || s.ferme === false) return { refus: "sol" };
    const up = haut(s.x, s.y, s.z, { x: 0, y: 0, z: 0 });
    if (s.nx * up.x + s.ny * up.y + s.nz * up.z < PENTE_MIN) return { refus: "pente" };
    const k = p.hauteur / 2 - ENFONCE;
    poses.push({ centre: { x: s.x + up.x * k, y: s.y + up.y * k, z: s.z + up.z * k }, haut: up, cap: cap + p.lacet, pan: p });
  }
  return poses;
}

/** Un joueur (son centre) est-il pris dans un de ces pans ? */
export const mureJoueur = (poses: readonly Pose[], j: Vec) => poses.some((p) => dansPan(dansLeRepere(j, p), p.pan.largeur, p.pan.hauteur, MARGE_JOUEUR, MARGE_JOUEUR_HAUT));
/** Une bestiole (ses pieds, sa taille) est-elle prise dans un de ces pans ? */
export function mureBestiole(poses: readonly Pose[], pieds: Vec, taille: number): boolean {
  return poses.some((p) => {
    const k = taille * 0.45;
    const coeur = { x: pieds.x + p.haut.x * k, y: pieds.y + p.haut.y * k, z: pieds.z + p.haut.z * k };
    return dansPan(dansLeRepere(coeur, p), p.pan.largeur, p.pan.hauteur, taille * 0.5);
  });
}

/** Le quaternion d'un pan posé : droit selon le haut local, tourné de son cap. */
export function orientation(up: Vec, cap: number) {
  const q = redresse(up, { x: 0, y: 0, z: 0, w: 1 });
  const s = Math.sin(cap / 2);
  const c = Math.cos(cap / 2);
  return { x: q.x * c - q.z * s, y: q.w * s + q.y * c, z: q.z * c + q.x * s, w: q.w * c - q.y * s };
}
