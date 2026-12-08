import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import "./types.js";

/** Ce que le client a le droit d'envoyer : une direction. Rien d'autre. */
const Dir = z.object({ x: z.number().finite(), z: z.number().finite(), jump: z.boolean().optional() });

export default function setup(ctx: ServerContext) {
  const moves = ctx.defineComponent(
    "move",
    { x: "float32", z: "float32", speed: { type: "float32", default: 5 }, jump: "boolean", jumpSpeed: { type: "float32", default: 6 } },
    { ephemeral: true },
  );

  ctx.on("player:join", ({ id }) => void moves.add(id));

  ctx.onMessage("dir", Dir, (from, dir) => {
    const m = moves.get(from);
    if (!m) return;
    const len = Math.hypot(dir.x, dir.z);
    const k = len > 1 ? 1 / len : 1; // jamais plus vite que la vitesse prévue
    m.x = dir.x * k;
    m.z = dir.z * k;
    if (dir.jump) m.jump = true;
  });

  // Sans physique (corps `body`), on déplace directement le transform.
  ctx.on("tick", ({ dt }) => {
    const transforms = ctx.component("transform")!;
    const bodies = ctx.component("body");
    for (const [id, m] of moves.entries()) {
      if (bodies?.has(id)) continue; // le plugin physics s'en charge
      const t = transforms.get(id);
      if (!t) continue;
      t.x += m.x * m.speed * dt;
      t.z += m.z * m.speed * dt;
    }
  });
}
