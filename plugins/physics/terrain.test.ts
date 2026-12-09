import { FreeCamera, HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, PhysicsShapeSphere, Scene, TransformNode, Vector3, type PhysicsEngine } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { brake, makeTerrainShape, raycast } from "./sim.js";

async function world() {
  const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
  const havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
  const scene = new Scene(new NullEngine());
  new FreeCamera("c", Vector3.Zero(), scene);
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(false, havok));
  return { scene, physics: scene.getPhysicsEngine() as unknown as PhysicsEngine };
}

describe("terrain et lancer de rayon", () => {
  it("heights[iz * n + ix] est bien la hauteur au point (ix, iz), et le rayon traverse ce qu'on ignore", async () => {
    const { scene, physics } = await world();
    const n = 5;
    const size = 40;
    const heights = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) heights[iz * n + ix] = ix * 1 + iz * 10;
    const t = { id: "t", x: 100, y: -50, z: 200, size, n, heights };
    const node = new TransformNode("t", scene);
    node.position.set(t.x, t.y, t.z);
    new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene).shape = makeTerrainShape(t, scene);

    const ball = new TransformNode("b", scene);
    ball.position.set(90, 0, 190);
    const body = new PhysicsBody(ball, PhysicsMotionType.STATIC, false, scene);
    body.shape = new PhysicsShapeSphere(Vector3.Zero(), 1, scene);
    const idOf = (b: PhysicsBody) => (b === body ? "balle" : "");

    for (const [ix, iz] of [[0, 0], [4, 0], [0, 4], [2, 3], [1, 1]] as const) {
      const x = t.x - size / 2 + (ix * size) / (n - 1) + (ix === n - 1 ? -0.01 : 0.01);
      const z = t.z - size / 2 + (iz * size) / (n - 1) + (iz === n - 1 ? -0.01 : 0.01);
      const q = { from: { x, y: 500, z }, to: { x, y: -500, z }, ignore: ["balle"] } as Parameters<typeof raycast>[2];
      raycast(physics, idOf, q);
      expect(q.hit?.id).toBe("");
      expect(q.hit!.y).toBeCloseTo(t.y + heights[iz * n + ix]!, 0);
    }

    const q: Parameters<typeof raycast>[2] = { from: { x: 90, y: 50, z: 190 }, to: { x: 90, y: -500, z: 190 } };
    raycast(physics, idOf, q);
    expect(q.hit?.id).toBe("balle");
    q.ignore = ["balle"];
    raycast(physics, idOf, q);
    expect(q.hit?.id).toBe("");
  });

  it("brake : la chute tend vers -fall, sans toucher à une chute plus lente", () => {
    const v = new Vector3(0, -40, 0);
    for (let i = 0; i < 60; i++) brake(v, 4, 1 / 30); // deux secondes
    expect(v.y).toBeGreaterThan(-5);
    const slow = new Vector3(0, -2, 0);
    brake(slow, 4, 1 / 30);
    expect(slow.y).toBe(-2);
  });
});
