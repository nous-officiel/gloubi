/**
 * Le pantin d'un peep, partagé par server.ts (corps physiques) et client.ts (os du modèle).
 *
 * Coordonnées : repère du modèle `assets/peep.glb` tel que Babylon le charge (Y en haut,
 * le visage regarde +Z), avant mise à l'échelle par SCALE. Pour changer de modèle, reprends
 * les positions des os (voir README.md) et ajuste les tailles.
 */
import { Quaternion, Vector3 } from "@babylonjs/core";
import { haut, type Planete, PLANETE, redresse } from "../physics/planete.js";

/** Taille du peep dans le monde (le modèle mesure 1,9 de haut, la tête ~1,45 de large). */
export const SCALE = 0.75;

/** La tête : une sphère parfaite, c'est elle qui roule (et c'est l'entité du joueur). */
export const HEAD = { center: [0, 1.16, 0] as V3, radius: 0.72, bones: ["Bone_019", "Bone_018"] };

/**
 * Le corps du modèle est minuscule sous sa tête : vu de la caméra, le pantin disparaissait.
 * On grossit tout le corps de ce facteur autour du cou (physique ET affichage).
 */
export const BODY_SCALE = 2;
/** Le cou : point fixe du grossissement, et articulation tête-torse. */
export const NECK: V3 = [0, 0.44, 0];

/** Couche de collision des membres : ils ne se touchent pas entre eux (sinon le pantin se repousse lui-même). */
export const LIMB_LAYER = 2;

type V3 = [number, number, number];

export interface PartDef {
  name: string;
  /** Segment de la capsule (axe), et son rayon. */
  from: V3;
  to: V3;
  radius: number;
  mass: number;
  /** Partie à laquelle elle est attachée, et où. */
  parent: string;
  pivot: V3;
  /** Pliage et torsion max à l'articulation (radians). */
  swing: number;
  twist: number;
  /** Os du modèle qui suivent cette partie. */
  bones: string[];
}

const arm = (s: 1 | -1, bones: [string, string, string]): PartDef[] => [
  { name: `upperArm${s > 0 ? "A" : "B"}`, from: [0.089 * s, 0.408, 0], to: [0.134 * s, 0.304, 0], radius: 0.035, mass: 0.04,
    parent: "torso", pivot: [0.089 * s, 0.408, 0], swing: 1.5, twist: 0.8, bones: [bones[0]] },
  { name: `foreArm${s > 0 ? "A" : "B"}`, from: [0.134 * s, 0.304, 0], to: [0.162 * s, 0.19, 0.028], radius: 0.035, mass: 0.04,
    parent: `upperArm${s > 0 ? "A" : "B"}`, pivot: [0.134 * s, 0.304, 0], swing: 1.3, twist: 0.3, bones: [bones[1], bones[2]] },
];
const leg = (s: 1 | -1, bones: [string, string, string]): PartDef[] => [
  { name: `thigh${s > 0 ? "A" : "B"}`, from: [-0.059 * s, 0.156, -0.007], to: [-0.067 * s, 0.089, 0.007], radius: 0.04, mass: 0.06,
    parent: "torso", pivot: [-0.059 * s, 0.156, -0.007], swing: 1.2, twist: 0.4, bones: [bones[0]] },
  { name: `shin${s > 0 ? "A" : "B"}`, from: [-0.067 * s, 0.089, 0.007], to: [-0.075 * s, 0.035, 0.03], radius: 0.04, mass: 0.05,
    parent: `thigh${s > 0 ? "A" : "B"}`, pivot: [-0.067 * s, 0.089, 0.007], swing: 1.2, twist: 0.2, bones: [bones[1], bones[2]] },
];

/** Un point du corps, grossi de BODY_SCALE autour du cou. */
const grow = (p: V3): V3 => [NECK[0] + (p[0] - NECK[0]) * BODY_SCALE, NECK[1] + (p[1] - NECK[1]) * BODY_SCALE, NECK[2] + (p[2] - NECK[2]) * BODY_SCALE];

/** Les membres (tailles du modèle d'origine), chaque parent avant ses enfants. */
const RAW_PARTS: PartDef[] = [
  { name: "torso", from: [0, 0.18, 0], to: [0, 0.4, 0], radius: 0.08, mass: 0.3,
    parent: "head", pivot: NECK, swing: 0.7, twist: 0.4,
    bones: ["Bone_000", "Bone_003", "Bone_002", "Bone_001", "Bone_013", "Bone_017"] },
  ...arm(1, ["Bone_012", "Bone_011", "Bone_010"]),
  ...arm(-1, ["Bone_016", "Bone_015", "Bone_014"]),
  ...leg(1, ["Bone_006", "Bone_005", "Bone_004"]),
  ...leg(-1, ["Bone_009", "Bone_008", "Bone_007"]),
];

/** Les membres tels que simulés et affichés (grossis). */
export const PARTS: PartDef[] = RAW_PARTS.map((p) => ({
  ...p,
  from: grow(p.from),
  to: grow(p.to),
  pivot: grow(p.pivot),
  radius: p.radius * BODY_SCALE,
  mass: p.mass * BODY_SCALE,
}));

export interface Pose {
  pos: Vector3;
  rot: Quaternion;
}

/** Pose de repos de chaque partie (tête comprise) dans le repère du modèle, à l'échelle du monde. */
export function restPoses(): Map<string, Pose> {
  const poses = new Map<string, Pose>([["head", { pos: v(HEAD.center).scaleInPlace(SCALE), rot: Quaternion.Identity() }]]);
  for (const p of PARTS) {
    const from = v(p.from);
    const to = v(p.to);
    const rot = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), to.subtract(from).normalize(), rot);
    poses.set(p.name, { pos: from.add(to).scaleInPlace(SCALE / 2), rot });
  }
  return poses;
}

/** Dimensions physiques d'une capsule, à l'échelle du monde. */
export function capsuleSize(p: PartDef): { diameter: number; length: number } {
  const len = v(p.to).subtract(v(p.from)).length();
  return { diameter: 2 * p.radius * SCALE, length: (len + 2 * p.radius) * SCALE };
}

/** Pivot d'une articulation exprimé dans le repère local d'une partie au repos. */
export function pivotIn(rest: Pose, pivot: V3): Vector3 {
  return v(pivot).scaleInPlace(SCALE).subtractInPlace(rest.pos).applyRotationQuaternionInPlace(Quaternion.Inverse(rest.rot));
}

/** Rotation de départ : la tête en bas, le corps en l'air. */
export const UPSIDE_DOWN = Quaternion.RotationAxis(new Vector3(0, 0, 1), Math.PI);

/** Rotation de départ à cet endroit : tête en bas selon le haut local de la planète (pas celui du monde). */
export function upsideDownAt(at: Vector3, p: Planete | null = PLANETE): Quaternion {
  return redresse(haut(at.x, at.y, at.z, new Vector3(), p), new Quaternion()).multiply(UPSIDE_DOWN);
}

/**
 * Place tout le pantin autour de la tête : la tête au centre `head`, le tout tourné de `rot`.
 * Renvoie la pose monde de chaque partie (tête comprise).
 */
export function placeAround(head: Vector3, rot: Quaternion, rest = restPoses()): Map<string, Pose> {
  const headRest = rest.get("head")!.pos;
  const out = new Map<string, Pose>();
  for (const [name, r] of rest) {
    out.set(name, { pos: r.pos.subtract(headRest).applyRotationQuaternionInPlace(rot).addInPlace(head), rot: rot.multiply(r.rot) });
  }
  return out;
}

function v(a: V3): Vector3 {
  return new Vector3(a[0], a[1], a[2]);
}
