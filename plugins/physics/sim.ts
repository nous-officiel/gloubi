/**
 * Ce que le serveur (simulation qui fait foi) et le client (prédiction du joueur
 * local) font À L'IDENTIQUE : formes, terrains, articulations, pilotage par `move`, vol
 * après un lancer, chute freinée. Une différence ici = des corrections visibles chez le joueur.
 */
import {
  Physics6DoFConstraint,
  PhysicsConstraintAxis,
  PhysicsShapeBox,
  PhysicsShapeCapsule,
  PhysicsShapeCylinder,
  PhysicsShapeHeightField,
  PhysicsShapeSphere,
  type Physics6DoFLimit,
  type PhysicsBody,
  type PhysicsEngine,
  type PhysicsEngineV2,
  type PhysicsShape,
  Quaternion,
  type Scene,
  type TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { Components, GameEvents } from "@gloubi/shared";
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

/** Applique le facteur de pesanteur `body.gravity` s'il a changé (`g` retient le dernier appliqué). */
export function applyGravity(l: { body: PhysicsBody; gravity?: number }, gravity: number): void {
  const g = Number.isFinite(gravity) ? gravity : 1;
  if (l.gravity === g) return;
  l.body.setGravityFactor(g);
  l.gravity = g;
}

/** État de vol d'un corps lancé, et de ses sauts. */
export interface Flight {
  /** Secondes de vol libre écoulées (piloté par `move` seulement quand undefined). */
  flying?: number;
  /** Vitesse horizontale tenue pendant le vol (rien ne freine un lancer, pas même un pantin). */
  flyVel?: { x: number; z: number };
  /** Secondes depuis le dernier contact avec le sol (0 = au sol). */
  air?: number;
  /** Juste après un saut : secondes pendant lesquelles le sol (encore tout près) ne compte pas. */
  lift?: number;
  /** Appui sur saut gardé en attendant le sol : secondes restantes (0 = aucun). */
  wantJump?: number;
  /** Demi-hauteur de la forme du corps (calculée une fois), pour chercher le sol dessous. */
  reach?: number;
  /** Facteur de pesanteur appliqué (voir `body.gravity`). */
  gravity?: number;
}

/**
 * Réglages du saut. Avec le pantin des peeps, tout le corps part d'un bloc : hauteur ≈ jumpSpeed² / (2 × 9,81).
 */
export const JUMP = {
  /** On peut encore sauter un court instant après avoir quitté le sol (bord d'une plateforme, bosse). */
  coyote: 0.12,
  /** Un appui un peu trop tôt (avant d'atterrir) est gardé ce temps-là. */
  buffer: 0.15,
  /** Après un saut, le sol tout proche ne compte plus pendant ce temps (pas de double saut au décollage). */
  lift: 0.2,
  /** Pesanteur en plus à la descente (× 9,81) : on monte franchement, on retombe vite, ça ne flotte pas. */
  fallBoost: 0.6,
  /** Le sol est cherché jusqu'à cette distance sous le corps, en plus de sa demi-hauteur (m), et un peu plus loin sur les pentes. */
  margin: 0.15,
};

const GRAVITY = 9.81;
const down = new Vector3();
const from = new Vector3();

/**
 * Le corps touche-t-il le sol ? Un rayon part de son centre vers le bas et doit toucher
 * autre chose que lui et son groupe (son pantin) juste sous lui.
 */
export function onGround(body: PhysicsBody, f: Flight, group: readonly PhysicsBody[] = []): boolean {
  const physics = body.transformNode.getScene().getPhysicsEngine() as unknown as PhysicsEngineV2 | null;
  if (!physics?.raycast) return false;
  if (f.reach === undefined) {
    const box = body.shape?.getBoundingBox();
    f.reach = box ? Math.max(0.05, box.extendSize.y) : 0.5;
  }
  const p = body.transformNode.position;
  from.copyFrom(p);
  // Un peu plus loin que la demi-hauteur : une boule sur une pente touche le sol de biais.
  down.set(p.x, p.y - f.reach * 1.45 - JUMP.margin, p.z);
  for (let i = 0; i < 6; i++) {
    const r = physics.raycast(from, down, { ignoreBody: body });
    if (!r.hasHit) return false;
    if (r.body && r.body !== body && !group.includes(r.body)) return true;
    from.copyFrom(r.hitPoint).y -= 0.02; // c'est nous (un membre) : on passe à travers
    if (from.y <= down.y) return false;
  }
  return false;
}

/** Un lancer avec une composante horizontale fait passer en vol libre. */
export function fly(f: Flight, v: { x: number; z: number }): void {
  if (Math.hypot(v.x, v.z) <= 0.5) return;
  f.flying = 0;
  f.flyVel = { x: v.x, z: v.z };
}

/** Un terrain (événement `physics:terrain`), tel que le décrivent les plugins. */
export type Terrain = GameEvents["physics:terrain"];

/**
 * Forme Havok d'un terrain. Havok range ses hauteurs par lignes de z décroissant :
 * on retourne les lignes de `heights` (rangées par z croissant, plus naturel).
 */
export function makeTerrainShape(t: Terrain, scene: Scene): PhysicsShape {
  const { n, size, heights } = t;
  if (!(n >= 2) || heights.length !== n * n) throw new Error(`terrain ${t.id} : il faut n × n hauteurs (n = ${n})`);
  const data = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) data.set(heights.subarray(iz * n, iz * n + n), (n - 1 - iz) * n);
  return new PhysicsShapeHeightField(size, size, n, n, data, scene);
}

/**
 * Répond à un `physics:raycast` : premier corps touché entre `from` et `to`, en traversant
 * ceux de `ignore`. `idOf` donne l'entité d'un corps ("" pour un terrain).
 */
export function raycast(physics: PhysicsEngine, idOf: (body: PhysicsBody) => string | undefined, q: GameEvents["physics:raycast"]): void {
  q.hit = undefined;
  const from = new Vector3(q.from.x, q.from.y, q.from.z);
  const to = new Vector3(q.to.x, q.to.y, q.to.z);
  const dir = to.subtract(from);
  const total = dir.length();
  if (!(total > 1e-6) || !Number.isFinite(total)) return;
  dir.scaleInPlace(1 / total);
  for (let i = 0; i < 8; i++) {
    const r = physics.raycast(from, to);
    if (!r.hasHit || !r.body) return;
    const id = idOf(r.body) ?? "";
    if (id && q.ignore?.includes(id)) {
      from.copyFrom(r.hitPoint).addInPlace(dir.scale(0.05)); // on traverse, et on continue
      continue;
    }
    const p = r.hitPoint;
    const n = r.hitNormal;
    q.hit = { id, x: p.x, y: p.y, z: p.z, nx: n.x, ny: n.y, nz: n.z, distance: Vector3.Distance(new Vector3(q.from.x, q.from.y, q.from.z), p) };
    return;
  }
}

/** Chute freinée (parachute, `move.fall` > 0) : la descente tend vers `fall` m/s en un tiers de seconde. */
export function brake(vel: Vector3, fall: number, dt: number): void {
  if (fall > 0 && vel.y < -fall) vel.y += (-fall - vel.y) * Math.min(1, dt * 3);
}

/**
 * Pilotage d'un corps dynamique par une intention de déplacement (`move`) :
 * vitesse horizontale imposée, saut si au sol (ou presque, voir JUMP) ; en vol, la
 * trajectoire du lancer est tenue jusqu'à l'atterrissage.
 * `group` : les corps qui lui sont articulés (le pantin d'un peep). Ils sautent avec lui,
 * sinon leur poids retient la tête au sol.
 */
export function pilot(
  body: PhysicsBody,
  m: { x: number; z: number; speed: number; jumpSpeed: number; fall?: number },
  jump: boolean,
  f: Flight,
  dt: number,
  vel: Vector3,
  group: readonly PhysicsBody[] = [],
): void {
  body.getLinearVelocityToRef(vel);
  f.lift = Math.max(0, (f.lift ?? 0) - dt);
  const grounded = f.lift <= 0 && onGround(body, f, group);
  f.air = grounded ? 0 : (f.air ?? 0) + dt;
  if (f.flying !== undefined) {
    // Lancé : la trajectoire n'appartient plus au joueur jusqu'à l'atterrissage.
    f.flying += dt;
    if (f.flying < MIN_FLIGHT || !grounded) {
      vel.x = f.flyVel!.x;
      vel.z = f.flyVel!.z;
      brake(vel, m.fall ?? 0, dt);
      body.setLinearVelocity(vel);
      return;
    }
    f.flying = undefined;
  }
  vel.x = m.x * m.speed;
  vel.z = m.z * m.speed;
  f.wantJump = jump ? JUMP.buffer : Math.max(0, (f.wantJump ?? 0) - dt);
  const fall = m.fall ?? 0;
  if (f.wantJump > 0 && f.air <= JUMP.coyote && m.jumpSpeed > 0) {
    // Tout le groupe décolle ensemble, à la même vitesse verticale.
    vel.y = m.jumpSpeed;
    for (const o of group) {
      if (o === body) continue;
      o.getLinearVelocityToRef(tmp);
      tmp.y = m.jumpSpeed;
      o.setLinearVelocity(tmp);
    }
    f.wantJump = 0;
    f.air = JUMP.coyote + dt; // plus de « coyote » : un seul saut par décollage
    f.lift = JUMP.lift;
  } else if (!grounded && vel.y < 0 && fall <= 0 && (f.gravity ?? 1) > 0) {
    // À la descente, on retombe un peu plus vite (tout le groupe, pour ne pas étirer le pantin).
    const dv = GRAVITY * JUMP.fallBoost * (f.gravity ?? 1) * dt;
    vel.y -= dv;
    for (const o of group) {
      if (o === body) continue;
      o.getLinearVelocityToRef(tmp);
      tmp.y -= dv;
      o.setLinearVelocity(tmp);
    }
  }
  brake(vel, fall, dt);
  body.setLinearVelocity(vel);
}

const tmp = new Vector3();
