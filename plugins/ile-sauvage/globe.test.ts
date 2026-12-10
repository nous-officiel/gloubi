import { FreeCamera, HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, PhysicsShapeSphere, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { altitude, surPlanete } from "../physics/planete.js";
import { gravite, monde, pilot, poserSol, SANS_PESANTEUR, type Sols, SUB_STEPS } from "../physics/sim.js";
import { altitudeSol, direction, FIN, GLOBE, GROSSIER, maillageFace, morceau, morceaux, versCarte } from "./globe.js";
import { hauteur, LIEUX } from "./terrain.js";

describe("le globe", () => {
  it("la carte de l'île tombe au bon endroit : au pôle nord, et à hypot(x, z) m de lui le long du sol", () => {
    const pc = { x: 0, z: 0, t: 0 };
    versCarte({ x: 0, y: 1, z: 0 }, pc);
    expect(pc.x).toBe(0);
    expect(pc.z).toBe(0);
    for (const l of LIEUX) {
      const p = surPlanete(l.x, -150, l.z, { x: 0, y: 0, z: 0 }, GLOBE);
      const d = { x: p.x - GLOBE.x, y: p.y - GLOBE.y, z: p.z - GLOBE.z };
      const n = Math.hypot(d.x, d.y, d.z);
      versCarte({ x: d.x / n, y: d.y / n, z: d.z / n }, pc);
      expect(pc.x).toBeCloseTo(l.x, 6);
      expect(pc.z).toBeCloseTo(l.z, 6);
    }
  });

  it("les faces se touchent sans couture, et les triangles regardent dehors", () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    // Le bord s = 1 de la face 0 (+x) est le bord s = -1 de la face 5 (-z)… on vérifie que chaque
    // sommet de bord de chaque face se retrouve sur le bord d'une autre.
    for (let f = 0; f < 6; f++) {
      for (const t of [-1, -0.5, 0, 0.375, 1]) {
        direction(f, 1, t, a);
        let trouve = false;
        for (let g = 0; g < 6 && !trouve; g++) {
          if (g === f) continue;
          for (const [s2, t2] of [[-1, NaN], [1, NaN], [NaN, -1], [NaN, 1]] as const) {
            for (let k = -1; k <= 1.0001 && !trouve; k += 1 / 64) {
              direction(g, Number.isNaN(s2) ? k : s2, Number.isNaN(t2) ? k : t2, b);
              if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-9) trouve = true;
            }
          }
        }
        expect(trouve, `face ${f}, t ${t}`).toBe(true);
      }
    }
    for (let f = 0; f < 6; f++) {
      const m = morceau(f, 3, 5, GROSSIER);
      const p = m.positions;
      const [i0, i1, i2] = [m.indices[0]!, m.indices[1]!, m.indices[2]!];
      const e1 = new Vector3(p[i1 * 3]! - p[i0 * 3]!, p[i1 * 3 + 1]! - p[i0 * 3 + 1]!, p[i1 * 3 + 2]! - p[i0 * 3 + 2]!);
      const e2 = new Vector3(p[i2 * 3]! - p[i0 * 3]!, p[i2 * 3 + 1]! - p[i0 * 3 + 1]!, p[i2 * 3 + 2]! - p[i0 * 3 + 2]!);
      const dehors = new Vector3(p[i0 * 3]! - GLOBE.x, p[i0 * 3 + 1]! - GLOBE.y, p[i0 * 3 + 2]! - GLOBE.z);
      // Comme le terrain plat d'avant (dessus visible) : produit (e1 × e2) vers l'intérieur.
      expect(Vector3.Dot(Vector3.Cross(e1, e2), dehors), `face ${f}`).toBeLessThan(0);
    }
  });

  it("l'île est fine, les grands fonds grossiers ; le relief suit terrain.ts", () => {
    const ms = morceaux();
    expect(ms.length).toBe(6 * 64);
    const fins = ms.filter((m) => m.n === FIN).length;
    expect(fins).toBeGreaterThan(10);
    expect(fins).toBeLessThan(ms.length / 2);
    const total = ms.reduce((s, m) => s + m.indices.length / 3, 0);
    expect(total).toBeLessThan(400_000);
    // Au pôle (sous l'archipel) : la hauteur de la carte.
    const pc = { x: 0, z: 0, t: 0 };
    versCarte({ x: 0, y: 1, z: 0 }, pc);
    expect(altitudeSol(pc.x, pc.z, pc.t)).toBeCloseTo(hauteur(0, 0), 9);
    // Au pôle sud : un fond uni.
    expect(altitudeSol(0, 0, Math.PI)).toBeCloseTo(-24, 9);
    const f = maillageFace(ms, 2);
    expect(f.indices.length % 3).toBe(0);
    expect(f.indices.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(f.positions.length / 3);
  });

  it("on tient debout sur l'île enroulée, au village comme à la côte, et on y marche", async () => {
    const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
    const havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
    const scene = new Scene(new NullEngine());
    new FreeCamera("c", Vector3.Zero(), scene);
    scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok));
    const physics = scene.getPhysicsEngine()! as unknown as { _step(dt: number): void };
    const ms = morceaux();
    const sols: Sols = new Map();
    for (let f = 0; f < 6; f++) poserSol(scene, sols, { maillage: { id: `planete-${f}`, ...maillageFace(ms, f) } });
    const avant = monde.planete;
    monde.planete = GLOBE;
    try {
      for (const l of LIEUX.slice(0, 5)) {
        const at = surPlanete(l.x, -150 + l.sol + 2, l.z, new Vector3(), GLOBE);
        const node = new TransformNode("t", scene);
        node.position.copyFrom(at);
        node.rotationQuaternion = Quaternion.Identity();
        const body = new PhysicsBody(node, PhysicsMotionType.DYNAMIC, false, scene);
        body.shape = new PhysicsShapeSphere(Vector3.Zero(), 0.5, scene);
        body.setMassProperties({ mass: 1, inertia: Vector3.Zero() });
        const vel = new Vector3();
        const f = {};
        const pas = (n: number, x: number, z: number) => {
          for (let i = 0; i < n; i++) {
            pilot(body, { x, y: 0, z, speed: 5, jumpSpeed: 6 }, false, f, 1 / 30, vel);
            for (let s = 0; s < SUB_STEPS; s++) {
              gravite({ body }, 1 / 30 / SUB_STEPS);
              physics._step(1 / 30 / SUB_STEPS);
            }
          }
        };
        pas(60, 0, 0);
        const p = node.position;
        expect(altitude(p.x, p.y, p.z, GLOBE), l.nom).toBeGreaterThan(l.sol);
        expect(altitude(p.x, p.y, p.z, GLOBE), l.nom).toBeLessThan(l.sol + 1);
        body.dispose();
        node.dispose();
      }
    } finally {
      monde.planete = avant;
    }
  });
});
