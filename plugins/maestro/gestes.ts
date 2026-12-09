/**
 * Les gestes du Maestro, faits à la main : le modèle (assets/maestro.glb, sorti de Meshy) a un
 * squelette mais aucune animation. Chaque geste est une liste d'angles par os ; le client les
 * mélange selon ce que fait le boss (diriger, marcher, armer, charger, lancer des notes…).
 *
 * Les angles (radians) tournent autour des axes du modèle au repos (glTF : y en haut, il regarde
 * vers +z, sa gauche est vers +x), quel que soit l'axe propre de l'os :
 * - x > 0 penche vers l'avant (le dos, la tête), recule un membre qui pend (bras, jambe) ;
 * - y > 0 tourne vers sa gauche ;
 * - z > 0 incline vers sa gauche (écarte le bras gauche, rapproche le droit).
 * Un os hérite des angles de ses parents : l'avant-bras suit le bras, puis ajoute les siens.
 */
import { Quaternion, type TransformNode } from "@babylonjs/core";

/** Les os du modèle (rig automatique de Meshy). La baguette est tenue par la main droite. */
export const OS = {
  bassin: "Bone_000",
  dos: "Bone_003",
  dos2: "Bone_002",
  torse: "Bone_001",
  cou: "Bone_027",
  tete: "Bone_026",
  epauleD: "Bone_018",
  brasD: "Bone_017",
  avantBrasD: "Bone_016",
  mainD: "Bone_015",
  epauleG: "Bone_025",
  brasG: "Bone_024",
  avantBrasG: "Bone_023",
  mainG: "Bone_022",
  cuisseD: "Bone_007",
  tibiaD: "Bone_006",
  piedD: "Bone_005",
  cuisseG: "Bone_011",
  tibiaG: "Bone_010",
  piedG: "Bone_009",
} as const;
export type Os = keyof typeof OS;
const NOMS = Object.keys(OS) as Os[];

/** Hauteur du modèle (m) tel qu'il sort du fichier ; le client l'agrandit à la taille du boss. */
export const HAUTEUR_MODELE = 1.9;

/** Une pose : des angles [x, y, z] par os, et le bassin qui monte ou descend (en m du modèle). */
export interface Pose {
  os: Partial<Record<Os, [number, number, number]>>;
  bassin: number;
}

/** Ce que fait le boss en ce moment ; chaque poids va de 0 à 1 (le client fait les fondus). */
export interface Etat {
  /** Le temps musical, en battements (le serveur bat la mesure toutes les 0,625 s). */
  mesure: number;
  /** Il marche (0 à 1) ; `pas` : où il en est de sa foulée (radians) ; `course` : 0 marche, 1 charge. */
  marche: number;
  pas: number;
  course: number;
  /** Il arme un coup de baguette (bras levé, avant de foncer). */
  armer: number;
  /** Il fonce, la baguette en lance. */
  charge: number;
  /** Il lance des notes : `lancer` de 0 à 1 pendant le geste, -1 sinon. */
  lancer: number;
  /** Il vient d'encaisser un coup. */
  touche: number;
  /** Changement de tonalité : les deux bras au ciel. */
  tonalite: number;
  /** La révérence du bis (« c'était une répétition ! ») : de 0 à 1 pendant le geste, -1 sinon. */
  reverence: number;
  /** Vaincu, étendu sur le dos. */
  vaincu: number;
}

export const REPOS: Etat = { mesure: 0, marche: 0, pas: 0, course: 0, armer: 0, charge: 0, lancer: -1, touche: 0, tonalite: 0, reverence: -1, vaincu: 0 };

const lisse = (u: number) => u * u * (3 - 2 * u);
const cloche = (u: number) => (u < 0 || u > 1 ? 0 : Math.sin(Math.PI * u));
const melange = (a: number, b: number, u: number) => a + (b - a) * u;

/** Compose la pose du moment. Pure : se teste et se règle sans moteur 3D. */
export function composer(e: Etat): Pose {
  const os: Pose["os"] = {};
  let bassin = 0;
  const ajoute = (o: Os, x: number, y: number, z: number, w = 1) => {
    if (w === 0) return;
    const a = (os[o] ??= [0, 0, 0]);
    a[0] += x * w;
    a[1] += y * w;
    a[2] += z * w;
  };

  // Les gestes qui prennent les bras : ils effacent d'autant la direction d'orchestre.
  const lance = cloche(e.lancer);
  const rev = e.reverence < 0 ? 0 : cloche(Math.min(1, e.reverence * 1.15));
  const bras = Math.min(1, e.armer + e.charge + lance + e.tonalite + rev + e.vaincu);
  const dirige = 1 - bras;

  // Diriger : le bras droit bat la mesure à quatre temps (en bas sur le temps, remonte entre deux),
  // la baguette pointée vers l'avant ; le gauche accompagne, plus souple ; le buste suit.
  const temps = e.mesure * Math.PI;
  const haut = Math.abs(Math.sin(temps)); // 0 sur le temps, 1 entre deux
  const balaye = Math.sin(temps / 2); // de gauche à droite sur deux temps
  // Le bras reste écarté du corps : la baguette fait presque sa taille, elle passerait à travers.
  const levee = -0.5 - 0.9 * haut;
  const coude = -0.4 - 0.3 * haut;
  ajoute("brasD", levee, 0, -0.5 - 0.15 * haut + 0.2 * balaye, dirige);
  ajoute("avantBrasD", coude, 0, 0, dirige);
  // La main redresse la baguette : la pointe reste vers le ciel, un peu en avant, et fouette sur le temps.
  ajoute("mainD", 0.25 + 0.3 * Math.sin(temps * 2) - levee - coude - 0.06, 0, -0.2, dirige);
  const souple = Math.abs(Math.sin(temps - 0.6));
  ajoute("brasG", -0.55 - 0.45 * souple, 0, 0.35 + 0.15 * balaye, dirige);
  ajoute("avantBrasG", -0.75 - 0.2 * souple, 0, 0, dirige);
  ajoute("mainG", 0.2 * Math.sin(temps), 0, 0, dirige);
  ajoute("torse", 0.06, 0.18 * balaye, 0.05 * balaye, 1 - e.vaincu);
  ajoute("tete", -0.06 + 0.1 * haut, 0.22 * balaye, 0, 1 - e.vaincu);
  // Les genoux plient sur le temps (il danse).
  const plie = (1 - haut) * (1 - e.marche) * (1 - e.vaincu);
  ajoute("cuisseD", -0.12, 0, 0, plie);
  ajoute("cuisseG", -0.12, 0, 0, plie);
  ajoute("tibiaD", 0.24, 0, 0, plie);
  ajoute("tibiaG", 0.24, 0, 0, plie);
  ajoute("piedD", -0.12, 0, 0, plie);
  ajoute("piedG", -0.12, 0, 0, plie);
  bassin -= 0.018 * plie;

  // Marcher, ou courir pendant la charge : les jambes, le bassin, le bras gauche qui balance.
  if (e.marche > 0) {
    const amp = melange(0.45, 0.8, e.course);
    const s = Math.sin(e.pas);
    const genou = (p: number) => Math.max(0, Math.sin(p + 1.2)) * melange(0.7, 1.3, e.course);
    ajoute("cuisseD", -amp * s, 0, 0, e.marche);
    ajoute("cuisseG", amp * s, 0, 0, e.marche);
    ajoute("tibiaD", genou(e.pas), 0, 0, e.marche);
    ajoute("tibiaG", genou(e.pas + Math.PI), 0, 0, e.marche);
    ajoute("piedD", -0.3 * Math.max(0, -s), 0, 0, e.marche);
    ajoute("piedG", -0.3 * Math.max(0, s), 0, 0, e.marche);
    ajoute("brasG", -0.35 * s * (1 - e.charge), 0, 0, e.marche);
    ajoute("bassin", 0, 0.12 * s, 0, e.marche);
    ajoute("torse", 0.05 * e.course, -0.15 * s, 0, e.marche);
    bassin += -0.035 * Math.abs(Math.cos(e.pas)) * e.marche * (1 + e.course);
  }

  // Armer : il se cambre, la baguette brandie au-dessus de la tête, l'autre main vise.
  ajoute("dos", -0.12, 0, 0, e.armer);
  ajoute("torse", -0.3, -0.25, 0, e.armer);
  ajoute("tete", -0.1, 0.2, 0, e.armer);
  ajoute("brasD", -2.5, 0, -0.35, e.armer);
  ajoute("avantBrasD", -0.5, 0, 0, e.armer);
  ajoute("mainD", 0.6, 0, 0, e.armer);
  ajoute("brasG", -1.35, 0, -0.2, e.armer);
  ajoute("avantBrasG", -0.05, 0, 0, e.armer);
  ajoute("cuisseD", 0.35, 0, 0, e.armer * (1 - e.marche));
  ajoute("cuisseG", -0.3, 0, 0, e.armer * (1 - e.marche));
  ajoute("tibiaG", 0.35, 0, 0, e.armer * (1 - e.marche));

  // Charger : penché en avant, la baguette sous le bras comme une lance.
  ajoute("dos", 0.15, 0, 0, e.charge);
  ajoute("torse", 0.4, 0, 0, e.charge);
  ajoute("tete", -0.45, 0, 0, e.charge);
  ajoute("brasD", -0.3, 0, -0.3, e.charge);
  ajoute("avantBrasD", -1.2, 0, 0, e.charge);
  ajoute("mainD", -0.6, 0, 0, e.charge);
  ajoute("brasG", 0.6, 0, 0.5, e.charge);
  ajoute("avantBrasG", -0.6, 0, 0, e.charge);

  // Lancer des notes : la baguette part de derrière l'épaule et fouette vers l'avant, l'autre bras s'ouvre.
  if (lance > 0) {
    const u = lisse(Math.max(0, Math.min(1, e.lancer * 1.6)));
    ajoute("torse", melange(-0.25, 0.3, u), melange(-0.3, 0.25, u), 0, lance);
    ajoute("brasD", melange(-2.6, -1.2, u), 0, -0.3, lance);
    ajoute("avantBrasD", melange(-0.9, -0.1, u), 0, 0, lance);
    ajoute("mainD", melange(0.4, 1.4, u), 0, 0, lance);
    ajoute("brasG", -1.0, 0, 1.0, lance);
    ajoute("avantBrasG", -0.3, 0, 0, lance);
    ajoute("tete", -0.15, 0, 0, lance);
  }

  // Changement de tonalité : les deux bras au ciel, qui ondulent ; il regarde en haut.
  const vague = Math.sin(temps / 2);
  ajoute("brasD", -2.5, 0, -0.45 + 0.25 * vague, e.tonalite);
  ajoute("avantBrasD", -0.3, 0, 0, e.tonalite);
  ajoute("mainD", 0.5, 0, 0, e.tonalite);
  ajoute("brasG", -2.5, 0, 0.45 + 0.25 * vague, e.tonalite);
  ajoute("avantBrasG", -0.3, 0, 0, e.tonalite);
  ajoute("torse", -0.15, 0, 0.08 * vague, e.tonalite);
  ajoute("tete", -0.4, 0, 0, e.tonalite);

  // La révérence : il se plie en deux, une main sur le cœur, l'autre bras en arrière.
  ajoute("dos", 0.3, 0, 0, rev);
  ajoute("torse", 0.65, 0, 0, rev);
  ajoute("tete", 0.25, 0, 0, rev);
  ajoute("brasD", -0.6, 0, 0.75, rev);
  ajoute("avantBrasD", -1.3, 0, 0, rev);
  ajoute("mainD", 0.9, 0, 0, rev);
  ajoute("brasG", 0.7, 0, 0.6, rev);
  ajoute("cuisseD", -0.35, 0, 0, rev);
  ajoute("tibiaD", 0.15, 0, 0, rev);
  ajoute("cuisseG", 0.2, 0, 0, rev);

  // Touché : il recule la tête et le buste, un instant.
  ajoute("torse", -0.28, 0.1, 0, e.touche);
  ajoute("tete", -0.35, -0.2, 0, e.touche);
  ajoute("brasG", -0.4, 0, 0.5, e.touche);

  // Vaincu : bras en croix, la tête sur le côté, les pieds en canard.
  ajoute("brasD", -0.2, 0, -1.0, e.vaincu);
  ajoute("brasG", -0.2, 0, 1.0, e.vaincu);
  ajoute("avantBrasD", -0.3, 0, 0, e.vaincu);
  ajoute("tete", 0.1, 0.7, 0, e.vaincu);
  ajoute("cuisseD", 0, 0, -0.15, e.vaincu);
  ajoute("cuisseG", 0, 0, 0.15, e.vaincu);
  ajoute("piedD", 0.5, -0.4, 0, e.vaincu);
  ajoute("piedG", 0.5, 0.4, 0, e.vaincu);

  return { os, bassin };
}

interface OsAnime {
  noeud: TransformNode;
  repos: Quaternion;
  /** L'orientation de l'os au repos dans le repère du modèle, et son inverse. */
  monde: Quaternion;
  mondeInv: Quaternion;
}

/** Les os d'une copie du modèle, prêts à être posés. */
export interface Squelette {
  os: Map<Os, OsAnime>;
  bassin: { noeud: TransformNode; y: number };
}

/** Retrouve les os (par la fin de leur nom : les copies sont préfixées) et note leur repos. */
export function squelette(noeuds: TransformNode[]): Squelette | undefined {
  const parNom = new Map<string, TransformNode>();
  for (const n of noeuds) {
    const m = /Bone_\d+$/.exec(n.name);
    if (m) parNom.set(m[0], n);
  }
  const os = new Map<Os, OsAnime>();
  const repos = (n: TransformNode) => n.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(n.rotation);
  // Orientation au repos dans le repère du modèle : le produit des repos, du bassin jusqu'à l'os.
  const monde = (n: TransformNode): Quaternion => {
    const q = repos(n);
    const p = n.parent as TransformNode | null;
    return p && /Bone_\d+$/.test(p.name) ? monde(p).multiply(q) : q;
  };
  for (const nom of NOMS) {
    const n = parNom.get(OS[nom]);
    if (!n) return undefined;
    n.rotationQuaternion ??= Quaternion.FromEulerVector(n.rotation);
    const m = monde(n);
    os.set(nom, { noeud: n, repos: repos(n), monde: m, mondeInv: Quaternion.Inverse(m) });
  }
  const b = os.get("bassin")!.noeud;
  return { os, bassin: { noeud: b, y: b.position.y } };
}

const tmp = new Quaternion();
const delta = new Quaternion();

/**
 * Pose le squelette : rotation locale = repos × monde⁻¹ × delta × monde, ce qui fait tourner l'os
 * autour des axes du modèle (et non des siens, que le rig automatique a mis n'importe comment).
 */
export function appliquer(s: Squelette, pose: Pose) {
  for (const [nom, o] of s.os) {
    const a = pose.os[nom];
    if (!a) {
      o.noeud.rotationQuaternion!.copyFrom(o.repos);
      continue;
    }
    Quaternion.RotationYawPitchRollToRef(a[1], a[0], a[2], delta);
    o.repos.multiplyToRef(o.mondeInv, tmp);
    tmp.multiplyInPlace(delta);
    tmp.multiplyToRef(o.monde, o.noeud.rotationQuaternion!);
  }
  s.bassin.noeud.position.y = s.bassin.y + pose.bassin;
}
