/**
 * La lune qu'on abat : elle a des pv (composant `lune`), les tirs vers le ciel qui passent assez
 * près d'elle la touchent (événement `combat:tir`, rien à toucher sur le chemin), et à 0 pv elle
 * tombe : quelques secondes plus tard, le ciel avance jusqu'au matin pour tout le monde
 * (`ciel:avancer`). Une nouvelle lune revient à la nuit suivante.
 */
import type { ServerContext } from "@gloubi/server/context";
import { estNuit, instant, type Horloge } from "../ciel/heure.js";
import type {} from "../ciel/types.js";
import { ARMES } from "../combat/armes.js";
import type {} from "../combat/types.js";
import { CHUTE_S, jusquAuMatin, LEVER_S, PORTEE_MIN, PV_LUNE, vise } from "./regles.js";
import "./types.js";

export default function setup(ctx: ServerContext) {
  const lunes = ctx.defineComponent("lune", { pv: { type: "int32", default: PV_LUNE }, max: { type: "int32", default: PV_LUNE }, tombee: "boolean" });
  let id = "";
  /** Secondes avant que le soleil se lève (après une chute), ou -1. */
  let lever = -1;
  /** La lune est tombée et il a fait jour depuis : elle reviendra à la prochaine nuit. */
  let jourVu = false;

  const ciel = (now = Date.now()) => {
    let h: Horloge | undefined;
    for (const [, v] of ctx.component("horloge")?.entries() ?? []) h = v;
    return instant(h, now);
  };
  const nom = (pid: string) => ctx.component("player")?.get(pid)?.name ?? "?";

  ctx.on("world:ready", () => {
    id = ctx.world.create();
    lunes.add(id, { pv: PV_LUNE, max: PV_LUNE, tombee: false });
  });

  ctx.on("combat:tir", (t) => {
    const l = lunes.get(id);
    const arme = ARMES[t.arme];
    if (!l || l.tombee || t.touche || !arme || arme.portee < PORTEE_MIN) return;
    if (!vise(t, { x: t.dx, y: t.dy, z: t.dz }, ciel())) return;
    l.pv = Math.max(0, l.pv - Math.round(arme.degats));
    ctx.broadcast("touchee", { par: nom(t.de), pv: l.pv, max: l.max });
    ctx.sendTo(t.de, "touche", {});
    if (l.pv > 0) return;
    l.tombee = true;
    jourVu = false;
    lever = CHUTE_S;
    ctx.broadcast("chute", { par: nom(t.de) });
    ctx.log(`${nom(t.de)} a abattu la lune`);
    ctx.emit("lune:abattue", { par: t.de });
  });

  ctx.on("tick", ({ dt }) => {
    const l = lunes.get(id);
    if (!l) return;
    if (lever >= 0) {
      lever -= dt;
      if (lever < 0) ctx.emit("ciel:avancer", { ms: jusquAuMatin(ciel()), duree: LEVER_S });
      return;
    }
    if (!l.tombee) return;
    const nuit = estNuit(ciel());
    if (!nuit) jourVu = true;
    else if (jourVu) {
      // La nuit suivante : une nouvelle lune, intacte.
      l.tombee = false;
      l.pv = l.max;
      ctx.broadcast("revient", {});
    }
  });
}
