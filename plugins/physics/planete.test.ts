import { FreeCamera, HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, PhysicsShapeSphere, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { altitude, haut, type Planete, redresse, versLocal, versMonde } from "./planete.js";
import { type Flight, fly, gravite, horizontal, monde, onGround, pilot, SANS_PESANTEUR, SUB_STEPS } from "./sim.js";

const P: Planete = { x: 0, y: -550, z: 0, rayon: 400 };
const DT = 1 / 30;
const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => a.x * b.x + a.y * b.y + a.z * b.z;

describe("le repère local de la planète", () => {
  it("au pôle nord, c'est le monde plat", () => {
    const u = haut(3, 0, -2, { x: 0, y: 0, z: 0 }, P);
    expect(u.y).toBeGreaterThan(0.9999);
    const v = versMonde({ x: 0, y: 1, z: 0 }, 0.6, 0.8, { x: 0, y: 0, z: 0 });
    expect(v).toEqual({ x: 0.6, y: -0, z: 0.8 });
  });

  it("horizontale perpendiculaire au haut, longueur gardée, aller-retour exact, partout sauf au pôle sud", () => {
    for (const [x, y, z] of [[400, -550, 0], [0, -550, 400], [200, -300, -300], [-280, -800, 100], [10, -949, 5]] as const) {
      const u = haut(x, y, z, { x: 0, y: 0, z: 0 }, P);
      const w = versMonde(u, 0.3, -0.7, { x: 0, y: 0, z: 0 });
      expect(Math.abs(dot(w, u))).toBeLessThan(1e-9);
      expect(Math.hypot(w.x, w.y, w.z)).toBeCloseTo(Math.hypot(0.3, 0.7), 9);
      const l = versLocal(u, { x: w.x + u.x * 2, y: w.y + u.y * 2, z: w.z + u.z * 2 }, { x: 0, y: 0, z: 0 });
      expect(l.x).toBeCloseTo(0.3, 6);
      expect(l.z).toBeCloseTo(-0.7, 6);
      expect(l.y).toBeCloseTo(2, 6);
      // `redresse` amène bien +Y sur le haut.
      const q = redresse(u, new Quaternion());
      const yy = new Vector3(0, 1, 0).applyRotationQuaternion(q);
      expect(dot(yy, u)).toBeCloseTo(1, 9);
    }
  });

  it("monde plat sans planète ; altitude au-dessus de la mer", () => {
    expect(haut(400, -550, 0, { x: 0, y: 0, z: 0 }, undefined)).toEqual({ x: 0, y: 1, z: 0 });
    expect(altitude(0, -150, 0, P)).toBeCloseTo(0, 9);
    expect(altitude(400, -550, 0, P)).toBeCloseTo(0, 9);
    expect(altitude(0, 0, 0, P)).toBeCloseTo(150, 9);
  });
});

let havok: unknown;
beforeAll(async () => {
  const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
  havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
});
afterEach(() => {
  monde.planete = undefined;
});

/** Une planète-boule (sphère immobile) et une tête de joueur posée en (x, y, z), dans le jeu tel qu'il tourne. */
function planete(at: Vector3) {
  monde.planete = P;
  const scene = new Scene(new NullEngine());
  new FreeCamera("c", Vector3.Zero(), scene);
  scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok));
  const physics = scene.getPhysicsEngine()! as unknown as { _step(dt: number): void };
  const sol = new TransformNode("sol", scene);
  sol.position.set(P.x, P.y, P.z);
  new PhysicsBody(sol, PhysicsMotionType.STATIC, false, scene).shape = new PhysicsShapeSphere(Vector3.Zero(), P.rayon, scene);
  const tete = new TransformNode("tete", scene);
  tete.position.copyFrom(at);
  tete.rotationQuaternion = Quaternion.Identity();
  const body = new PhysicsBody(tete, PhysicsMotionType.DYNAMIC, false, scene);
  body.shape = new PhysicsShapeSphere(Vector3.Zero(), 0.5, scene);
  body.shape.material = { friction: 0.2 };
  body.setMassProperties({ mass: 1, inertia: Vector3.Zero() });
  const f: Flight = {};
  const vel = new Vector3();
  const pas = (n: number, x: number, z: number, saut: number[] = [], y = 0) => {
    for (let i = 0; i < n; i++) {
      pilot(body, { x, y, z, speed: 5, jumpSpeed: 6.5 }, saut.includes(i), f, DT, vel);
      for (let s = 0; s < SUB_STEPS; s++) {
        gravite({ body }, DT / SUB_STEPS);
        physics._step(DT / SUB_STEPS);
      }
    }
  };
  const alt = () => altitude(tete.position.x, tete.position.y, tete.position.z, P);
  return { tete, body, f, pas, alt };
}

describe("la pesanteur de la planète", () => {
  it("à l'équateur, on tombe vers le centre et on tient debout sur le côté du monde", () => {
    const w = planete(new Vector3(P.rayon + 5, P.y, 0));
    w.pas(90, 0, 0);
    expect(w.alt()).toBeGreaterThan(0.3);
    expect(w.alt()).toBeLessThan(0.7);
    expect(onGround(w.body, w.f)).toBe(true);
    // Toujours à l'équateur : on est tombé tout droit, pas vers -Y.
    expect(Math.abs(w.tete.position.y - P.y)).toBeLessThan(0.01);
  });

  it("on marche le long du sol, et le saut part vers le haut local", () => {
    const w = planete(new Vector3(P.rayon + 0.6, P.y, 0));
    w.pas(30, 0, 0);
    const avant = w.tete.position.clone();
    w.pas(60, 0, 1); // deux secondes vers l'avant local
    const d = w.tete.position.subtract(avant).length();
    expect(d).toBeGreaterThan(8);
    expect(Math.abs(w.alt() - 0.5)).toBeLessThan(0.1); // collé au sol courbe
    let top = 0;
    for (let i = 0; i < 40; i++) {
      w.pas(1, 0, 0, i === 0 ? [0] : []);
      top = Math.max(top, w.alt());
    }
    expect(top).toBeGreaterThan(1.8);
    expect(w.alt()).toBeLessThan(0.7); // et on retombe
  });

  it("on fait le tour complet de la planète en marchant tout droit, pôle sud compris", () => {
    const w = planete(new Vector3(0, P.y + P.rayon + 0.6, 0));
    w.pas(15, 0, 0);
    // Comme la caméra : on garde son cap, ramené à chaque pas sur l'horizontale locale.
    const cap = new Vector3(1, 0, 0);
    const u = new Vector3();
    const angle = () => Math.atan2(w.tete.position.x - P.x, w.tete.position.y - P.y);
    let parcouru = 0;
    let avant = angle();
    // 2πR ≈ 2513 m à 5 m/s : un peu plus de 500 s.
    for (let i = 0; i < 30 * 560 && parcouru < 2 * Math.PI; i++) {
      const p = w.tete.position;
      horizontal(haut(p.x, p.y, p.z, u, P), cap, cap, 1);
      w.pas(1, cap.x, cap.z, [], cap.y);
      const a = angle();
      let d = a - avant;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      parcouru += d;
      avant = a;
      expect(Math.abs(w.alt() - 0.5), `pas ${i}`).toBeLessThan(0.2);
    }
    expect(parcouru).toBeGreaterThanOrEqual(2 * Math.PI);
    expect(Math.abs(w.tete.position.z)).toBeLessThan(1); // tout droit : pas de dérive de côté
  });

  it("un lancer est retenu dans le repère local", () => {
    monde.planete = P;
    const f: Flight = {};
    fly(f, { x: 0, y: 3, z: 4 }, { x: P.rayon, y: P.y, z: 0 }); // à l'équateur, x est le haut
    expect(f.flying).toBe(0);
    expect(Math.hypot(f.flyVel!.x, f.flyVel!.y, f.flyVel!.z)).toBeCloseTo(5, 6);
    expect(f.flyVel!.x).toBeCloseTo(0, 9); // rien le long du haut
  });
});
