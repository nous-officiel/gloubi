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
  PhysicsShapeMesh,
  Mesh,
  VertexData,
  PhysicsShapeSphere,
  type Physics6DoFLimit,
  PhysicsBody,
  type PhysicsEngine,
  type PhysicsEngineV2,
  type PhysicsShape,
  PhysicsMotionType,
  Quaternion,
  type Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import type { Components, GameEvents } from "@gloubi/shared";
import { G, haut, PLANETE, type Planete, type Vec } from "./planete.js";
import "./types.js";

/**
 * Le monde simulé : `planete` null = monde plat (pesanteur vers -Y), sinon tout tombe
 * vers le centre de la planète. Les tests le changent ; le jeu garde PLANETE.
 */
export const monde: { planete: Planete | null } = { planete: PLANETE };

/** Sous-pas Havok par pas de jeu (le jeu tourne à 30 pas/s, la physique à 60). */
export const SUB_STEPS = 2;
/** Vol libre minimum après un lancer, avant de pouvoir « retoucher le sol » (s). */
export const MIN_FLIGHT = 0.25;

type Body = Components["body"];
type Joint = Components["joint"];

export const bodyKey = (b: Body) => `${b.shape}|${b.sx}|${b.sy}|${b.sz}|${b.mass}|${b.lockRotation}|${b.layers}|${b.collidesWith}|${b.kinematic}`;
export type BodySpec = Parameters<typeof bodyKey>[0];
/** Copie des champs de `bodyKey`, pour comparer ensuite avec `sameBody`. */
export const copyBody = (b: BodySpec): BodySpec =>
  ({ shape: b.shape, sx: b.sx, sy: b.sy, sz: b.sz, mass: b.mass, lockRotation: b.lockRotation, layers: b.layers, collidesWith: b.collidesWith, kinematic: b.kinematic }) as BodySpec;
/** Mêmes champs que `bodyKey`, sans fabriquer de texte (des milliers de corps, à chaque pas). */
export function sameBody(a: BodySpec, b: BodySpec): boolean {
  return a.shape === b.shape && a.sx === b.sx && a.sy === b.sy && a.sz === b.sz && a.mass === b.mass && a.lockRotation === b.lockRotation && a.layers === b.layers && a.collidesWith === b.collidesWith && a.kinematic === b.kinematic;
}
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

/** Retient le facteur de pesanteur `body.gravity` (appliqué par `gravite` à chaque sous-pas). */
export function applyGravity(l: { body: PhysicsBody; gravity?: number }, gravity: number): void {
  l.gravity = Number.isFinite(gravity) ? gravity : 1;
}

/**
 * La pesanteur, que nous appliquons nous-mêmes (Havok n'en connaît qu'une, la même partout) :
 * la scène Havok est réglée sans pesanteur (`SANS_PESANTEUR`), et chaque corps dynamique éveillé
 * gagne, à chaque sous-pas, `G × facteur × dt` de vitesse vers le bas local.
 * Serveur et prédiction l'appellent de la même façon, juste avant chaque `_step`.
 */
export function gravite(l: { body: PhysicsBody; gravity?: number }, dt: number): void {
  const k = l.gravity ?? 1;
  if (k === 0 || dormant(l.body)) return;
  const p = l.body.transformNode.position;
  haut(p.x, p.y, p.z, up, monde.planete);
  l.body.getLinearVelocityToRef(gv);
  const dv = G * k * dt;
  gv.x -= up.x * dv;
  gv.y -= up.y * dv;
  gv.z -= up.z * dv;
  l.body.setLinearVelocity(gv);
}
const gv = new Vector3();
/** Pesanteur de la scène Havok : aucune, `gravite` s'en charge. */
export const SANS_PESANTEUR = Vector3.Zero();

/** Un corps endormi par Havok (posé, immobile) : on ne le réveille pas pour rien. */
function dormant(body: PhysicsBody): boolean {
  const plugin = body.transformNode.getScene().getPhysicsEngine()?.getPhysicsPlugin() as { _hknp?: { HP_Body_GetActivationState?: (id: unknown) => [unknown, number]; ActivationState?: { INACTIVE: number } } } | undefined;
  const hk = plugin?._hknp;
  const id = (body as unknown as { _pluginData?: { hpBodyId?: unknown } })._pluginData?.hpBodyId;
  if (!hk?.HP_Body_GetActivationState || id === undefined) return false;
  return hk.HP_Body_GetActivationState(id)[1] === hk.ActivationState?.INACTIVE;
}

/** État de vol d'un corps lancé, et de ses sauts. */
export interface Flight {
  /** Secondes de vol libre écoulées (piloté par `move` seulement quand undefined). */
  flying?: number;
  /**
   * Vitesse horizontale tenue pendant le vol (rien ne freine un lancer, pas même un pantin),
   * dans le monde ; ramenée à chaque pas sur l'horizontale locale (elle suit la courbure).
   */
  flyVel?: { x: number; y: number; z: number };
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

const down = new Vector3();
const from = new Vector3();
const up = new Vector3();

/**
 * Le corps touche-t-il le sol ? Un rayon part de son centre vers le bas (local) et doit toucher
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
  haut(p.x, p.y, p.z, up, monde.planete);
  from.copyFrom(p);
  // Un peu plus loin que la demi-hauteur : une boule sur une pente touche le sol de biais.
  const d = f.reach * 1.45 + JUMP.margin;
  down.set(p.x - up.x * d, p.y - up.y * d, p.z - up.z * d);
  for (let i = 0; i < 6; i++) {
    const r = physics.raycast(from, down, { ignoreBody: body });
    if (!r.hasHit) return false;
    if (r.body && r.body !== body && !group.includes(r.body)) return true;
    // C'est nous (un membre) : on passe à travers.
    from.set(r.hitPoint.x - up.x * 0.02, r.hitPoint.y - up.y * 0.02, r.hitPoint.z - up.z * 0.02);
    if ((from.x - down.x) * up.x + (from.y - down.y) * up.y + (from.z - down.z) * up.z <= 0) return false;
  }
  return false;
}

/** Un lancer avec une composante horizontale (locale, au point `at`) fait passer en vol libre. */
export function fly(f: Flight, v: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }): void {
  haut(at.x, at.y, at.z, up, monde.planete);
  const vu = v.x * up.x + v.y * up.y + v.z * up.z;
  const hx = v.x - up.x * vu;
  const hy = v.y - up.y * vu;
  const hz = v.z - up.z * vu;
  if (Math.hypot(hx, hy, hz) <= 0.5) return;
  f.flying = 0;
  f.flyVel = { x: hx, y: hy, z: hz };
}

/**
 * `v` ramené sur l'horizontale locale `u`, en gardant sa longueur (`len`, par défaut la sienne) :
 * une direction suit ainsi la courbure de la planète. Écrit dans `out`.
 */
export function horizontal(u: Vec, v: Vec, out: Vector3, len = Math.hypot(v.x, v.y, v.z)): Vector3 {
  const vu = v.x * u.x + v.y * u.y + v.z * u.z;
  out.set(v.x - u.x * vu, v.y - u.y * vu, v.z - u.z * vu);
  const l = out.length();
  if (l > 1e-6) out.scaleInPlace(len / l);
  else out.setAll(0);
  return out;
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

/** Un maillage (événement `physics:maillage`). */
export type Maillage = GameEvents["physics:maillage"];

/**
 * Forme Havok d'un maillage. Le Mesh qui la porte n'est jamais affiché : à libérer avec la forme.
 */
export function makeMeshShape(m: Maillage, scene: Scene): { shape: PhysicsShape; mesh: Mesh } {
  if (m.positions.length % 3 || m.indices.length % 3) throw new Error(`maillage ${m.id} : il faut des triplets`);
  const mesh = new Mesh(`maillage-${m.id}`, scene);
  const data = new VertexData();
  data.positions = m.positions;
  data.indices = m.indices;
  data.applyToMesh(mesh);
  mesh.setEnabled(false);
  mesh.isPickable = false;
  return { shape: new PhysicsShapeMesh(mesh, scene), mesh };
}

/** Les sols immobiles (terrains et maillages), rangés par id. */
export type Sols = Map<string, { node: TransformNode; body: PhysicsBody; mesh?: Mesh }>;

/** Pose (ou remplace) un sol : un `physics:terrain` ou un `physics:maillage`. */
export function poserSol(scene: Scene, sols: Sols, s: { terrain: Terrain } | { maillage: Maillage }): void {
  const id = "terrain" in s ? s.terrain.id : s.maillage.id;
  const old = sols.get(id);
  if (old) {
    old.body.shape?.dispose();
    old.body.dispose();
    old.node.dispose();
    old.mesh?.dispose();
    sols.delete(id);
  }
  const node = new TransformNode(`sol-${id}`, scene);
  let mesh: Mesh | undefined;
  let shape: PhysicsShape;
  if ("terrain" in s) {
    node.position.set(s.terrain.x, s.terrain.y, s.terrain.z);
    shape = makeTerrainShape(s.terrain, scene);
  } else ({ shape, mesh } = makeMeshShape(s.maillage, scene));
  const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene);
  body.shape = shape;
  sols.set(id, { node, body, mesh });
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

/**
 * Chute freinée (parachute, `move.fall` > 0) : la descente (le long du haut local `u`, +Y par
 * défaut) tend vers `fall` m/s en un tiers de seconde.
 */
export function brake(vel: Vector3, fall: number, dt: number, u: { x: number; y: number; z: number } = Y): void {
  if (!(fall > 0)) return;
  const vu = vel.x * u.x + vel.y * u.y + vel.z * u.z;
  if (vu >= -fall) return;
  const dv = (-fall - vu) * Math.min(1, dt * 3);
  vel.x += u.x * dv;
  vel.y += u.y * dv;
  vel.z += u.z * dv;
}
const Y = { x: 0, y: 1, z: 0 };

/** Le haut local à la position d'un corps (pour `brake` sur les membres d'un pantin). */
export function hautDe(body: PhysicsBody, out: Vector3): Vector3 {
  const p = body.transformNode.position;
  return haut(p.x, p.y, p.z, out, monde.planete);
}

/**
 * Pilotage d'un corps dynamique par une intention de déplacement (`move` : une direction du
 * monde, ramenée sur l'horizontale locale) : vitesse horizontale imposée, saut si au sol (ou presque,
 * voir JUMP) ; en vol, la trajectoire du lancer est tenue jusqu'à l'atterrissage.
 * `group` : les corps qui lui sont articulés (le pantin d'un peep). Ils sautent avec lui,
 * sinon leur poids retient la tête au sol.
 */
export function pilot(
  body: PhysicsBody,
  m: { x: number; y?: number; z: number; speed: number; jumpSpeed: number; fall?: number },
  jump: boolean,
  f: Flight,
  dt: number,
  vel: Vector3,
  group: readonly PhysicsBody[] = [],
): void {
  body.getLinearVelocityToRef(vel);
  const u = hautDe(body, pu);
  /** Vitesse le long du haut local (> 0 : monte). */
  let vu = vel.x * u.x + vel.y * u.y + vel.z * u.z;
  f.lift = Math.max(0, (f.lift ?? 0) - dt);
  const grounded = f.lift <= 0 && onGround(body, f, group);
  f.air = grounded ? 0 : (f.air ?? 0) + dt;
  const fall = m.fall ?? 0;
  /** Vitesse finale : horizontale `h` (monde) + `vu` le long du haut. */
  const done = () => {
    vel.set(h.x + u.x * vu, h.y + u.y * vu, h.z + u.z * vu);
    brake(vel, fall, dt, u);
    body.setLinearVelocity(vel);
  };
  if (f.flying !== undefined) {
    // Lancé : la trajectoire n'appartient plus au joueur jusqu'à l'atterrissage.
    f.flying += dt;
    if (f.flying < MIN_FLIGHT || !grounded) {
      horizontal(u, f.flyVel!, h);
      f.flyVel = { x: h.x, y: h.y, z: h.z };
      done();
      return;
    }
    f.flying = undefined;
  }
  dir.set(m.x, m.y ?? 0, m.z);
  horizontal(u, dir, h, Math.min(1, dir.length()) * m.speed);
  f.wantJump = jump ? JUMP.buffer : Math.max(0, (f.wantJump ?? 0) - dt);
  if (f.wantJump > 0 && f.air <= JUMP.coyote && m.jumpSpeed > 0) {
    // Tout le groupe décolle ensemble, à la même vitesse vers le haut.
    vu = m.jumpSpeed;
    for (const o of group) {
      if (o === body) continue;
      o.getLinearVelocityToRef(tmp);
      const ou = tmp.x * u.x + tmp.y * u.y + tmp.z * u.z;
      tmp.addInPlaceFromFloats(u.x * (m.jumpSpeed - ou), u.y * (m.jumpSpeed - ou), u.z * (m.jumpSpeed - ou));
      o.setLinearVelocity(tmp);
    }
    f.wantJump = 0;
    f.air = JUMP.coyote + dt; // plus de « coyote » : un seul saut par décollage
    f.lift = JUMP.lift;
  } else if (!grounded && vu < 0 && fall <= 0 && (f.gravity ?? 1) > 0) {
    // À la descente, on retombe un peu plus vite (tout le groupe, pour ne pas étirer le pantin).
    const dv = G * JUMP.fallBoost * (f.gravity ?? 1) * dt;
    vu -= dv;
    for (const o of group) {
      if (o === body) continue;
      o.getLinearVelocityToRef(tmp);
      tmp.addInPlaceFromFloats(-u.x * dv, -u.y * dv, -u.z * dv);
      o.setLinearVelocity(tmp);
    }
  }
  done();
}
const pu = new Vector3();
const h = new Vector3();
const dir = new Vector3();

const tmp = new Vector3();

// --- Les conducteurs (événement `physics:conducteur`) ----------------------------------------------

/** Ce qu'un plugin donne à `physics:conducteur` : rend `true` s'il a pris ce corps à ce pas. */
export type Conducteur = (c: import("./types.js").Conduite) => boolean;
export type Conduite = Parameters<Conducteur>[0];

/**
 * Propose un corps piloté aux conducteurs, avant `pilot`. Le premier qui le prend (`true`) impose
 * ses vitesses : `pilot` est sauté à ce pas, et l'état de vol et de saut repart de zéro (à la
 * descente du bateau, le joueur ne finit pas un saut d'avant). Un conducteur qui plante est retiré.
 */
export function conduit(conducteurs: Conducteur[], c: Conduite, f: Flight): boolean {
  for (let i = 0; i < conducteurs.length; i++) {
    let pris = false;
    try {
      pris = conducteurs[i]!(c);
    } catch (e) {
      console.error("[physics] un conducteur a planté, il est retiré :", e);
      conducteurs.splice(i--, 1);
      continue;
    }
    if (!pris) continue;
    f.flying = undefined;
    f.air = 0;
    f.lift = 0;
    f.wantJump = 0;
    return true;
  }
  return false;
}
