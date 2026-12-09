/**
 * Physique autoritaire : Havok tourne sur le serveur, les clients ne font
 * qu'afficher les `transform` (lissés par le plugin render).
 *
 * Pour qu'une entité soit simulée : lui donner `transform` + `body`.
 * Pour la téléporter : modifier son `transform`, ce plugin le détecte.
 * Pour la pousser : ctx.emit("physics:impulse", { id, x, y, z }).
 * Pour la lancer (vitesse imposée) : ctx.emit("physics:launch", { id, x, y, z }).
 * Pour la faire bouger soi-même (plateforme) : `kinematic: true`, puis modifier
 * son transform à chaque tick ; elle pousse et porte ce qu'elle touche.
 * Les entités qui ont le composant `move` (plugin movement) sont pilotées
 * en vitesse horizontale ; `move.jump` les fait sauter si elles touchent le sol.
 * Après un lancer ou une impulsion horizontale, elles volent librement jusqu'au sol.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  FreeCamera,
  HavokPlugin,
  NullEngine,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsPrestepType,
  PhysicsShapeBox,
  PhysicsShapeCylinder,
  PhysicsShapeSphere,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import type { ServerContext } from "@gloubi/server/context";
import "./types.js";

const SUB_STEPS = 2;
const EPSILON = 1e-3;
/** Vol libre minimum après un lancer, avant de pouvoir « retoucher le sol » (s). */
const MIN_FLIGHT = 0.25;

export default async function setup(ctx: ServerContext) {
  // En Node, le module WASM ne peut pas être téléchargé : on lui donne le fichier.
  const wasmPath = fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok")));
  const wasm = await readFile(wasmPath);
  const havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });

  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera("unused", Vector3.Zero(), scene);
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(false, havok));
  const physics = scene.getPhysicsEngine()!;

  const bodies = ctx.defineComponent("body", {
    shape: { type: "string", default: "box" },
    sx: { type: "float32", default: 1 },
    sy: { type: "float32", default: 1 },
    sz: { type: "float32", default: 1 },
    mass: { type: "float32", default: 1 },
    friction: { type: "float32", default: 0.6 },
    restitution: { type: "float32", default: 0.1 },
    lockRotation: "boolean",
    kinematic: "boolean",
  });

  interface Sim {
    node: TransformNode;
    body: PhysicsBody;
    key: string;
    last: { x: number; y: number; z: number };
    /** Pour un corps cinématique : transform au tick précédent (interpolé pendant les sous-pas). */
    from?: { p: Vector3; q: Quaternion };
    /** Secondes de vol libre écoulées (piloté par `move` seulement quand undefined). */
    flying?: number;
    /** Lancer demandé, appliqué au prochain tick (après une éventuelle téléportation). */
    launch?: Vector3;
  }
  const sims = new Map<string, Sim>();
  const keyOf = (b: { shape: string; sx: number; sy: number; sz: number; mass: number; lockRotation: boolean; kinematic: boolean }) =>
    `${b.shape}|${b.sx}|${b.sy}|${b.sz}|${b.mass}|${b.lockRotation}|${b.kinematic}`;
  const isKinematic = (b: { mass: number; kinematic: boolean }) => b.kinematic && b.mass <= 0;

  function destroy(id: string) {
    const s = sims.get(id);
    if (!s) return;
    s.body.shape?.dispose();
    s.body.dispose();
    s.node.dispose();
    sims.delete(id);
  }

  const fly = (s: Sim, horizontal: number) => {
    if (horizontal > 0.5) s.flying = 0;
  };
  ctx.on("physics:impulse", ({ id, x, y, z }) => {
    const s = sims.get(id);
    if (!s || s.body.getMotionType() !== PhysicsMotionType.DYNAMIC) return;
    s.body.applyImpulse(new Vector3(x, y, z), s.node.position);
    fly(s, Math.hypot(x, z) / Math.max(bodies.get(id)?.mass ?? 1, 0.01));
  });
  ctx.on("physics:launch", ({ id, x, y, z }) => {
    const s = sims.get(id);
    if (s && s.body.getMotionType() === PhysicsMotionType.DYNAMIC) s.launch = new Vector3(x, y, z);
  });

  ctx.on("tick", ({ dt }) => {
    const transforms = ctx.component("transform")!;
    const moves = ctx.component("move");

    // 1. Créer / recréer / supprimer les corps selon les composants.
    for (const id of sims.keys()) if (!bodies.has(id) || !transforms.has(id)) destroy(id);
    for (const [id, b] of bodies.entries()) {
      const t = transforms.get(id);
      if (!t) continue;
      const existing = sims.get(id);
      if (existing && existing.key === keyOf(b)) continue;
      destroy(id);
      const node = new TransformNode(`body-${id}`, scene);
      node.position.set(t.x, t.y, t.z);
      node.rotationQuaternion = new Quaternion(t.qx, t.qy, t.qz, t.qw);
      const motion = b.mass > 0 ? PhysicsMotionType.DYNAMIC : isKinematic(b) ? PhysicsMotionType.ANIMATED : PhysicsMotionType.STATIC;
      const body = new PhysicsBody(node, motion, false, scene);
      body.shape =
        b.shape === "sphere"
          ? new PhysicsShapeSphere(Vector3.Zero(), b.sx / 2, scene)
          : b.shape === "cylinder"
            ? new PhysicsShapeCylinder(new Vector3(0, -b.sy / 2, 0), new Vector3(0, b.sy / 2, 0), b.sx / 2, scene)
            : new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(b.sx, b.sy, b.sz), scene);
      body.shape.material = { friction: b.friction, restitution: b.restitution };
      if (b.mass > 0) body.setMassProperties({ mass: b.mass, ...(b.lockRotation ? { inertia: Vector3.Zero() } : {}) });
      const sim: Sim = { node, body, key: keyOf(b), last: { x: t.x, y: t.y, z: t.z } };
      if (motion === PhysicsMotionType.ANIMATED) {
        body.setPrestepType(PhysicsPrestepType.ACTION);
        body.disablePreStep = false;
        sim.from = { p: node.position.clone(), q: node.rotationQuaternion!.clone() };
      }
      sims.set(id, sim);
    }

    // 2. Téléportations (un autre plugin a modifié le transform) et pilotage.
    const vel = new Vector3();
    for (const [id, s] of sims) {
      const t = transforms.get(id)!;
      if (s.from) continue; // cinématique : voir l'étape 3
      const moved = Math.abs(t.x - s.last.x) + Math.abs(t.y - s.last.y) + Math.abs(t.z - s.last.z) > EPSILON;
      s.body.disablePreStep = !moved;
      if (moved) {
        s.node.position.set(t.x, t.y, t.z);
        s.body.setLinearVelocity(Vector3.Zero());
      }
      if (s.launch) {
        s.body.setLinearVelocity(s.launch);
        fly(s, Math.hypot(s.launch.x, s.launch.z));
        s.launch = undefined;
      }
      const m = moves?.get(id);
      if (m && s.body.getMotionType() === PhysicsMotionType.DYNAMIC) {
        s.body.getLinearVelocityToRef(vel);
        const grounded = Math.abs(vel.y) < 0.05;
        if (s.flying !== undefined) {
          // Lancé : la trajectoire n'appartient plus au joueur jusqu'à l'atterrissage.
          s.flying += dt;
          m.jump = false;
          if (s.flying < MIN_FLIGHT || !grounded) continue;
          s.flying = undefined;
        }
        vel.x = m.x * m.speed;
        vel.z = m.z * m.speed;
        if (m.jump && grounded) vel.y = m.jumpSpeed;
        m.jump = false;
        s.body.setLinearVelocity(vel);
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
        targetQ.set(t.qx, t.qy, t.qz, t.qw);
        Vector3.LerpToRef(s.from.p, target, k, s.node.position);
        Quaternion.SlerpToRef(s.from.q, targetQ, k, s.node.rotationQuaternion!);
      }
      physics._step(dt / SUB_STEPS);
    }
    for (const [id, s] of sims) {
      if (!s.from) continue;
      const t = transforms.get(id)!;
      s.from.p.set(t.x, t.y, t.z);
      s.from.q.set(t.qx, t.qy, t.qz, t.qw);
    }

    // 4. Résultat -> transform (synchronisé vers les clients).
    for (const [id, s] of sims) {
      if (s.body.getMotionType() !== PhysicsMotionType.DYNAMIC) continue;
      const t = transforms.get(id)!;
      const p = s.node.position;
      const r = s.node.rotationQuaternion!;
      t.x = p.x;
      t.y = p.y;
      t.z = p.z;
      t.qx = r.x;
      t.qy = r.y;
      t.qz = r.z;
      t.qw = r.w;
      s.last = { x: t.x, y: t.y, z: t.z };
    }
  });
}
