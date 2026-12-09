import type { ServerContext } from "@gloubi/server/context";

/** Rayon de la Place, l'île centrale (son dessus est à y = 0). Le plugin archipel bâtit autour. */
const PLACE_RADIUS = 24;

export default function setup(ctx: ServerContext) {
  ctx.on("world:ready", () => {
    const shapes = ctx.component("shape")!;
    const transforms = ctx.component("transform")!;
    const bodies = ctx.component("body"); // undefined si le plugin physics est absent
    const d = PLACE_RADIUS * 2;

    // Sol : un disque d'herbe, son dessus à y = 0.
    const ground = ctx.world.create();
    transforms.add(ground, { y: -0.5 });
    shapes.add(ground, { kind: "cylinder", sx: d, sy: 1, color: "#5e9a48" });
    bodies?.add(ground, { shape: "cylinder", sx: d, sy: 1, mass: 0 });

    // Dessous de l'île : terre puis roche, en pointe (décor, pas de corps).
    const under = (y: number, bottom: number, height: number, top: number, color: string) => {
      const id = ctx.world.create();
      transforms.add(id, { y });
      shapes.add(id, { kind: "cone", sx: bottom, sy: height, sz: top, color });
    };
    under(-2.5, d * 0.8, 3, d * 0.99, "#7a5534");
    under(-8, d * 0.35, 8, d * 0.8, "#6b6259");
    under(-15, 0, 6, d * 0.35, "#4f4842");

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
