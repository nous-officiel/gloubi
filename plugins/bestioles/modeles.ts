/**
 * L'allure des bestioles (client) : chacune est un petit assemblage de formes simples, qui
 * regarde vers +z, les pieds en y = 0 (les volantes : le corps en y = 0). Chaque pièce est une
 * instance d'un maillage partagé : quarante bestioles ne coûtent qu'une poignée d'appels de dessin.
 *
 * `anime` les fait vivre selon leur état : la Bondouille rebondit, le Pelotin se dandine, la
 * Lucioline bat des ailes, le Ronflaon respire…
 *
 * Le Galetou, la Clignotte, le Canigun, le Caminigun, le Limaçon et le Colimaçon, eux, sont de
 * vrais modèles 3D (assets/*.glb), animés os par os dans galetou.ts, renard.ts, chien.ts et limacon.ts ; leurs formes simples
 * ci-dessous ne servent que le temps que le fichier charge (ou s'il est illisible).
 */
import {
  type AbstractMesh,
  type AssetContainer,
  Color3,
  type InstancedMesh,
  type InstantiatedEntries,
  LoadAssetContainerAsync,
  type Mesh,
  MeshBuilder,
  Quaternion,
  type Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import urlCaminigun from "./assets/caminigun.glb?url";
import urlCanigun from "./assets/canigun.glb?url";
import urlClignotte from "./assets/clignotte.glb?url";
import urlColimacon from "./assets/colimacon.glb?url";
import urlGaletou from "./assets/galetou.glb?url";
import urlLimacon from "./assets/limacon.glb?url";
import * as C from "./chien.js";
import { DORT, ENBULLE, ESSOUFFLEE, FUIT, GRONDE, MACONNE, SONNEE, TIRE } from "./especes.js";
import * as G from "./galetou.js";
import * as L from "./limacon.js";
import * as R from "./renard.js";
import { appliquer, type Etat, type Pose, REPOS, type Squelette, squelette } from "./squelette.js";

/** Les bestioles en vrai modèle 3D : leur fichier, leurs os, leur taille et leurs gestes. */
interface Allure {
  url: string;
  nom: string;
  OS: Partial<Record<string, string>>;
  /** Hauteur dans le fichier, et en jeu à taille 1 (m). */
  HAUTEUR_MODELE: number;
  HAUTEUR: number;
  /** Foulée (m du modèle) au pas, et en fuite si elle diffère. */
  FOULEE: number;
  FOULEE_FUITE?: number;
  /** Vitesse (m/s) à laquelle elle marche franchement. */
  MARCHE?: number;
  /** Rotation du modèle autour de la verticale pour qu'il regarde vers +z. */
  LACET?: number;
  /** Le bout du canon, dans le repère du fichier : d'où partent les balles (les chiens). */
  BOUT?: [number, number, number];
  composer(e: Etat): Pose;
}
const ALLURES: Record<string, Allure> = {
  galetou: { url: urlGaletou, nom: "du Galetou", ...G },
  clignotte: { url: urlClignotte, nom: "de la Clignotte", MARCHE: 0.7, ...R },
  canigun: { url: urlCanigun, nom: "du Canigun", OS: C.OS_CANIGUN, HAUTEUR_MODELE: C.HAUTEUR_MODELE, HAUTEUR: 1.0, FOULEE: C.FOULEE, MARCHE: 0.8, BOUT: [0, 1.7, 1.33], composer: C.composerCanigun },
  limacon: { url: urlLimacon, nom: "du Limaçon", OS: L.OS_LIMACON, HAUTEUR_MODELE: L.HAUTEUR_MODELE, HAUTEUR: 0.75, FOULEE: L.FOULEE, MARCHE: 0.25, composer: L.composerLimacon },
  colimacon: { url: urlColimacon, nom: "du Colimaçon", OS: L.OS_COLIMACON, HAUTEUR_MODELE: L.HAUTEUR_MODELE, HAUTEUR: 1.15, FOULEE: L.FOULEE, MARCHE: 0.25, composer: L.composerColimacon },
  caminigun: { url: urlCaminigun, nom: "du Caminigun", OS: C.OS_CAMINIGUN, HAUTEUR_MODELE: C.HAUTEUR_MODELE, HAUTEUR: 1.25, FOULEE: C.FOULEE * 0.9, MARCHE: 0.8, BOUT: [0, 1.555, 1.16], composer: C.composerCaminigun },
};

type Kind = "sphere" | "cylinder" | "cone" | "torus" | "box";
interface Piece {
  kind: Kind;
  /** Tailles : sphère (sx, sy, sz = diamètres), cylindre/cône (sx = diamètre, sy = hauteur), tore (sx = diamètre, sy = épaisseur). */
  s: [number, number, number];
  p: [number, number, number];
  r?: [number, number, number];
  c: string;
  /** Lueur (0 à 1) : brille même la nuit. */
  g?: number;
  /** Transparence (1 = opaque). */
  a?: number;
  /** Pour l'animation : "aile-g", "aile-d", "queue", "anneau", "tete", "patte". */
  role?: string;
}

const P = (kind: Kind, s: [number, number, number], p: [number, number, number], c: string, extra: Partial<Piece> = {}): Piece => ({ kind, s, p, c, ...extra });
const NOIR = "#1b1420";
const BLANC = "#ffffff";
const yeux = (x: number, y: number, z: number, d = 0.2, pupille = 0.5): Piece[] => [
  P("sphere", [d, d, d * 0.7], [-x, y, z], BLANC),
  P("sphere", [d, d, d * 0.7], [x, y, z], BLANC),
  P("sphere", [d * pupille, d * pupille, d * 0.3], [-x, y + d * 0.05, z + d * 0.33], NOIR),
  P("sphere", [d * pupille, d * pupille, d * 0.3], [x, y + d * 0.05, z + d * 0.33], NOIR),
];

export const PIECES: Record<string, Piece[]> = {
  bondouille: [
    P("sphere", [0.62, 0.5, 0.6], [0, 0.36, 0], "#6cc84a"),
    P("sphere", [0.44, 0.34, 0.2], [0, 0.31, 0.21], "#c8f08a"),
    ...yeux(0.14, 0.62, 0.1, 0.2),
    P("box", [0.3, 0.025, 0.05], [0, 0.42, 0.29], "#2d5a1e"),
    P("sphere", [0.26, 0.1, 0.44], [-0.2, 0.05, 0.08], "#4e9a33", { role: "patte" }),
    P("sphere", [0.26, 0.1, 0.44], [0.2, 0.05, 0.08], "#4e9a33", { role: "patte" }),
  ],
  pelotin: [
    P("sphere", [0.62, 0.58, 0.62], [0, 0.32, 0], "#ff9ccf"),
    P("sphere", [0.26, 0.26, 0.26], [0.24, 0.48, -0.05], "#ffb3db"),
    P("sphere", [0.26, 0.26, 0.26], [-0.24, 0.48, -0.05], "#ffb3db"),
    P("sphere", [0.28, 0.28, 0.28], [0, 0.6, -0.1], "#ffb3db"),
    P("sphere", [0.24, 0.24, 0.24], [0.26, 0.22, 0.1], "#ff8cc6"),
    P("sphere", [0.24, 0.24, 0.24], [-0.26, 0.22, 0.1], "#ff8cc6"),
    P("sphere", [0.26, 0.26, 0.26], [0, 0.3, -0.27], "#ffb3db"),
    P("sphere", [0.07, 0.1, 0.05], [-0.1, 0.4, 0.29], NOIR),
    P("sphere", [0.07, 0.1, 0.05], [0.1, 0.4, 0.29], NOIR),
    P("sphere", [0.1, 0.06, 0.03], [-0.17, 0.33, 0.27], "#ff5fa8"),
    P("sphere", [0.1, 0.06, 0.03], [0.17, 0.33, 0.27], "#ff5fa8"),
  ],
  flaquette: [
    P("sphere", [0.56, 0.44, 0.56], [0, 0.22, 0], "#4fb6ff", { a: 0.78, g: 0.15 }),
    P("cone", [0.42, 0.36, 0], [0, 0.55, -0.02], "#4fb6ff", { a: 0.78, g: 0.15 }),
    P("sphere", [0.18, 0.12, 0.1], [0.1, 0.36, 0.16], "#d9f2ff", { a: 0.6 }),
    ...yeux(0.1, 0.3, 0.2, 0.14, 0.55),
  ],
  galetou: [
    P("sphere", [0.76, 0.58, 0.86], [0, 0.32, 0], "#9a9488"),
    P("torus", [0.7, 0.05, 0], [0, 0.32, 0.18], "#6f6a60", { r: [Math.PI / 2, 0, 0] }),
    P("torus", [0.76, 0.05, 0], [0, 0.32, 0], "#6f6a60", { r: [Math.PI / 2, 0, 0] }),
    P("torus", [0.7, 0.05, 0], [0, 0.32, -0.18], "#6f6a60", { r: [Math.PI / 2, 0, 0] }),
    P("sphere", [0.3, 0.24, 0.3], [0, 0.22, 0.46], "#d8c8a6", { role: "tete" }),
    P("sphere", [0.06, 0.06, 0.04], [-0.07, 0.28, 0.6], NOIR, { role: "tete" }),
    P("sphere", [0.06, 0.06, 0.04], [0.07, 0.28, 0.6], NOIR, { role: "tete" }),
    P("sphere", [0.07, 0.05, 0.05], [0, 0.21, 0.62], "#7b4a3a", { role: "tete" }),
    P("cylinder", [0.1, 0.16, 0], [-0.24, 0.08, 0.22], "#d8c8a6", { role: "patte" }),
    P("cylinder", [0.1, 0.16, 0], [0.24, 0.08, 0.22], "#d8c8a6", { role: "patte" }),
    P("cylinder", [0.1, 0.16, 0], [-0.24, 0.08, -0.22], "#d8c8a6", { role: "patte" }),
    P("cylinder", [0.1, 0.16, 0], [0.24, 0.08, -0.22], "#d8c8a6", { role: "patte" }),
  ],
  clignotte: [
    P("sphere", [0.34, 0.3, 0.56], [0, 0.36, 0], "#ff8a3d"),
    P("sphere", [0.36, 0.34, 0.34], [0, 0.6, 0.3], "#ff8a3d"),
    P("sphere", [0.18, 0.13, 0.18], [0, 0.55, 0.46], "#fff3e6"),
    P("sphere", [0.06, 0.05, 0.05], [0, 0.58, 0.55], NOIR),
    P("sphere", [0.07, 0.09, 0.04], [-0.09, 0.66, 0.46], NOIR),
    P("sphere", [0.07, 0.09, 0.04], [0.09, 0.66, 0.46], NOIR),
    P("cone", [0.24, 0.5, 0], [-0.14, 0.95, 0.27], "#ff8a3d", { r: [0, 0, 0.35] }),
    P("cone", [0.24, 0.5, 0], [0.14, 0.95, 0.27], "#ff8a3d", { r: [0, 0, -0.35] }),
    P("cone", [0.13, 0.3, 0], [-0.13, 0.92, 0.3], "#ffe0c4", { r: [0, 0, 0.35] }),
    P("cone", [0.13, 0.3, 0], [0.13, 0.92, 0.3], "#ffe0c4", { r: [0, 0, -0.35] }),
    P("sphere", [0.24, 0.24, 0.54], [0, 0.52, -0.42], "#ff8a3d", { r: [-0.7, 0, 0], role: "queue" }),
    P("sphere", [0.18, 0.18, 0.2], [0, 0.7, -0.6], "#fff3e6", { role: "queue" }),
    P("cylinder", [0.08, 0.22, 0], [-0.1, 0.11, 0.16], "#5a2f1a", { role: "patte" }),
    P("cylinder", [0.08, 0.22, 0], [0.1, 0.11, 0.16], "#5a2f1a", { role: "patte" }),
    P("cylinder", [0.08, 0.22, 0], [-0.1, 0.11, -0.16], "#5a2f1a", { role: "patte" }),
    P("cylinder", [0.08, 0.22, 0], [0.1, 0.11, -0.16], "#5a2f1a", { role: "patte" }),
  ],
  lucioline: [
    P("sphere", [0.18, 0.18, 0.32], [0, 0, 0.02], "#4a2f6b"),
    P("sphere", [0.24, 0.22, 0.32], [0, -0.02, -0.22], "#ffe36b", { g: 1 }),
    P("sphere", [0.17, 0.17, 0.17], [0, 0.03, 0.22], "#5c3c84"),
    P("sphere", [0.06, 0.06, 0.05], [-0.05, 0.06, 0.29], BLANC, { g: 0.6 }),
    P("sphere", [0.06, 0.06, 0.05], [0.05, 0.06, 0.29], BLANC, { g: 0.6 }),
    P("cylinder", [0.015, 0.2, 0], [-0.05, 0.18, 0.28], "#4a2f6b", { r: [0.5, 0, 0.3] }),
    P("cylinder", [0.015, 0.2, 0], [0.05, 0.18, 0.28], "#4a2f6b", { r: [0.5, 0, -0.3] }),
    P("sphere", [0.46, 0.02, 0.3], [-0.24, 0.06, 0.06], "#d9c6ff", { a: 0.65, g: 0.3, role: "aile-g" }),
    P("sphere", [0.46, 0.02, 0.3], [0.24, 0.06, 0.06], "#d9c6ff", { a: 0.65, g: 0.3, role: "aile-d" }),
    P("sphere", [0.34, 0.02, 0.22], [-0.18, 0.04, -0.14], "#c3a8ff", { a: 0.65, g: 0.3, role: "aile-g" }),
    P("sphere", [0.34, 0.02, 0.22], [0.18, 0.04, -0.14], "#c3a8ff", { a: 0.65, g: 0.3, role: "aile-d" }),
  ],
  zephyrin: [
    P("sphere", [0.52, 0.46, 0.5], [0, 0, 0], "#f4fbff", { g: 0.15 }),
    P("sphere", [0.36, 0.32, 0.36], [-0.28, -0.06, -0.02], "#eaf5ff", { g: 0.15 }),
    P("sphere", [0.36, 0.32, 0.36], [0.28, -0.06, -0.02], "#eaf5ff", { g: 0.15 }),
    P("sphere", [0.32, 0.3, 0.32], [0.08, 0.2, -0.1], "#ffffff", { g: 0.15 }),
    P("sphere", [0.07, 0.09, 0.05], [-0.09, 0.04, 0.24], NOIR),
    P("sphere", [0.07, 0.09, 0.05], [0.09, 0.04, 0.24], NOIR),
    P("torus", [0.95, 0.035, 0], [0, -0.02, 0], "#9fd4ff", { a: 0.6, g: 0.4, r: [0.25, 0, 0], role: "anneau" }),
    P("torus", [0.7, 0.03, 0], [0, 0.05, 0], "#c7e7ff", { a: 0.5, g: 0.4, r: [-0.3, 0, 0.2], role: "anneau" }),
  ],
  canigun: [
    P("sphere", [0.36, 0.36, 0.8], [0, 0.55, 0], "#3a2620"),
    P("sphere", [0.26, 0.26, 0.34], [0, 0.78, 0.42], "#3a2620", { role: "tete" }),
    P("box", [0.08, 0.1, 0.5], [0, 0.95, 0.5], "#40464d", { role: "tete" }),
    P("cylinder", [0.08, 0.42, 0], [-0.12, 0.21, 0.28], "#c8743c", { role: "patte" }),
    P("cylinder", [0.08, 0.42, 0], [0.12, 0.21, 0.28], "#c8743c", { role: "patte" }),
    P("cylinder", [0.08, 0.42, 0], [-0.12, 0.21, -0.28], "#c8743c", { role: "patte" }),
    P("cylinder", [0.08, 0.42, 0], [0.12, 0.21, -0.28], "#c8743c", { role: "patte" }),
  ],
  caminigun: [
    P("sphere", [0.44, 0.44, 0.9], [0, 0.68, 0], "#3a2620"),
    P("sphere", [0.3, 0.3, 0.38], [0, 0.95, 0.46], "#3a2620", { role: "tete" }),
    P("cylinder", [0.22, 0.6, 0], [0, 1.0, 0.6], "#5b636c", { r: [Math.PI / 2, 0, 0], role: "tete" }),
    P("cylinder", [0.1, 0.52, 0], [-0.15, 0.26, 0.3], "#c8743c", { role: "patte" }),
    P("cylinder", [0.1, 0.52, 0], [0.15, 0.26, 0.3], "#c8743c", { role: "patte" }),
    P("cylinder", [0.1, 0.52, 0], [-0.15, 0.26, -0.3], "#c8743c", { role: "patte" }),
    P("cylinder", [0.1, 0.52, 0], [0.15, 0.26, -0.3], "#c8743c", { role: "patte" }),
  ],
  limacon: [
    P("sphere", [0.3, 0.2, 0.9], [0, 0.1, -0.05], "#8a7434"),
    P("sphere", [0.26, 0.4, 0.26], [0, 0.32, 0.3], "#8a7434"),
    P("cylinder", [0.3, 0.16, 0], [0, 0.3, 0.26], "#ff7a1c"),
    P("sphere", [0.3, 0.2, 0.32], [0, 0.56, 0.3], "#f2c21c", { role: "tete" }),
    P("sphere", [0.07, 0.07, 0.07], [-0.1, 0.62, 0.46], NOIR, { role: "tete" }),
    P("sphere", [0.07, 0.07, 0.07], [0.1, 0.62, 0.46], NOIR, { role: "tete" }),
  ],
  colimacon: [
    P("sphere", [0.44, 0.26, 1.5], [0, 0.13, -0.05], "#8a7434"),
    P("sphere", [0.6, 0.8, 0.9], [0, 0.55, -0.15], "#f2c21c"),
    P("sphere", [0.34, 0.5, 0.34], [0, 0.55, 0.55], "#8a7434"),
    P("cylinder", [0.42, 0.24, 0], [0, 0.45, 0.5], "#ff7a1c"),
    P("sphere", [0.36, 0.24, 0.38], [0, 0.9, 0.56], "#f2c21c", { role: "tete" }),
    P("sphere", [0.08, 0.08, 0.08], [-0.12, 0.96, 0.74], NOIR, { role: "tete" }),
    P("sphere", [0.08, 0.08, 0.08], [0.12, 0.96, 0.74], NOIR, { role: "tete" }),
  ],
  ronflaon: [
    P("sphere", [2.2, 1.7, 2.0], [0, 0.86, 0], "#9b7fd9"),
    P("sphere", [1.5, 1.2, 0.6], [0, 0.74, 0.74], "#e5dbff"),
    P("box", [0.34, 0.05, 0.05], [-0.38, 1.28, 0.9], "#3a2660", { r: [0, 0, 0.15] }),
    P("box", [0.34, 0.05, 0.05], [0.38, 1.28, 0.9], "#3a2660", { r: [0, 0, -0.15] }),
    P("sphere", [0.22, 0.14, 0.1], [0, 1.02, 0.98], "#5a3a8c"),
    P("cone", [0.4, 0.4, 0.12], [-0.6, 1.68, 0.1], "#8b6fc9", { r: [0, 0, 0.35] }),
    P("cone", [0.4, 0.4, 0.12], [0.6, 1.68, 0.1], "#8b6fc9", { r: [0, 0, -0.35] }),
    P("sphere", [0.6, 0.3, 0.8], [-0.62, 0.12, 0.5], "#8b6fc9"),
    P("sphere", [0.6, 0.3, 0.8], [0.62, 0.12, 0.5], "#8b6fc9"),
  ],
};

function maillage(scene: Scene, nom: string, p: Piece): Mesh {
  switch (p.kind) {
    case "sphere":
      return MeshBuilder.CreateSphere(nom, { diameterX: p.s[0], diameterY: p.s[1], diameterZ: p.s[2], segments: 12 }, scene);
    case "cylinder":
      return MeshBuilder.CreateCylinder(nom, { diameter: p.s[0], height: p.s[1], tessellation: 14 }, scene);
    case "cone":
      return MeshBuilder.CreateCylinder(nom, { diameterBottom: p.s[0], diameterTop: p.s[2], height: p.s[1], tessellation: 14 }, scene);
    case "torus":
      return MeshBuilder.CreateTorus(nom, { diameter: p.s[0], thickness: p.s[1], tessellation: 28 }, scene);
    default:
      return MeshBuilder.CreateBox(nom, { width: p.s[0], height: p.s[1], depth: p.s[2] }, scene);
  }
}

export interface Modele {
  /** Posé à la position de la bestiole. */
  racine: TransformNode;
  /** Le corps, qu'on fait sauter, pencher et respirer. */
  corps: TransformNode;
  pieces: Array<{ m: InstancedMesh; role: string; base: Vector3; rot: Vector3; echelle: Vector3 }>;
  cle: string;
  /** Pour désynchroniser les bestioles entre elles. */
  phase: number;
  /** Quand l'espèce a un vrai modèle 3D (le Galetou) : sa copie, son squelette, ses fondus. */
  glb?: {
    entries: InstantiatedEntries;
    sq: Squelette;
    etat: Etat;
    t: number;
    allure: Allure;
    /** Le bout du canon (les chiens), accroché à l'os de la tête. */
    bout?: TransformNode;
    /** Vers où il vise (rad, par rapport à son corps), et la vitesse voulue des canons (rad/s). */
    lacet: number;
    tangage: number;
    canons: number;
    vitesseCanons: number;
    maillages: AbstractMesh[];
  };
}

/** Le recul d'un coup de feu (les chiens). */
export function recul(m: Modele) {
  if (m.glb) m.glb.etat.recul = 1;
}
/** Le chien vise : lacet (> 0 vers sa gauche), tangage (> 0 vers le bas), en rad. */
export function viser(m: Modele, lacet: number, tangage: number) {
  if (!m.glb) return;
  m.glb.lacet = lacet;
  m.glb.tangage = tangage;
}
/** Les canons du minigun tournent (rad/s) ; 0 : ils ralentissent jusqu'à l'arrêt. */
export function canons(m: Modele, vitesse: number) {
  if (m.glb) m.glb.vitesseCanons = vitesse;
}
/** Le bout du canon dans le monde (les chiens), ou undefined. */
export function bout(m: Modele): Vector3 | undefined {
  const b = m.glb?.bout;
  return b ? b.getAbsolutePosition() : undefined;
}
/** Une silhouette de lumière (l'évolution) : 0 = normale, 1 = toute blanche. */
export function luire(m: Modele, k: number, couleur = Color3.White()) {
  // (Les formes simples sont des instances partagées : on ne les blanchit pas toutes.)
  for (const x of m.glb?.maillages ?? []) {
    x.renderOverlay = k > 0.01;
    x.overlayColor = couleur;
    x.overlayAlpha = k;
  }
}

/** Un atelier : les maillages sources de chaque espèce (une fois), puis autant d'instances qu'il en faut. */
export function atelier(scene: Scene) {
  const materiaux = new Map<string, StandardMaterial>();
  const materiau = (p: Piece) => {
    const k = `${p.c}|${p.g ?? 0}|${p.a ?? 1}`;
    let m = materiaux.get(k);
    if (!m) {
      m = new StandardMaterial(`bestiole-${k}`, scene);
      m.diffuseColor = Color3.FromHexString(p.c);
      m.specularColor.set(0.12, 0.12, 0.12);
      if (p.g) m.emissiveColor = m.diffuseColor.scale(p.g);
      if ((p.a ?? 1) < 1) {
        m.alpha = p.a!;
        m.backFaceCulling = true;
      }
      materiaux.set(k, m);
    }
    return m;
  };
  const sources = new Map<string, Mesh[]>();
  const sourcesDe = (cle: string) => {
    let s = sources.get(cle);
    if (!s) {
      s = (PIECES[cle] ?? []).map((p, i) => {
        const m = maillage(scene, `bestiole-${cle}-${i}`, p);
        m.material = materiau(p);
        // Les sources restent loin sous la planète : seules leurs instances se voient.
        m.position.set(0, -20000, 0);
        m.isPickable = false;
        return m;
      });
      sources.set(cle, s);
    }
    return s;
  };
  // Les vrais modèles : chargés une fois, copiés (avec leur squelette) pour chaque bestiole.
  const charges = new Map<string, AssetContainer>();
  const enAttente = new Set<Modele>();
  const habiller = (m: Modele) => {
    const allure = ALLURES[m.cle];
    const modele = charges.get(m.cle);
    if (!allure || !modele) return;
    const entries = modele.instantiateModelsToScene((nom) => `${m.racine.name}-${nom}`, false, { doNotInstantiate: true });
    const pied = new TransformNode(`${m.racine.name}-pied`, scene);
    pied.parent = m.corps;
    pied.scaling.setAll(allure.HAUTEUR / allure.HAUTEUR_MODELE);
    pied.rotation.y = allure.LACET ?? 0;
    for (const r of entries.rootNodes) r.parent = pied;
    const noeuds = entries.rootNodes.flatMap((r) => [r, ...r.getDescendants(false)]).filter((x): x is TransformNode => x instanceof TransformNode);
    const sq = squelette<string>(noeuds, allure.OS, "bassin");
    if (!sq) {
      entries.dispose();
      pied.dispose();
      return;
    }
    for (const r of entries.rootNodes) {
      for (const mesh of r.getChildMeshes()) {
        mesh.isPickable = false;
        // Membres rentrés, assise, couchée : elle sort de sa boîte englobante au repos.
        mesh.alwaysSelectAsActiveMesh = true;
      }
    }
    for (const p of m.pieces) p.m.dispose();
    m.pieces = [];
    const maillages = entries.rootNodes.flatMap((r) => r.getChildMeshes());
    // Le bout du canon : calculé au repos (la copie sort du fichier dans sa pose de liaison), puis
    // accroché à l'os de la tête pour suivre ses gestes.
    let b: TransformNode | undefined;
    const os = sq.os.get("tete")?.noeud;
    if (allure.BOUT && os && entries.rootNodes[0]) {
      const racineFichier = entries.rootNodes[0] as TransformNode;
      racineFichier.computeWorldMatrix(true);
      for (const n of noeuds) n.computeWorldMatrix(true);
      const monde = Vector3.TransformCoordinates(new Vector3(...allure.BOUT), racineFichier.getWorldMatrix());
      const local = Vector3.TransformCoordinates(monde, os.getWorldMatrix().clone().invert());
      b = new TransformNode(`${m.racine.name}-bout`, scene);
      b.parent = os;
      b.position.copyFrom(local);
    }
    m.glb = { entries, sq, etat: { ...REPOS }, t: NaN, allure, bout: b, lacet: 0, tangage: 0, canons: 0, vitesseCanons: 0, maillages };
  };
  for (const [cle, allure] of Object.entries(ALLURES)) {
    LoadAssetContainerAsync(allure.url, scene)
      .then((c) => {
        charges.set(cle, c);
        for (const m of enAttente) {
          if (m.cle !== cle) continue;
          habiller(m);
          enAttente.delete(m);
        }
      })
      .catch((err: unknown) => {
        for (const m of enAttente) if (m.cle === cle) enAttente.delete(m);
        console.warn(`[bestioles] modèle ${allure.nom} illisible, ses formes simples restent :`, err);
      });
  }

  let n = 0;
  return {
    creer(cle: string): Modele {
      const racine = new TransformNode(`bestiole-${n}`, scene);
      racine.rotationQuaternion = new Quaternion();
      const corps = new TransformNode(`bestiole-corps-${n}`, scene);
      corps.parent = racine;
      const pieces = sourcesDe(cle).map((src, i) => {
        const p = PIECES[cle]![i]!;
        const m = src.createInstance(`bestiole-${n}-${i}`);
        m.parent = corps;
        m.isPickable = false;
        m.position.set(p.p[0], p.p[1], p.p[2]);
        if (p.r) m.rotation.set(p.r[0], p.r[1], p.r[2]);
        return { m, role: p.role ?? "", base: m.position.clone(), rot: m.rotation.clone(), echelle: new Vector3(1, 1, 1) };
      });
      n++;
      const m: Modele = { racine, corps, pieces, cle, phase: Math.random() * 10 };
      if (ALLURES[cle]) {
        if (charges.has(cle)) habiller(m);
        else enAttente.add(m);
      }
      return m;
    },
    detruire(m: Modele) {
      enAttente.delete(m);
      m.glb?.bout?.dispose();
      m.glb?.entries.dispose();
      for (const p of m.pieces) p.m.dispose();
      m.corps.dispose();
      m.racine.dispose();
    },
  };
}

/**
 * Fait vivre une bestiole : `t` en secondes, `etat` (especes.ts), `vitesse` (m/s, estimée par le
 * client à partir des poses), `taille` : l'échelle de tout le modèle.
 */
export function anime(m: Modele, t: number, etat: number, vitesse: number, taille = 1) {
  if (m.glb) return animeModele(m, m.glb, t, etat, vitesse, taille);
  const k = t + m.phase;
  const bouge = Math.min(1, vitesse / 2);
  const c = m.corps;
  c.position.set(0, 0, 0);
  c.rotation.set(0, 0, 0);
  c.scaling.set(taille, taille, taille);
  // Dans la bulle, les formes simples font comme si elles dormaient ; sonnées, elles titubent.
  const dort = etat === DORT || etat === ENBULLE;
  const essouffle = etat === ESSOUFFLEE || etat === SONNEE;
  if (etat === SONNEE) {
    c.rotation.z = Math.sin(k * 3.2) * 0.18;
    c.rotation.x = Math.cos(k * 3.2) * 0.12;
  }
  for (const p of m.pieces) {
    p.m.position.copyFrom(p.base);
    p.m.rotation.copyFrom(p.rot);
    p.m.scaling.set(1, 1, 1);
  }
  switch (m.cle) {
    case "bondouille": {
      const saut = dort ? 0 : Math.abs(Math.sin(k * (bouge > 0.1 ? 7 : 2.5))) * (bouge > 0.1 ? 0.35 : 0.08);
      c.position.y = saut * taille;
      const ecrase = dort ? 1 : 1 - 0.15 * Math.max(0, 0.06 - saut) * 10;
      c.scaling.set(taille / Math.sqrt(ecrase), taille * ecrase, taille / Math.sqrt(ecrase));
      break;
    }
    case "pelotin": {
      const w = dort ? 0 : Math.sin(k * (bouge > 0.1 ? 9 : 2.5)) * (bouge > 0.1 ? 0.2 : 0.06);
      c.rotation.z = w;
      c.position.y = Math.abs(w) * 0.2 * taille;
      break;
    }
    case "flaquette": {
      const j = Math.sin(k * (bouge > 0.1 ? 12 : 3)) * (dort ? 0.02 : 0.08);
      c.scaling.set(taille * (1 + j), taille * (1 - j), taille * (1 + j));
      break;
    }
    case "galetou": {
      const roule = etat === FUIT;
      for (const p of m.pieces) if (p.role === "tete" || p.role === "patte") p.m.scaling.setAll(roule ? 0.001 : 1);
      if (roule) {
        c.scaling.set(taille * 0.92, taille * 1.15, taille * 0.86);
        c.rotation.y = Math.sin(k * 14) * 0.08;
      } else {
        c.position.y = Math.abs(Math.sin(k * 6)) * 0.03 * bouge * taille;
        for (const p of m.pieces) if (p.role === "patte") p.m.rotation.x = Math.sin(k * 10 + p.base.x * 9 + p.base.z * 7) * 0.5 * bouge;
      }
      break;
    }
    case "clignotte": {
      c.position.y = Math.abs(Math.sin(k * 8)) * 0.08 * bouge * taille;
      for (const p of m.pieces) {
        if (p.role === "queue") p.m.position.x = p.base.x + Math.sin(k * (essouffle ? 3 : 6)) * 0.08;
        if (p.role === "patte") p.m.rotation.x = Math.sin(k * 14 + (p.base.x > 0 ? 0 : Math.PI) + (p.base.z > 0 ? 0 : Math.PI)) * 0.6 * bouge;
      }
      break;
    }
    case "lucioline": {
      const battement = dort ? 0.15 : Math.sin(k * 22) * 0.7;
      c.position.y = Math.sin(k * 2.2) * 0.15 * taille;
      for (const p of m.pieces) {
        if (p.role === "aile-g") p.m.rotation.z = battement;
        if (p.role === "aile-d") p.m.rotation.z = -battement;
      }
      break;
    }
    case "zephyrin": {
      c.position.y = Math.sin(k * 1.6) * 0.18 * taille;
      for (const p of m.pieces) if (p.role === "anneau") p.m.rotation.y = k * (dort ? 0.5 : 3 + bouge * 6) * (p.base.y > 0 ? -1 : 1);
      break;
    }
    case "ronflaon": {
      const souffle = Math.sin(k * 1.3);
      c.scaling.set(taille * (1 + souffle * 0.03), taille * (1 + souffle * 0.06), taille * (1 + souffle * 0.03));
      break;
    }
  }
  // Essoufflée : elle halète (un petit tremblement rapide).
  if (essouffle && m.cle !== "ronflaon") c.position.y += Math.abs(Math.sin(k * 18)) * 0.03 * taille;
}

/** Un vrai modèle : chaque état se fond dans le suivant (galetou.ts, renard.ts composent la pose). */
function animeModele(m: Modele, g: NonNullable<Modele["glb"]>, t: number, etat: number, vitesse: number, taille: number) {
  const premier = Number.isNaN(g.t);
  const dt = premier ? 0 : Math.max(0, Math.min(0.1, t - g.t));
  g.t = t;
  const e = g.etat;
  const a = g.allure;
  // La première image la pose d'emblée dans son état ; ensuite, des fondus.
  const vers = (v: number, cible: number, vitesseFondu: number) => (premier ? cible : v + (cible - v) * Math.min(1, dt * vitesseFondu));
  e.t = t + m.phase;
  e.fuite = vers(e.fuite, etat === FUIT ? 1 : 0, 10);
  e.bulle = vers(e.bulle, etat === ENBULLE ? 1 : 0, 10);
  e.dort = vers(e.dort, etat === DORT ? 1 : 0, 3);
  // Sonnée : les chiens titubent (leur geste à eux) ; les autres font comme essoufflées.
  const chien = !!a.BOUT;
  e.aguets = vers(e.aguets, etat === ESSOUFFLEE || (etat === SONNEE && !chien) ? 1 : 0, 7);
  e.sonne = vers(e.sonne, etat === SONNEE && chien ? 1 : 0, 7);
  e.garde = vers(e.garde, etat === GRONDE || etat === TIRE || etat === MACONNE ? 1 : 0, 8);
  e.marche = vers(e.marche, Math.min(1, vitesse / (a.MARCHE ?? 0.35)), 6);
  e.recul = Math.max(0, e.recul - dt * 9);
  e.lacet = vers(e.lacet, g.lacet, 12);
  e.tangage = vers(e.tangage, g.tangage, 12);
  // Les canons : ils s'emballent en un instant, ralentissent lentement.
  const v = g.canons;
  g.canons = v + (g.vitesseCanons - v) * Math.min(1, dt * (g.vitesseCanons > v ? 5 : 1.2));
  e.canons = (e.canons + g.canons * dt) % (Math.PI * 2);
  // Sa foulée suit le sol qui défile sous elle : ses pattes ne glissent pas.
  const metres = (taille * a.HAUTEUR) / a.HAUTEUR_MODELE;
  const foulee = a.FOULEE + ((a.FOULEE_FUITE ?? a.FOULEE) - a.FOULEE) * e.fuite;
  // Taille nulle (elle sort de sa bulle, ou y rentre) : pas de foulée, sinon 0/0 empoisonne la
  // pose (NaN) pour toujours et le modèle disparaît.
  if (metres > 1e-4) e.pas = (e.pas + (vitesse / metres / foulee) * Math.PI * 2 * dt) % (Math.PI * 200);
  for (const cle of ["pas", "lacet", "tangage", "canons", "recul"] as const) if (!Number.isFinite(e[cle])) e[cle] = 0;
  appliquer(g.sq, a.composer(e));
  m.corps.position.set(0, 0, 0);
  m.corps.rotation.set(0, 0, 0);
  m.corps.scaling.setAll(taille);
}
