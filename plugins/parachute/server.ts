/**
 * Parachute : pendant une chute, Espace ouvre la voile ; après une grande chute (plus de
 * ~40 m), elle s'ouvre toute seule à l'approche du sol. Sous la voile, on descend à DESCENTE m/s
 * et on se dirige à PLANE m/s : de la Place, on peut atteindre n'importe quel coin de l'Île
 * Sauvage. Espace à nouveau : on coupe les sangles. Elle se replie à l'atterrissage.
 *
 * Chargé entre movement et physics : on lit l'appui sur saut (`move.jump`) avant que physics
 * ne le consomme, et on règle `move.fall` / `move.speed`, que physics applique (et prédit).
 */
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import { aplatir, haut } from "../physics/planete.js";
import "./types.js";

const DESCENTE = 3.5; // m/s sous la voile
const PLANE = 9; // m/s à l'horizontale sous la voile
const TOMBE = -9; // vitesse verticale (m/s) à partir de laquelle on peut ouvrir
const AUTO_VITESSE = -28; // ouverture automatique : seulement après une vraie grande chute…
const AUTO_SOL = 35; // … et à moins de tant de mètres du sol

interface Etat {
  y: number;
  vy: number;
  ouvert: number; // secondes depuis l'ouverture (-1 : fermé)
  vitesse: number; // move.speed d'avant l'ouverture
  pose: number; // pas consécutifs à l'arrêt (atterrissage)
}

export default function setup(ctx: ServerContext) {
  const parachutes = ctx.defineComponent("parachute", { ouvert: "boolean" });
  const etats = new Map<string, Etat>();

  /** Distance au sol sous le joueur (Infinity si rien en dessous à portée). */
  function sol(id: string, x: number, y: number, z: number, portee: number): number {
    const ignore = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ignore.push(pid);
    // Vers le bas local (le centre de la planète).
    const u = haut(x, y, z, { x: 0, y: 0, z: 0 });
    const q: Parameters<typeof ctx.emit<"physics:raycast">>[1] = { from: { x, y, z }, to: { x: x - u.x * portee, y: y - u.y * portee, z: z - u.z * portee }, ignore };
    ctx.emit("physics:raycast", q);
    return q.hit ? q.hit.distance : Infinity;
  }

  function ouvrir(id: string, e: Etat, m: { speed: number; fall: number }) {
    e.ouvert = 0;
    e.vitesse = m.speed;
    m.fall = DESCENTE;
    m.speed = PLANE;
    parachutes.add(id, { ouvert: true });
    ctx.emit("parachute:change", { id, ouvert: true });
  }
  function fermer(id: string, e: Etat, m: { speed: number; fall: number } | undefined) {
    if (e.ouvert < 0) return;
    e.ouvert = -1;
    if (m) {
      m.fall = 0;
      m.speed = e.vitesse;
    }
    parachutes.add(id, { ouvert: false });
    ctx.emit("parachute:change", { id, ouvert: false });
  }

  ctx.on("player:join", ({ id }) => void parachutes.add(id, { ouvert: false }));
  ctx.on("player:leave", ({ id }) => void etats.delete(id));

  ctx.on("tick", ({ dt }) => {
    const moves = ctx.component("move");
    const transforms = ctx.component("transform")!;
    if (!moves) return;
    for (const id of ctx.world.query("player", "transform")) {
      const t = transforms.get(id)!;
      const m = moves.get(id);
      let e = etats.get(id);
      if (!e) {
        e = { y: aplatir({ x: t.x, y: t.y, z: t.z }).y, vy: 0, ouvert: -1, vitesse: m?.speed ?? 5, pose: 0 };
        etats.set(id, e);
      }
      // Vitesse le long du haut local (l'altitude, comptée à plat).
      const y = aplatir({ x: t.x, y: t.y, z: t.z }).y;
      const vy = (y - e.y) / dt;
      e.y = y;
      // Une téléportation (respawn) : on repart de zéro.
      if (Math.abs(vy) > 150) {
        e.vy = 0;
        fermer(id, e, m);
        continue;
      }
      e.vy = vy;
      if (!m) continue;
      if (e.ouvert < 0) {
        if (vy > TOMBE) continue;
        const auto = vy < AUTO_VITESSE && sol(id, t.x, t.y, t.z, AUTO_SOL + 0.6) - 0.6 < AUTO_SOL;
        if (m.jump || auto) {
          m.jump = false; // l'appui sert à ouvrir, pas à sauter
          ouvrir(id, e, m);
        }
        continue;
      }
      e.ouvert += dt;
      m.fall = DESCENTE; // un autre plugin a pu y toucher
      // Couper les sangles.
      if (m.jump && e.ouvert > 0.6) {
        m.jump = false;
        fermer(id, e, m);
        continue;
      }
      // Atterrissage : presque plus de vitesse verticale, ou le sol juste en dessous.
      e.pose = Math.abs(vy) < 0.4 ? e.pose + 1 : 0;
      if (e.pose >= 3 || (e.ouvert > 0.3 && sol(id, t.x, t.y, t.z, 1.6) - 0.6 < 0.8)) fermer(id, e, m);
    }
  });
}
