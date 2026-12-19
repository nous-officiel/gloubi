/**
 * Physique autoritaire : Havok tourne sur le serveur, et c'est lui qui fait foi.
 * Le client.ts refait la même simulation pour le joueur local (prédiction, voir sim.ts) ;
 * les autres clients affichent les `transform` interpolés.
 *
 * Pour qu'une entité soit simulée : lui donner `transform` + `body`.
 * Pour la téléporter : modifier son `transform`, ce plugin le détecte.
 * Pour la pousser : ctx.emit("physics:impulse", { id, x, y, z }).
 * Les entités qui ont le composant `move` (plugin movement) sont pilotées
 * en vitesse horizontale ; `move.jump` les fait sauter (avec ce qui leur est articulé) si elles
 * touchent le sol ou viennent de le quitter (réglages : JUMP dans sim.ts).
 * Pour relier deux corps (pantin, chaîne, porte) : le composant `joint`.
 * Pour la lancer (vitesse imposée) : ctx.emit("physics:launch", { id, x, y, z }) ; après un
 * lancer horizontal, une entité pilotée vole librement jusqu'à retoucher le sol.
 * Pour la faire bouger soi-même (plateforme) : `kinematic: true`, puis modifier
 * son transform à chaque tick ; elle pousse et porte ce qu'elle touche.
 * Un sol en relief : ctx.emit("physics:terrain", …). Un lancer de rayon (tir, ligne de vue) :
 * ctx.emit("physics:raycast", q), puis lire q.hit. `move.fall` > 0 freine la chute (parachute).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  FreeCamera,
  HavokPlugin,
  NullEngine,
  type Physics6DoFConstraint,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsPrestepType,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import type { ServerContext } from "@gloubi/server/context";
import { applyGravity, bodyKey, brake, type Conducteur, type Conduite, conduit, copyBody, type BodySpec, type Flight, fly, gravite, hasRest, hautDe, isKinematic, jointKey, makeJoint, makeShape, pilot, poserSol, raycast, restOf, SANS_PESANTEUR, sameBody, type Sols, SUB_STEPS } from "./sim.js";
import "./types.js";

const EPSILON = 1e-3;
/**
 * Sommeil : un objet (pas un joueur ni son pantin) qui bouge à peine pendant CALME_TICKS pas est
 * endormi. Havok le fait seul d'habitude, mais la pesanteur maison (`gravite`) le tient éveillé :
 * un tas de balles tremblait alors pour toujours, et chaque tremblement partait à tous les joueurs
 * 30 fois par seconde (la moitié du trafic réseau). Un choc ou un contact le réveille.
 */
const CALME_VITESSE = 0.12; // m/s
const CALME_ROTATION = 0.25; // rad/s
const CALME_TICKS = 15;

export default async function setup(ctx: ServerContext) {
  // En Node, le module WASM ne peut pas être téléchargé : on lui donne le fichier.
  const wasmPath = fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok")));
  const wasm = await readFile(wasmPath);
  const havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });

  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera("unused", Vector3.Zero(), scene);
  scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok)); // pesanteur : `gravite` (sim.ts)
  const physics = scene.getPhysicsEngine()!;
  const hk = (physics.getPhysicsPlugin() as unknown as { _hknp: { HP_Body_SetActivationState: (id: unknown, s: number) => unknown; HP_Body_GetActivationState: (id: unknown) => [unknown, number]; ActivationState: { ACTIVE: number; INACTIVE: number } } })._hknp;
  const hpId = (b: PhysicsBody) => (b as unknown as { _pluginData: { hpBodyId: unknown } })._pluginData.hpBodyId;

  const bodies = ctx.defineComponent("body", {
    shape: { type: "string", default: "box" },
    sx: { type: "float32", default: 1 },
    sy: { type: "float32", default: 1 },
    sz: { type: "float32", default: 1 },
    mass: { type: "float32", default: 1 },
    friction: { type: "float32", default: 0.6 },
    restitution: { type: "float32", default: 0.1 },
    lockRotation: "boolean",
    layers: { type: "uint32", default: 1 },
    collidesWith: { type: "uint32", default: 0xffffffff },
    kinematic: "boolean",
    gravity: { type: "float32", default: 1 },
  });

  const joints = ctx.defineComponent("joint", {
    to: "string",
    px: "float32",
    py: "float32",
    pz: "float32",
    tx: "float32",
    ty: "float32",
    tz: "float32",
    swing: "float32",
    twist: "float32",
    rx: "float32",
    ry: "float32",
    rz: "float32",
    rw: "float32",
  });

  const motions = ctx.defineComponent(
    "motion",
    { vx: "float32", vy: "float32", vz: "float32", wx: "float32", wy: "float32", wz: "float32", fly: { type: "float32", default: -1 }, fvx: "float32", fvy: "float32", fvz: "float32", air: "float32", lift: "float32", wantJump: "float32" },
    // Ne sert qu'à prédire les corps proches (client.ts : NEAR_OUT = 6 m) : inutile de l'envoyer plus loin.
    { ephemeral: true, portee: 12 },
  );

  interface Sim extends Flight {
    node: TransformNode;
    body: PhysicsBody;
    key: string;
    /** Champs du composant `body` qui ont servi à créer le corps. */
    spec: BodySpec;
    last: { x: number; y: number; z: number };
    /** Pour un corps cinématique : transform au tick précédent (interpolé pendant les sous-pas). */
    from?: { p: Vector3; q: Quaternion };
    /** Lancer demandé, appliqué au prochain tick (après une éventuelle téléportation). */
    launch?: Vector3;
    /** Facteur de pesanteur appliqué (voir `body.gravity`). */
    gravity?: number;
    /** Corps dynamique (le type de mouvement ne change pas : le demander à Havok coûte cher). */
    dynamic: boolean;
    /** Pas consécutifs presque immobile (voir CALME_TICKS). */
    calme: number;
  }
  const sims = new Map<string, Sim>();

  /** Articulations créées, rangées par entité porteuse du composant `joint`. */
  interface JointSim {
    constraint: Physics6DoFConstraint;
    self: PhysicsBody;
    to: PhysicsBody;
    key: string;
  }
  const jointSims = new Map<string, JointSim>();

  function destroyJoint(id: string) {
    const js = jointSims.get(id);
    if (!js) return;
    js.constraint.dispose();
    jointSims.delete(id);
  }

  function createJoint(id: string, j: Parameters<typeof jointKey>[0]) {
    const self = sims.get(id);
    const to = sims.get(j.to);
    if (!self || !to || id === j.to) return;
    // Pose de repos pas encore fixée : celle de maintenant, écrite dans le composant pour les clients.
    if (!hasRest(j)) Object.assign(j, restOf(self.node, to.node));
    jointSims.set(id, { constraint: makeJoint(scene, self, to, j), self: self.body, to: to.body, key: jointKey(j) });
  }

  function destroy(id: string) {
    const s = sims.get(id);
    if (!s) return;
    // D'abord les articulations qui tiennent à ce corps.
    for (const [jid, js] of jointSims) if (js.self === s.body || js.to === s.body) destroyJoint(jid);
    s.body.shape?.dispose();
    s.body.dispose();
    s.node.dispose();
    sims.delete(id);
  }

  const tmpVel = new Vector3();
  /** L'entité et toutes celles qui lui sont reliées par des articulations (`joint`), de proche en proche. */
  function connected(id: string): Set<string> {
    const seen = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [a, j] of joints.entries()) {
        if (seen.has(a) !== seen.has(j.to)) {
          seen.add(a).add(j.to);
          grew = true;
        }
      }
    }
    return seen;
  }
  ctx.on("physics:impulse", ({ id, x, y, z }) => {
    const s = sims.get(id);
    if (!s?.dynamic) return;
    s.calme = 0;
    s.body.applyImpulse(new Vector3(x, y, z), s.node.position);
    s.body.getLinearVelocityToRef(tmpVel);
    fly(s, tmpVel, s.node.position);
  });
  ctx.on("physics:launch", ({ id, x, y, z }) => {
    const s = sims.get(id);
    if (s?.dynamic) s.launch = new Vector3(x, y, z);
  });

  // Sols (terrains, maillages) : des corps immobiles sans entité (rien à synchroniser, chaque côté a les siens).
  const sols: Sols = new Map();
  ctx.on("physics:terrain", (terrain) => poserSol(scene, sols, { terrain }));
  ctx.on("physics:maillage", (maillage) => poserSol(scene, sols, { maillage }));

  ctx.on("physics:raycast", (q) => {
    raycast(physics as never, (body) => {
      for (const [id, s] of sims) if (s.body === body) return id;
      return "";
    }, q);
  });

  // Les véhicules des autres plugins (voir `physics:conducteur`).
  const conducteurs: Conducteur[] = [];
  ctx.on("physics:conducteur", ({ conduire }) => void conducteurs.push(conduire));
  const conduite = { id: "", dt: 0, saut: false } as Conduite;

  ctx.on("tick", ({ dt }) => {
    const transforms = ctx.component("transform")!;
    const moves = ctx.component("move");

    // 1. Créer / recréer / supprimer les corps selon les composants.
    for (const id of sims.keys()) if (!bodies.has(id) || !transforms.has(id)) destroy(id);
    for (const [id, b] of bodies.entries()) {
      const t = transforms.get(id);
      if (!t) continue;
      const existing = sims.get(id);
      // Comparer champ à champ : fabriquer la clé de 1 500 corps à chaque pas coûtait cher.
      if (existing && sameBody(existing.spec, b)) continue;
      if (existing && existing.key === bodyKey(b)) {
        existing.spec = copyBody(b);
        continue;
      }
      destroy(id);
      const node = new TransformNode(`body-${id}`, scene);
      node.position.set(t.x, t.y, t.z);
      // Composantes arrondies (transform quantifié) : Havok veut un quaternion unitaire.
      node.rotationQuaternion = new Quaternion(t.qx, t.qy, t.qz, t.qw).normalize();
      const motion = b.mass > 0 ? PhysicsMotionType.DYNAMIC : isKinematic(b) ? PhysicsMotionType.ANIMATED : PhysicsMotionType.STATIC;
      const body = new PhysicsBody(node, motion, false, scene);
      body.shape = makeShape(b, scene);
      if (b.mass > 0) body.setMassProperties({ mass: b.mass, ...(b.lockRotation ? { inertia: Vector3.Zero() } : {}) });
      // Un corps fixe ne bouge pas dans Havok : inutile que Babylon relise sa position après
      // chaque sous-pas (le décor, l'immense majorité des corps). Téléporté, il suit son nœud.
      body.disableSync = motion === PhysicsMotionType.STATIC;
      const sim: Sim = { node, body, key: bodyKey(b), spec: copyBody(b), last: { x: t.x, y: t.y, z: t.z }, dynamic: motion === PhysicsMotionType.DYNAMIC, calme: 0 };
      if (motion === PhysicsMotionType.ANIMATED) {
        body.setPrestepType(PhysicsPrestepType.ACTION);
        body.disablePreStep = false;
        sim.from = { p: node.position.clone(), q: node.rotationQuaternion!.clone() };
      }
      sims.set(id, sim);
    }

    // 1 bis. Articulations : à (re)créer quand le composant ou l'un des deux corps change.
    for (const [id, js] of jointSims) {
      const j = joints.get(id);
      if (!j || jointKey(j) !== js.key || sims.get(id)?.body !== js.self || sims.get(j.to)?.body !== js.to) destroyJoint(id);
    }
    for (const [id, j] of joints.entries()) if (!jointSims.has(id)) createJoint(id, j);

    // 2. Téléportations (un autre plugin a modifié le transform) et pilotage.
    const vel = new Vector3();
    const up = new Vector3();
    for (const [id, s] of sims) {
      if (s.from) continue; // cinématique : voir l'étape 3
      const t = transforms.get(id)!;
      if (s.dynamic) applyGravity(s, bodies.get(id)!.gravity);
      const moved = Math.abs(t.x - s.last.x) + Math.abs(t.y - s.last.y) + Math.abs(t.z - s.last.z) > EPSILON;
      s.body.disablePreStep = !moved;
      if (moved) {
        s.node.position.set(t.x, t.y, t.z);
        s.node.rotationQuaternion!.set(t.qx, t.qy, t.qz, t.qw).normalize();
        s.body.setLinearVelocity(Vector3.Zero());
        s.body.setAngularVelocity(Vector3.Zero());
        s.calme = 0;
      }
      if (s.launch) {
        // Tout ce qui y est attaché (articulations) part avec : un pantin se lance d'un bloc.
        for (const other of connected(id)) sims.get(other)?.body.setLinearVelocity(s.launch);
        fly(s, s.launch, s.node.position);
        s.launch = undefined;
      }
      const m = moves?.get(id);
      if (m && s.dynamic && conducteurs.length > 0) {
        conduite.id = id;
        conduite.body = s.body;
        conduite.dt = dt;
        conduite.saut = m.jump;
        if (conduit(conducteurs, conduite, s)) {
          m.jump = false;
          continue;
        }
      }
      if (m && s.dynamic) {
        const group: PhysicsBody[] = [];
        for (const other of connected(id)) {
          const o = sims.get(other);
          if (o?.dynamic) group.push(o.body);
        }
        pilot(s.body, m, m.jump, s, dt, vel, group);
        m.jump = false;
        // Parachute : ce qui est attaché descend aussi doucement (sinon le pantin tire vers le bas).
        if (m.fall > 0) {
          for (const other of connected(id)) {
            const o = sims.get(other);
            if (other === id || !o?.dynamic) continue;
            o.body.getLinearVelocityToRef(vel);
            brake(vel, m.fall, dt, hautDe(o.body, up));
            o.body.setLinearVelocity(vel);
          }
        }
      }
    }

    // 3. Simulation. Les corps cinématiques vont de leur ancien transform au nouveau,
    //    un morceau à chaque sous-pas : ils ont ainsi une vitesse (ils portent et poussent).
    const target = new Vector3();
    const targetQ = new Quaternion();
    for (let i = 0; i < SUB_STEPS; i++) {
      const k = (i + 1) / SUB_STEPS;
      for (const [id, s] of sims) {
        if (!s.from) continue;
        const t = transforms.get(id)!;
        target.set(t.x, t.y, t.z);
        targetQ.set(t.qx, t.qy, t.qz, t.qw).normalize();
        Vector3.LerpToRef(s.from.p, target, k, s.node.position);
        Quaternion.SlerpToRef(s.from.q, targetQ, k, s.node.rotationQuaternion!);
      }
      for (const s of sims.values()) if (s.dynamic) gravite(s, dt / SUB_STEPS);
      physics._step(dt / SUB_STEPS);
    }
    for (const [id, s] of sims) {
      if (!s.from) continue;
      const t = transforms.get(id)!;
      s.from.p.set(t.x, t.y, t.z);
      s.from.q.set(t.qx, t.qy, t.qz, t.qw).normalize();
    }

    // 4. Résultat -> transform (synchronisé vers les clients).
    for (const [id, s] of sims) {
      if (!s.dynamic) continue;
      const t = transforms.get(id)!;
      const p = s.node.position;
      const r = s.node.rotationQuaternion!;
      // q et -q sont la même rotation : on garde le signe du pas précédent, sinon les
      // clients, qui interpolent composante par composante, passeraient par zéro.
      const sign = r.x * t.qx + r.y * t.qy + r.z * t.qz + r.w * t.qw < 0 ? -1 : 1;
      t.x = p.x;
      t.y = p.y;
      t.z = p.z;
      t.qx = sign * r.x;
      t.qy = sign * r.y;
      t.qz = sign * r.z;
      t.qw = sign * r.w;
      s.last = { x: t.x, y: t.y, z: t.z };
    }

    // 5. Mouvement des corps des joueurs (et de leurs articulés) : de quoi les prédire côté client.
    const players = ctx.component("player")!;
    const predicted = new Set<string>();
    if (moves) for (const [id] of moves.entries()) if (players.has(id) && sims.has(id)) for (const o of connected(id)) predicted.add(o);
    for (const [id] of motions.entries()) if (!predicted.has(id)) motions.remove(id);
    for (const id of predicted) {
      const s = sims.get(id);
      if (!s?.dynamic) continue;
      const mo = motions.get(id) ?? motions.add(id);
      s.body.getLinearVelocityToRef(vel);
      mo.vx = vel.x;
      mo.vy = vel.y;
      mo.vz = vel.z;
      s.body.getAngularVelocityToRef(vel);
      mo.wx = vel.x;
      mo.wy = vel.y;
      mo.wz = vel.z;
      mo.fly = s.flying ?? -1;
      mo.fvx = s.flyVel?.x ?? 0;
      mo.fvy = s.flyVel?.y ?? 0;
      mo.fvz = s.flyVel?.z ?? 0;
      mo.air = s.air ?? 0;
      mo.lift = s.lift ?? 0;
      mo.wantJump = s.wantJump ?? 0;
    }

    // 6. Sommeil des objets presque immobiles (pas les joueurs, leurs pantins, ni ce qui est piloté).
    for (const [id, s] of sims) {
      if (!s.dynamic || predicted.has(id) || moves?.has(id) || s.flying !== undefined) continue;
      const etat = hk.HP_Body_GetActivationState(hpId(s.body))[1];
      if (etat === hk.ActivationState.INACTIVE) {
        s.calme = 0;
        continue;
      }
      s.body.getLinearVelocityToRef(vel);
      const lent = vel.lengthSquared() < CALME_VITESSE * CALME_VITESSE;
      s.body.getAngularVelocityToRef(vel);
      if (lent && vel.lengthSquared() < CALME_ROTATION * CALME_ROTATION) s.calme++;
      else s.calme = 0;
      if (s.calme >= CALME_TICKS) {
        s.body.setLinearVelocity(Vector3.Zero());
        s.body.setAngularVelocity(Vector3.Zero());
        hk.HP_Body_SetActivationState(hpId(s.body), hk.ActivationState.INACTIVE);
        s.calme = 0;
      }
    }
  });
}

