/**
 * Physique autoritaire : Havok tourne sur le serveur, les clients ne font
 * qu'afficher les `transform` (lissés par le plugin render).
 *
 * Pour qu'une entité soit simulée : lui donner `transform` + `body`.
 * Pour la téléporter : modifier son `transform`, ce plugin le détecte.
 * Pour la pousser : ctx.emit("physics:impulse", { id, x, y, z }).
 * Les entités qui ont le composant `move` (plugin movement) sont pilotées
 * en vitesse horizontale ; `move.jump` les fait sauter si elles touchent le sol.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  FreeCamera,
  HavokPlugin,
  NullEngine,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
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
  });

  interface Sim {
    node: TransformNode;
    body: PhysicsBody;
    key: string;
    last: { x: number; y: number; z: number };
  }
  const sims = new Map<string, Sim>();
  const keyOf = (b: { shape: string; sx: number; sy: number; sz: number; mass: number; lockRotation: boolean }) =>
    `${b.shape}|${b.sx}|${b.sy}|${b.sz}|${b.mass}|${b.lockRotation}`;

  function destroy(id: string) {
    const s = sims.get(id);
    if (!s) return;
    s.body.shape?.dispose();
    s.body.dispose();
    s.node.dispose();
    sims.delete(id);
  }

  ctx.on("physics:impulse", ({ id, x, y, z }) => {
    const s = sims.get(id);
    if (s) s.body.applyImpulse(new Vector3(x, y, z), s.node.position);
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
      const body = new PhysicsBody(node, b.mass > 0 ? PhysicsMotionType.DYNAMIC : PhysicsMotionType.STATIC, false, scene);
      body.shape =
        b.shape === "sphere"
          ? new PhysicsShapeSphere(Vector3.Zero(), b.sx / 2, scene)
          : new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(b.sx, b.sy, b.sz), scene);
      body.shape.material = { friction: b.friction, restitution: b.restitution };
      if (b.mass > 0) body.setMassProperties({ mass: b.mass, ...(b.lockRotation ? { inertia: Vector3.Zero() } : {}) });
      sims.set(id, { node, body, key: keyOf(b), last: { x: t.x, y: t.y, z: t.z } });
    }

    // 2. Téléportations (un autre plugin a modifié le transform) et pilotage.
    const vel = new Vector3();
    for (const [id, s] of sims) {
      const t = transforms.get(id)!;
      const moved = Math.abs(t.x - s.last.x) + Math.abs(t.y - s.last.y) + Math.abs(t.z - s.last.z) > EPSILON;
      s.body.disablePreStep = !moved;
      if (moved) {
        s.node.position.set(t.x, t.y, t.z);
        s.body.setLinearVelocity(Vector3.Zero());
      }
      const m = moves?.get(id);
      if (m && s.body.getMotionType() === PhysicsMotionType.DYNAMIC) {
        s.body.getLinearVelocityToRef(vel);
        const grounded = Math.abs(vel.y) < 0.05;
        vel.x = m.x * m.speed;
        vel.z = m.z * m.speed;
        if (m.jump && grounded) vel.y = m.jumpSpeed;
        m.jump = false;
        s.body.setLinearVelocity(vel);
      }
    }

    // 3. Simulation.
    for (let i = 0; i < SUB_STEPS; i++) physics._step(dt / SUB_STEPS);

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
