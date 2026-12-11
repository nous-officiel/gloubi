/**
 * Le Galetou en chair et en pierre : un galet moussu sur pattes (assets/galetou.glb, fait avec
 * Meshy). Le fichier a un squelette mais aucune animation : ses mouvements sont faits ici, os par
 * os, et choisis selon l'état que le serveur lui donne :
 *
 * - il flâne : il regarde autour de lui, respire, balance les bras ; il trottine quand il avance ;
 * - on l'approche (il « fuit ») : un petit sursaut, il rentre bras et jambes et cache sa figure
 *   contre le sol. Un caillou, rien de plus… qui tremble, et jette un œil de temps en temps ;
 * - il se déroule (essoufflé) : debout, aux aguets, les bras levés, il souffle. C'est le moment ;
 * - il dort : assis, les jambes tendues devant lui, la tête qui penche ;
 * - dans la bulle : roulé en boule.
 *
 * Les angles (radians) tournent autour des axes du modèle au repos (y en haut, il regarde vers +z,
 * sa gauche est vers +x), quel que soit l'axe propre de l'os :
 * - x > 0 penche vers l'avant (le corps), recule une jambe ;
 * - y > 0 tourne vers sa gauche (le corps), recule le bras gauche et avance le droit ;
 * - z > 0 incline vers sa gauche, lève le bras gauche et baisse le droit.
 * Un os hérite des angles de ses parents : le tibia suit la cuisse, puis ajoute les siens.
 */
import { Quaternion, type TransformNode } from "@babylonjs/core";

/** Les os utiles du rig automatique de Meshy. Tout le galet (corps et caillou sur la tête) suit le torse. */
export const OS = {
  bassin: "Bone_000",
  torse: "Bone_014",
  brasG: "Bone_002",
  avantBrasG: "Bone_001",
  brasD: "Bone_004",
  avantBrasD: "Bone_003",
  cuisseD: "Bone_008",
  tibiaD: "Bone_007",
  piedD: "Bone_006",
  cuisseG: "Bone_012",
  tibiaG: "Bone_011",
  piedG: "Bone_010",
} as const;
export type Os = keyof typeof OS;
const NOMS = Object.keys(OS) as Os[];
/** Les membres qu'il rentre dans sa carapace. */
const MEMBRES: readonly Os[] = ["brasG", "brasD", "cuisseD", "cuisseG"];

/** Hauteur du modèle tel qu'il sort du fichier (m), et celle qu'on lui donne en jeu, à taille 1. */
export const HAUTEUR_MODELE = 1.9;
export const HAUTEUR = 0.8;
/** Une foulée complète (deux pas), en m du modèle : les pieds ne glissent pas. */
export const FOULEE = 1.0;

/** Ce qu'il fait ; chaque poids va de 0 à 1 (le client fait les fondus). */
export interface Etat {
  /** Le temps (s), pour respirer, regarder, trembler. */
  t: number;
  /** Il marche (0 à 1) ; `pas` : où il en est de sa foulée (radians). */
  marche: number;
  pas: number;
  /** Roulé en boule. */
  boule: number;
  /** Endormi, assis. */
  dort: number;
  /** Déroulé, aux aguets, il reprend son souffle. */
  aguets: number;
  /** Dans une bulle : roulé, sans trembler ni regarder dehors. */
  bulle: number;
}

export const REPOS: Etat = { t: 0, marche: 0, pas: 0, boule: 0, dort: 0, aguets: 0, bulle: 0 };

/** Une pose : des angles [x, y, z] par os, le bassin qui monte ou descend (m du modèle), et la taille des membres (1 = sortis). */
export interface Pose {
  os: Partial<Record<Os, [number, number, number]>>;
  bassin: number;
  membres: number;
}

const cloche = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u));
const sat = (u: number) => Math.max(0, Math.min(1, u));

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
  const t = e.t;
  // Roulé (dehors ou dans une bulle) : prend le pas sur tout le reste.
  const roule = sat(Math.max(e.boule, e.bulle));
  const debout = 1 - roule;
  const dort = e.dort * debout;
  const aguets = e.aguets * debout * (1 - dort);
  const marche = e.marche * debout * (1 - dort);
  const flane = debout * (1 - dort) * (1 - aguets);

  // Flâner : il respire, regarde autour de lui (tout le galet pivote sur ses hanches), les bras ballants.
  const souffle = Math.sin(t * 2.2);
  const regard = 0.32 * Math.sin(t * 0.47) + 0.12 * Math.sin(t * 1.31 + 1);
  bassin += 0.012 * souffle * flane;
  ajoute("torse", 0.04 * souffle, regard * (1 - marche * 0.7), 0.03 * Math.sin(t * 0.8), flane);
  ajoute("brasG", 0, 0, 0.06 * souffle, flane);
  ajoute("brasD", 0, 0, -0.06 * souffle, flane);
  ajoute("avantBrasG", 0, 0, 0.1 + 0.05 * souffle, flane);
  ajoute("avantBrasD", 0, 0, -0.1 - 0.05 * souffle, flane);

  // Marcher : de petits pas pressés, le galet se dandine d'un pied sur l'autre, les bras balancent.
  if (marche > 0) {
    const s = Math.sin(e.pas);
    const genou = (p: number) => Math.max(0, Math.sin(p + 1.2)) * 0.9;
    ajoute("cuisseD", -0.6 * s, 0, 0, marche);
    ajoute("cuisseG", 0.6 * s, 0, 0, marche);
    ajoute("tibiaD", genou(e.pas), 0, 0, marche);
    ajoute("tibiaG", genou(e.pas + Math.PI), 0, 0, marche);
    ajoute("piedD", -0.35 * Math.max(0, -s), 0, 0, marche);
    ajoute("piedG", -0.35 * Math.max(0, s), 0, 0, marche);
    ajoute("torse", 0.1, -0.1 * s, 0.13 * s, marche);
    ajoute("brasG", 0, -0.45 * s, 0.1 * Math.abs(s), marche);
    ajoute("brasD", 0, -0.45 * s, -0.1 * Math.abs(s), marche);
    bassin += (0.04 * Math.abs(Math.cos(e.pas)) - 0.02) * marche;
  }

  // Aux aguets : un peu tassé, les bras levés devant lui, la tête qui va de droite à gauche par
  // saccades ; il halète.
  if (aguets > 0) {
    const saccade = Math.sin(t * 2.6);
    const vif = Math.sign(saccade) * Math.pow(Math.abs(saccade), 0.35);
    ajoute("torse", -0.08 + 0.03 * Math.sin(t * 15), 0.45 * vif, 0, aguets);
    ajoute("brasG", -0.4, -0.35, 0.55, aguets);
    ajoute("brasD", -0.4, 0.35, -0.55, aguets);
    ajoute("avantBrasG", -0.6, 0, 0.3, aguets);
    ajoute("avantBrasD", -0.6, 0, -0.3, aguets);
    ajoute("cuisseD", -0.35, 0, -0.12, aguets);
    ajoute("cuisseG", -0.35, 0, 0.12, aguets);
    ajoute("tibiaD", 0.6, 0, 0, aguets);
    ajoute("tibiaG", 0.6, 0, 0, aguets);
    ajoute("piedD", -0.25, 0, 0, aguets);
    ajoute("piedG", -0.25, 0, 0, aguets);
    bassin += (-0.06 + 0.015 * Math.abs(Math.sin(t * 15))) * aguets;
  }

  // Endormi : assis par terre, les jambes devant, le galet penché en arrière et sur le côté ;
  // il respire lentement.
  if (dort > 0) {
    const lent = Math.sin(t * 1.3);
    ajoute("cuisseD", -1.45, 0, -0.18, dort);
    ajoute("cuisseG", -1.45, 0, 0.18, dort);
    ajoute("piedD", 0.5, 0.25, 0, dort);
    ajoute("piedG", 0.5, -0.25, 0, dort);
    ajoute("torse", -0.22 + 0.035 * lent, 0, 0.16, dort);
    ajoute("brasG", 0.1, 0, -0.3, dort);
    ajoute("brasD", 0.1, 0, 0.3, dort);
    ajoute("avantBrasG", 0, 0, -0.25, dort);
    ajoute("avantBrasD", 0, 0, 0.25, dort);
    bassin += (-0.36 + 0.01 * lent) * dort;
  }

  // Roulé en boule : bras et jambes rentrés, la figure contre le sol. Dehors, il tremble et
  // jette un œil de temps en temps ; il fait un petit bond en se roulant (et en se déroulant).
  if (roule > 0) {
    const dehors = sat(e.boule - e.bulle);
    const coup = cloche(((t / 2.6) % 1) * 4.5) * dehors;
    ajoute("torse", 1.45 - 0.45 * coup, 0.05 * Math.sin(t * 29) * dehors, 0.04 * Math.sin(t * 23) * dehors, roule);
    bassin += -0.2 * roule;
  }
  bassin += 0.3 * 4 * roule * (1 - roule) * (1 - e.bulle);

  return { os, bassin, membres: 1 - 0.98 * roule };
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

/** Pose le squelette : rotation locale = repos × monde⁻¹ × delta × monde (autour des axes du modèle). */
export function appliquer(s: Squelette, pose: Pose) {
  for (const [nom, o] of s.os) {
    const a = pose.os[nom];
    if (!a) o.noeud.rotationQuaternion!.copyFrom(o.repos);
    else {
      Quaternion.RotationYawPitchRollToRef(a[1], a[0], a[2], delta);
      o.repos.multiplyToRef(o.mondeInv, tmp);
      tmp.multiplyInPlace(delta);
      tmp.multiplyToRef(o.monde, o.noeud.rotationQuaternion!);
    }
  }
  for (const nom of MEMBRES) s.os.get(nom)!.noeud.scaling.setAll(pose.membres);
  s.bassin.noeud.position.y = s.bassin.y + pose.bassin;
}
