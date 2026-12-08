import type { ServerContext } from "@gloubi/server/context";

const SPEED = 4; // unités par seconde

const clamp = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

export default function setup(ctx: ServerContext) {
  /** Dernière intention reçue, par joueur. */
  const intents = new Map<string, { dx: number; dz: number }>();

  ctx.hook("input", ({ id, input }) => {
    // L'entrée vient du client : on ne lui fait pas confiance.
    // On ignore les messages "input" qui ne sont pas pour nous (pas de dx/dz).
    const i = input as { dx?: unknown; dz?: unknown } | null;
    if (typeof i !== "object" || i === null || !("dx" in i || "dz" in i)) return;
    intents.set(id, { dx: clamp(i.dx), dz: clamp(i.dz) });
  });

  ctx.hook("player:leave", ({ id }) => {
    intents.delete(id);
  });

  ctx.hook("tick", ({ room, dt }) => {
    const step = (SPEED * dt) / 1000;
    for (const [id, { dx, dz }] of intents) {
      const p = room.state.players.get(id);
      if (!p || (dx === 0 && dz === 0)) continue;
      p.x += dx * step;
      p.z += dz * step;
    }
  });
}
