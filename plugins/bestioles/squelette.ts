/**
 * Ce qui est commun aux bestioles en vrai modèle 3D (Galetou, Clignotte…) : un squelette sorti du
 * rig automatique de Meshy, sans animation, que l'on pose à la main. Chaque espèce compose sa pose
 * (galetou.ts, renard.ts) ; ici on retrouve les os et on applique les angles.
 *
 * Les angles (radians) tournent autour des axes du modèle au repos, quel que soit l'axe propre de
 * l'os (le rig automatique les met n'importe comment). Un os hérite des angles de ses parents.
 */
import { Quaternion, type TransformNode } from "@babylonjs/core";

/** Ce que fait la bestiole ; chaque poids va de 0 à 1 (modeles.ts fait les fondus). */
export interface Etat {
  /** Le temps (s), pour respirer, regarder, trembler. */
  t: number;
  /** Elle marche (0 à 1) ; `pas` : où elle en est de sa foulée (radians). */
  marche: number;
  pas: number;
  /** Elle fuit (le Galetou : roulé en boule ; la Clignotte : au galop). */
  fuite: number;
  /** Endormie. */
  dort: number;
  /** Essoufflée (le Galetou : déroulé, aux aguets). */
  aguets: number;
  /** Dans une bulle. */
  bulle: number;
  /** Les chiens (chien.ts) : en garde (il gronde, campé, la tête basse vers sa cible), sonné. */
  garde: number;
  sonne: number;
  /** Le recul du dernier coup de feu (1 au coup, retombe vite). */
  recul: number;
  /** Vers où il vise, par rapport à son corps (rad) : lacet (> 0 vers sa gauche), tangage (> 0 vers le bas). */
  lacet: number;
  tangage: number;
  /** L'angle des canons du minigun (rad), qui tournent pendant le tir. */
  canons: number;
}

export const REPOS: Etat = { t: 0, marche: 0, pas: 0, fuite: 0, dort: 0, aguets: 0, bulle: 0, garde: 0, sonne: 0, recul: 0, lacet: 0, tangage: 0, canons: 0 };

/** Une pose : des angles [x, y, z] par os, le bassin qui monte ou descend (m du modèle), et l'échelle de certains os (1 = normale). */
export interface Pose<O extends string = string> {
  os: Partial<Record<O, [number, number, number]>>;
  bassin: number;
  echelles?: Partial<Record<O, number>>;
}

/** Un ajout d'angles pondéré, pour composer une pose geste par geste. */
export function compositeur<O extends string>() {
  const os: Partial<Record<O, [number, number, number]>> = {};
  const ajoute = (o: O, x: number, y: number, z: number, w = 1) => {
    if (w === 0) return;
    const a = (os[o] ??= [0, 0, 0]);
    a[0] += x * w;
    a[1] += y * w;
    a[2] += z * w;
  };
  return { os, ajoute };
}

export const cloche = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u));
export const sat = (u: number) => Math.max(0, Math.min(1, u));

interface OsAnime {
  noeud: TransformNode;
  repos: Quaternion;
  /** L'orientation de l'os au repos dans le repère du modèle, et son inverse. */
  monde: Quaternion;
  mondeInv: Quaternion;
}

/** Les os d'une copie du modèle, prêts à être posés. */
export interface Squelette<O extends string = string> {
  os: Map<O, OsAnime>;
  bassin: { noeud: TransformNode; y: number };
}

/** Retrouve les os (par la fin de leur nom : les copies sont préfixées) et note leur repos. */
export function squelette<O extends string>(noeuds: TransformNode[], noms: Partial<Record<O, string>>, bassin: O): Squelette<O> | undefined {
  const parNom = new Map<string, TransformNode>();
  for (const n of noeuds) {
    const m = /Bone_\d+$/.exec(n.name);
    if (m) parNom.set(m[0], n);
  }
  const os = new Map<O, OsAnime>();
  const repos = (n: TransformNode) => n.rotationQuaternion?.clone() ?? Quaternion.FromEulerVector(n.rotation);
  const monde = (n: TransformNode): Quaternion => {
    const q = repos(n);
    const p = n.parent as TransformNode | null;
    return p && /Bone_\d+$/.test(p.name) ? monde(p).multiply(q) : q;
  };
  for (const nom of Object.keys(noms) as O[]) {
    const n = parNom.get(noms[nom]!);
    if (!n) return undefined;
    n.rotationQuaternion ??= Quaternion.FromEulerVector(n.rotation);
    const m = monde(n);
    os.set(nom, { noeud: n, repos: repos(n), monde: m, mondeInv: Quaternion.Inverse(m) });
  }
  const b = os.get(bassin)!.noeud;
  return { os, bassin: { noeud: b, y: b.position.y } };
}

const tmp = new Quaternion();
const delta = new Quaternion();

/** Pose le squelette : rotation locale = repos × monde⁻¹ × delta × monde (autour des axes du modèle). */
export function appliquer<O extends string>(s: Squelette<O>, pose: Pose<O>) {
  for (const [nom, o] of s.os) {
    const a = pose.os[nom];
    if (!a) o.noeud.rotationQuaternion!.copyFrom(o.repos);
    else {
      Quaternion.RotationYawPitchRollToRef(a[1], a[0], a[2], delta);
      o.repos.multiplyToRef(o.mondeInv, tmp);
      tmp.multiplyInPlace(delta);
      tmp.multiplyToRef(o.monde, o.noeud.rotationQuaternion!);
    }
    o.noeud.scaling.setAll(pose.echelles?.[nom] ?? 1);
  }
  s.bassin.noeud.position.y = s.bassin.y + pose.bassin;
}
