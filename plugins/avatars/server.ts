import type { ServerContext } from "@gloubi/server/context";
import { aplatir } from "../physics/planete.js";

const SPAWN_HEIGHT = 3;
const FALL_LIMIT = -300; // 150 m sous la mer de la planète (y = -150 au pôle, voir physics/planete.ts)

/** Couleur stable dérivée de l'id du joueur. */
export function colorFor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  // HSL (teinte aléatoire, saturation 70 %, luminosité 55 %) -> hex
  const hue = h % 360;
  const [s, l] = [0.7, 0.55];
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export default function setup(ctx: ServerContext) {
  const spawn = (id: string) => {
    const t = ctx.component("transform")!.get(id);
    if (!t) return;
    Object.assign(t, { x: (Math.random() - 0.5) * 6, y: SPAWN_HEIGHT, z: (Math.random() - 0.5) * 6, qx: 0, qy: 0, qz: 0, qw: 1 });
  };

  ctx.on("player:join", ({ id }) => {
    ctx.component("shape")!.add(id, { kind: "sphere", sx: 1, sy: 1, sz: 1, color: colorFor(id) });
    // Corps physique seulement si le plugin physics est là.
    ctx.component("body")?.add(id, { shape: "sphere", sx: 1, mass: 1, lockRotation: true, friction: 0.2 });
    spawn(id);
  });

  ctx.on("tick", () => {
    const transforms = ctx.component("transform")!;
    for (const id of ctx.world.query("player", "transform")) {
      const t = transforms.get(id)!;
      // Comparé à plat : l'altitude, comptée comme le y du monde d'avant (la mer à -150).
      if (aplatir({ x: t.x, y: t.y, z: t.z }).y < FALL_LIMIT) spawn(id);
    }
  });
}
