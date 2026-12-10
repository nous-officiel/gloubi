import { FreeCamera, HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, PhysicsShapeBox, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capsuleSize, HEAD, LIMB_LAYER, PARTS, pivotIn, placeAround, restPoses, SCALE, UPSIDE_DOWN } from "../peeps/rig.js";
import { type Flight, gravite, makeJoint, makeShape, monde, pilot, SANS_PESANTEUR, SUB_STEPS } from "./sim.js";

const BODY = { shape: "sphere", sx: 1, sy: 1, sz: 1, mass: 1, friction: 0.5, restitution: 0, lockRotation: false, layers: 1, collidesWith: 0xffffffff, kinematic: false, gravity: 1 };
const DT = 1 / 30;
const JUMP_SPEED = 6.5; // défaut de move.jumpSpeed (plugin movement)

let havok: unknown;
// Un grand sol plat : pesanteur vers -Y, comme dans un monde plat.
const DU_JEU = monde.planete;
beforeAll(() => void (monde.planete = null));
afterAll(() => void (monde.planete = DU_JEU));
beforeAll(async () => {
  const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
  havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
});

/** Un peep complet (tête + pantin, comme le plugin peeps) posé sur un grand sol plat. */
function world() {
  const scene = new Scene(new NullEngine());
  new FreeCamera("c", Vector3.Zero(), scene);
  scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok)); // pesanteur : `gravite`, comme dans le jeu
  const physics = scene.getPhysicsEngine()! as unknown as { _step(dt: number): void };
  const ground = new TransformNode("sol", scene);
  ground.position.set(0, -0.5, 0);
  new PhysicsBody(ground, PhysicsMotionType.STATIC, false, scene).shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(400, 1, 400), scene);
  const rest = restPoses();
  const poses = placeAround(new Vector3(0, 1, 0), UPSIDE_DOWN, rest);
  const make = (name: string, b: typeof BODY) => {
    const node = new TransformNode(name, scene);
    node.position.copyFrom(poses.get(name)!.pos);
    node.rotationQuaternion = poses.get(name)!.rot.clone();
    const body = new PhysicsBody(node, PhysicsMotionType.DYNAMIC, false, scene);
    body.shape = makeShape(b as never, scene);
    body.setMassProperties({ mass: b.mass });
    return { node, body };
  };
  const head = make("head", { ...BODY, sx: 2 * HEAD.radius * SCALE, friction: 1, restitution: 0.2 });
  const parts = new Map([["head", head]]);
  for (const p of PARTS) {
    const size = capsuleSize(p);
    const e = make(p.name, { ...BODY, shape: "capsule", sx: size.diameter, sy: size.length, mass: p.mass, friction: 0.8, restitution: 0.1, layers: LIMB_LAYER, collidesWith: ~LIMB_LAYER >>> 0 });
    parts.set(p.name, e);
    const own = pivotIn(rest.get(p.name)!, p.pivot);
    const parent = pivotIn(rest.get(p.parent)!, p.pivot);
    makeJoint(scene, e, parts.get(p.parent)!, { to: "", px: own.x, py: own.y, pz: own.z, tx: parent.x, ty: parent.y, tz: parent.z, swing: p.swing, twist: p.twist, rx: 0, ry: 0, rz: 0, rw: 0 });
  }
  const group = [...parts.values()].map((p) => p.body);
  const flight: Flight = {};
  const vel = new Vector3();
  /** Joue `n` pas (direction z), en appuyant sur saut aux pas listés ; renvoie la hauteur max gagnée. */
  const run = (n: number, z: number, jumps: number[] = []) => {
    const y0 = head.node.position.y;
    let top = y0;
    for (let i = 0; i < n; i++) {
      pilot(head.body, { x: 0, z, speed: 5, jumpSpeed: JUMP_SPEED }, jumps.includes(i), flight, DT, vel, group);
      for (let s = 0; s < SUB_STEPS; s++) {
        for (const body of group) gravite({ body }, DT / SUB_STEPS);
        physics._step(DT / SUB_STEPS);
      }
      top = Math.max(top, head.node.position.y);
    }
    return top - y0;
  };
  run(60, 0); // le pantin se pose
  return { run, head };
}

describe("le saut d'un peep", () => {
  it("lève tout le pantin bien au-dessus du sol, sur place comme en roulant", () => {
    const w = world();
    expect(w.run(60, 0, [0])).toBeGreaterThan(1.7);
    w.run(30, 1);
    expect(w.run(60, 1, [0])).toBeGreaterThan(1.7);
  });

  it("répond à chaque appui une fois retombé, même en roulant", () => {
    const w = world();
    w.run(30, 1);
    for (let k = 0; k < 5; k++) expect(w.run(45, 1, [0]), `saut ${k + 1}`).toBeGreaterThan(1.5);
  });

  it("pas de second saut en l'air, mais un appui juste avant d'atterrir est gardé", () => {
    const w = world();
    // Second appui au sommet : rien de plus.
    expect(w.run(60, 0, [0, 18])).toBeLessThan(2.6);
    // Saute, puis appuie à nouveau pendant la descente, juste au-dessus du sol (< 0,15 s avant
    // d'atterrir) : le saut part dès l'atterrissage.
    const y0 = w.head.node.position.y;
    w.run(1, 0, [0]);
    let i = 0;
    while ((w.head.body.getLinearVelocity().y > 0 || w.head.node.position.y > y0 + 0.4) && i++ < 90) w.run(1, 0);
    expect(w.head.node.position.y).toBeGreaterThan(y0 + 0.05); // encore en l'air
    expect(w.run(60, 0, [0])).toBeGreaterThan(1.2);
  });
});
