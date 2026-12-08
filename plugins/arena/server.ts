import type { ServerContext } from "@gloubi/server/context";

const SIZE = 40;

export default function setup(ctx: ServerContext) {
  ctx.on("world:ready", () => {
    const shapes = ctx.component("shape")!;
    const transforms = ctx.component("transform")!;
    const bodies = ctx.component("body"); // undefined si le plugin physics est absent

    // Sol : une boîte plate, son dessus à y = 0.
    const ground = ctx.world.create();
    transforms.add(ground, { y: -0.5 });
    shapes.add(ground, { kind: "box", sx: SIZE, sy: 1, sz: SIZE, color: "#3d4d3d" });
    bodies?.add(ground, { shape: "box", sx: SIZE, sy: 1, sz: SIZE, mass: 0 });

    // Une pyramide de caisses à pousser.
    let n = 0;
    for (let level = 0; level < 4; level++) {
      for (let i = 0; i < 4 - level; i++) {
        const crate = ctx.world.create();
        transforms.add(crate, { x: 6 + i * 1.05 + level * 0.5, y: 0.5 + level * 1.01, z: 4 });
        shapes.add(crate, { kind: "box", color: n++ % 2 ? "#b5823c" : "#9c6b2e" });
        bodies?.add(crate, { shape: "box", mass: 0.5 });
      }
    }
  });
}
