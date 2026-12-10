import { HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, PhysicsShapeBox, PhysicsShapeSphere, Quaternion, Scene, TransformNode, FreeCamera, Vector3 } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { gravite, monde, pilot, SANS_PESANTEUR, SUB_STEPS } from "../physics/sim.js";
import { arbres, grille, hauteur, LIEUX, MER, N, solMonde } from "./terrain.js";

describe("l'île", () => {
  it("est la même à chaque calcul (serveur et client voient la même île)", () => {
    const a = grille();
    const b = grille();
    expect(a.length).toBe(N * N);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
  });

  it("a une côte, une montagne, et l'archipel au-dessus de la terre ferme", () => {
    const g = grille();
    let terre = 0;
    let max = -Infinity;
    for (const h of g) {
      if (h > 0) terre++;
      max = Math.max(max, h);
    }
    expect(terre / g.length).toBeGreaterThan(0.2);
    expect(terre / g.length).toBeLessThan(0.6);
    expect(max).toBeGreaterThan(40);
    // On tombe de la Place (rayon 24) : on atterrit sur la terre, pas dans la mer.
    for (const [x, z] of [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24]] as const) expect(hauteur(x, z)).toBeGreaterThan(2);
    expect(solMonde(0, 0, g)).toBeLessThan(-100);
    expect(solMonde(0, 0, g)).toBeGreaterThan(MER);
  });

  it("pose ses lieux sur la terre ferme, sans qu'ils se chevauchent ni que des arbres y poussent", () => {
    for (const l of LIEUX) {
      expect(l.sol, l.nom).toBeGreaterThan(2);
      for (const m of LIEUX) if (m !== l) expect(Math.hypot(l.x - m.x, l.z - m.z), `${l.nom} / ${m.nom}`).toBeGreaterThan(l.r + m.r);
    }
    expect(LIEUX.filter((l) => l.sorte === "cabane").length).toBeGreaterThanOrEqual(5);
    for (const a of arbres()) for (const l of LIEUX) expect(Math.hypot(a.x - l.x, a.z - l.z)).toBeGreaterThan(l.r);
  });

  it("ses escaliers (marches de 25 cm) se montent en marchant", async () => {
    const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
    const havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
    const scene = new Scene(new NullEngine());
    new FreeCamera("c", Vector3.Zero(), scene);
    scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok));
    const physics = scene.getPhysicsEngine()!;
    const bloc = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const n = new TransformNode("b", scene);
      n.position.set(x, y, z);
      new PhysicsBody(n, PhysicsMotionType.STATIC, false, scene).shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(sx, sy, sz), scene);
    };
    bloc(0, -0.5, 0, 40, 1, 40);
    for (let i = 0; i < 12; i++) bloc(0, (i + 1) * 0.25 - 0.125, 3 + i * 0.32, 1.6, 0.25, 0.34);
    bloc(0, 3 - 0.1, 3 + 12 * 0.32 + 1.5, 3, 0.2, 3);
    const tete = new TransformNode("t", scene);
    tete.position.set(0, 0.5, 0);
    const corps = new PhysicsBody(tete, PhysicsMotionType.DYNAMIC, false, scene);
    corps.shape = new PhysicsShapeSphere(Vector3.Zero(), 0.5, scene);
    corps.shape.material = { friction: 0.2 };
    corps.setMassProperties({ mass: 1, inertia: Vector3.Zero() });
    const vel = new Vector3();
    const vol = {};
    const duJeu = monde.planete;
    monde.planete = null; // des blocs plats : pesanteur vers -Y
    for (let i = 0; i < 30 * 6 && tete.position.z < 9.5; i++) {
      pilot(corps, { x: 0, z: 1, speed: 5, jumpSpeed: 6 }, false, vol, 1 / 30, vel);
      for (let s = 0; s < SUB_STEPS; s++) {
        gravite({ body: corps }, 1 / 30 / SUB_STEPS);
        (physics as unknown as { _step(dt: number): void })._step(1 / 30 / SUB_STEPS);
      }
    }
    monde.planete = duJeu;
    expect(tete.position.y).toBeGreaterThan(3);
  });
});

