/**
 * Ce que le serveur (simulation qui fait foi) et le client (prédiction du joueur
 * local) font À L'IDENTIQUE : formes, articulations, pilotage par `move`, vol après
 * un lancer. Une différence ici = des corrections visibles chez le joueur.
 */
import {
  Physics6DoFConstraint,
  PhysicsConstraintAxis,
  PhysicsShapeBox,
  PhysicsShapeCapsule,
  PhysicsShapeCylinder,
  PhysicsShapeSphere,
  type Physics6DoFLimit,
  type PhysicsBody,
  type PhysicsShape,
  Quaternion,
  type Scene,
  type TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { Components } from "@gloubi/shared";
import "./types.js";

/** Sous-pas Havok par pas de jeu (le jeu tourne à 30 pas/s, la physique à 60). */
export const SUB_STEPS = 2;
/** Vol libre minimum après un lancer, avant de pouvoir « retoucher le sol » (s). */
export const MIN_FLIGHT = 0.25;

type Body = Components["body"];
type Joint = Components["joint"];

export const bodyKey = (b: Body) => `${b.shape}|${b.sx}|${b.sy}|${b.sz}|${b.mass}|${b.lockRotation}|${b.layers}|${b.collidesWith}|${b.kinematic}`;
export const isKinematic = (b: Pick<Body, "mass" | "kinematic">) => b.kinematic && b.mass <= 0;
export const jointKey = (j: Joint) =>
  `${j.to}|${j.px}|${j.py}|${j.pz}|${j.tx}|${j.ty}|${j.tz}|${j.swing}|${j.twist}|${j.rx}|${j.ry}|${j.rz}|${j.rw}`;

/** La pose de repos de l'articulation est-elle fixée (quaternion non nul) ? */
export const hasRest = (j: Pick<Joint, "rx" | "ry" | "rz" | "rw">) => Math.hypot(j.rx, j.ry, j.rz, j.rw) > 0.5;

/** Rotation de `self` dans le repère de `to`, dans leur pose actuelle : la pose de repos d'une articulation. */
export function restOf(self: TransformNode, to: TransformNode): Pick<Joint, "rx" | "ry" | "rz" | "rw"> {
  const r = Quaternion.Inverse(to.rotationQuaternion!).multiply(self.rotationQuaternion!).normalize();
  return { rx: r.x, ry: r.y, rz: r.z, rw: r.w };
}

/** La forme de collision d'un corps, avec son matériau et ses couches. */
export function makeShape(b: Body, scene: Scene): PhysicsShape {
  const half = Math.max(0, b.sy / 2 - b.sx / 2); // demi-segment d'une capsule
  const shape =
    b.shape === "sphere"
      ? new PhysicsShapeSphere(Vector3.Zero(), b.sx / 2, scene)
      : b.shape === "capsule"
        ? new PhysicsShapeCapsule(new Vector3(0, -half, 0), new Vector3(0, half, 0), b.sx / 2, scene)
        : b.shape === "cylinder"
          ? new PhysicsShapeCylinder(new Vector3(0, -b.sy / 2, 0), new Vector3(0, b.sy / 2, 0), b.sx / 2, scene)
          : new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(b.sx, b.sy, b.sz), scene);
  shape.material = { friction: b.friction, restitution: b.restitution };
  shape.filterMembershipMask = b.layers;
  shape.filterCollideMask = b.collidesWith;
  return shape;
}

/**
 * L'articulation d'un composant `joint`, entre le corps qui le porte (`self`) et `to`.
 * Pose de repos : celle du composant (`rx ry rz rw`), ou à défaut leur pose actuelle.
 * Le serveur et les clients doivent avoir la même, sinon le pantin prédit se tord
 * autrement que celui du serveur (et se fait recaler sans arrêt).
 */
export function makeJoint(scene: Scene, self: { node: TransformNode; body: PhysicsBody }, to: { node: TransformNode; body: PhysicsBody }, j: Joint): Physics6DoFConstraint {
  // Repère de l'articulation : l'axe Y local de cette entité (torsion) et son X,
  // exprimés aussi dans le repère de `to` au repos.
  const r = hasRest(j) ? j : restOf(self.node, to.node);
  const rest = new Quaternion(r.rx, r.ry, r.rz, r.rw).normalize();
  const toLocal = (v: Vector3) => v.applyRotationQuaternion(rest);
  const limits: Physics6DoFLimit[] = [
    { axis: PhysicsConstraintAxis.LINEAR_X, minLimit: 0, maxLimit: 0 },
    { axis: PhysicsConstraintAxis.LINEAR_Y, minLimit: 0, maxLimit: 0 },
    { axis: PhysicsConstraintAxis.LINEAR_Z, minLimit: 0, maxLimit: 0 },
  ];
  if (j.twist > 0) limits.push({ axis: PhysicsConstraintAxis.ANGULAR_X, minLimit: -j.twist, maxLimit: j.twist });
  if (j.swing > 0) {
    limits.push({ axis: PhysicsConstraintAxis.ANGULAR_Y, minLimit: -j.swing, maxLimit: j.swing });
    limits.push({ axis: PhysicsConstraintAxis.ANGULAR_Z, minLimit: -j.swing, maxLimit: j.swing });
  }
  const constraint = new Physics6DoFConstraint(
    {
      pivotA: new Vector3(j.tx, j.ty, j.tz),
      pivotB: new Vector3(j.px, j.py, j.pz),
      axisA: toLocal(new Vector3(0, 1, 0)),
      axisB: new Vector3(0, 1, 0),
      perpAxisA: toLocal(new Vector3(1, 0, 0)),
      perpAxisB: new Vector3(1, 0, 0),
    },
    limits,
    scene,
  );
  to.body.addConstraint(self.body, constraint);
  constraint.isCollisionsEnabled = false;
  return constraint;
}

/** État de vol d'un corps lancé. */
export interface Flight {
  /** Secondes de vol libre écoulées (piloté par `move` seulement quand undefined). */
  flying?: number;
  /** Vitesse horizontale tenue pendant le vol (rien ne freine un lancer, pas même un pantin). */
  flyVel?: { x: number; z: number };
}

/** Un lancer avec une composante horizontale fait passer en vol libre. */
export function fly(f: Flight, v: { x: number; z: number }): void {
  if (Math.hypot(v.x, v.z) <= 0.5) return;
  f.flying = 0;
  f.flyVel = { x: v.x, z: v.z };
}

/**
 * Pilotage d'un corps dynamique par une intention de déplacement (`move`) :
 * vitesse horizontale imposée, saut si au sol ; en vol, la trajectoire du lancer
 * est tenue jusqu'à l'atterrissage.
 */
export function pilot(
  body: PhysicsBody,
  m: { x: number; z: number; speed: number; jumpSpeed: number },
  jump: boolean,
  f: Flight,
  dt: number,
  vel: Vector3,
): void {
  body.getLinearVelocityToRef(vel);
  const grounded = Math.abs(vel.y) < 0.05;
  if (f.flying !== undefined) {
    // Lancé : la trajectoire n'appartient plus au joueur jusqu'à l'atterrissage.
    f.flying += dt;
    if (f.flying < MIN_FLIGHT || !grounded) {
      vel.x = f.flyVel!.x;
      vel.z = f.flyVel!.z;
      body.setLinearVelocity(vel);
      return;
    }
    f.flying = undefined;
  }
  vel.x = m.x * m.speed;
  vel.z = m.z * m.speed;
  if (jump && grounded) vel.y = m.jumpSpeed;
  body.setLinearVelocity(vel);
}
