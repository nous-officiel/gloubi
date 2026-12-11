/**
 * Le ciel côté serveur : rien qu'une horloge partagée. Le cycle jour/nuit suit l'heure de tout le
 * monde (Date.now()), plus un décalage (composant `horloge`) que `ciel:avancer` fait grandir :
 * un plugin peut ainsi ramener le jour (la lune abattue) pour tout le monde à la fois.
 */
import type { ServerContext } from "@gloubi/server/context";
import { decalage, JOURNEE_MS } from "./heure.js";
import "./types.js";

export default function setup(ctx: ServerContext) {
  const horloges = ctx.defineComponent("horloge", { decalage: "float64", ajout: "float64", debut: "float64", duree: "float32" });
  let id = "";
  ctx.on("world:ready", () => {
    id = ctx.world.create();
    horloges.add(id, { decalage: 0, ajout: 0, debut: 0, duree: 0 });
  });
  ctx.on("ciel:avancer", ({ ms, duree }) => {
    const h = horloges.get(id);
    if (!h || !Number.isFinite(ms) || ms <= 0) return;
    const now = Date.now();
    // L'avance en cours est acquise ; on repart de là (modulo une journée : le nombre reste petit).
    h.decalage = decalage(h, now) % JOURNEE_MS;
    h.ajout = Math.min(ms, JOURNEE_MS);
    h.debut = now;
    h.duree = Math.max(0, Math.min(60, Number.isFinite(duree) ? duree : 0));
  });
}
