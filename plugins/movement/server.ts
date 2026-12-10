import type { ServerContext } from "@gloubi/server/context";
import "./types.js";

export default function setup(ctx: ServerContext) {
  const moves = ctx.defineComponent(
    "move",
    { x: "float32", y: "float32", z: "float32", speed: { type: "float32", default: 5 }, jump: "boolean", jumpSpeed: { type: "float32", default: 6.5 }, fall: "float32" },
    { ephemeral: true },
  );
  // Le client envoie une direction et un appui, jamais une position.
  ctx.defineInput("move", { x: "float32", y: "float32", z: "float32", jump: "boolean" });

  ctx.on("player:join", ({ id }) => void moves.add(id));

  ctx.on("tick", ({ dt }) => {
    const transforms = ctx.component("transform")!;
    const bodies = ctx.component("body");
    for (const [id, m] of moves.entries()) {
      // Entrée du joueur pour ce pas (les entités sans joueur, PNJ…, sont pilotées par d'autres plugins).
      const input = ctx.input("move", id);
      if (input && ctx.component("player")!.has(id)) {
        const len = Math.hypot(input.x, input.y, input.z);
        const k = len > 1 ? 1 / len : 1; // jamais plus vite que la vitesse prévue
        m.x = input.x * k;
        m.y = input.y * k;
        m.z = input.z * k;
        if (input.jump) m.jump = true;
      }
      // Sans physique (corps `body`), on déplace directement le transform.
      if (bodies?.has(id)) continue; // le plugin physics s'en charge
      const t = transforms.get(id);
      if (!t) continue;
      t.x += m.x * m.speed * dt;
      t.y += m.y * m.speed * dt;
      t.z += m.z * m.speed * dt;
    }
  });
}
