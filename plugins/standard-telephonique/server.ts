import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import "./types.js";

/**
 * Le standard téléphonique. Des abonnés appellent, leur demande apparaît sur
 * une ligne du standard ; un joueur assez proche peut ouvrir le pupitre (P)
 * et patcher la ligne qui sonne sur le poste demandé. Bon branchement = un
 * point ; mauvais branchement = l'appel est perdu.
 *
 * Constantes partagées avec client.ts (DESK, POSTS) : si tu en changes une,
 * change-la des deux côtés.
 */

export const DESK = { x: 5, z: -6 };
export const RANGE = 4.5;
export const POSTS = [
  "Clamart-3140",
  "Bagnolet-208",
  "Vaugirard-771",
  "Sète-45",
  "Évian-112",
  "Chaumont-909",
  "Argenteuil-555",
  "Roanne-12",
];

const LINES = 6;
const MAX_CALLS = 3;
const PATIENCE_MS = 45_000;
const SPAWN_MIN_MS = 12_000;
const SPAWN_MAX_MS = 25_000;

const CALLERS = [
  { name: "M. Durand", city: "Mulhouse" },
  { name: "Mme Lefèvre", city: "Toulouse" },
  { name: "M. Berger", city: "Dijon" },
  { name: "Mme Rossi", city: "Marseille" },
  { name: "M. Petit", city: "Roubaix" },
  { name: "Mme Marchand", city: "Nantes" },
  { name: "M. Fauvel", city: "Brest" },
  { name: "Mme Aubert", city: "Vichy" },
  { name: "M. Colombo", city: "Ajaccio" },
  { name: "Mme Sansot", city: "Deauville" },
];

const REASONS = [
  "sa tante",
  "son notaire",
  "un camarade de régiment",
  "sa fleuriste",
  "son horloger",
  "sa cousine Germaine",
  "le garagiste du coin",
  "sa cuisinière",
];

const Patch = z.object({ line: z.number().int().min(1).max(LINES), dest: z.string() });

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

export default function setup(ctx: ServerContext) {
  const calls = ctx.defineComponent("switchboardCall", {
    caller: "string",
    city: "string",
    dest: "string",
    reason: "string",
    line: "uint8",
  });
  const score = ctx.defineComponent("operatorScore", { points: "int32" });
  const transforms = ctx.component("transform")!;

  const expiry = new Map<string, number>();
  let nextSpawnAt = Date.now() + SPAWN_MIN_MS;

  const freeLine = () => {
    const used = new Set<number>();
    for (const [, c] of calls.entries()) used.add(c.line);
    for (let line = 1; line <= LINES; line++) if (!used.has(line)) return line;
    return 0;
  };

  const hangUp = (id: string, text: string) => {
    expiry.delete(id);
    ctx.world.destroy(id);
    ctx.broadcast("hangup", { text });
  };

  ctx.on("world:ready", () => {
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    if (!shapes) return;

    const put = (
      init: { x: number; y: number; z: number; qx?: number },
      shape: { kind: "box" | "sphere" | "cylinder"; sx: number; sy: number; sz?: number; color: string },
      mass?: number,
    ) => {
      const id = ctx.world.create();
      transforms.add(id, init);
      shapes.add(id, { kind: shape.kind, sx: shape.sx, sy: shape.sy, sz: shape.sz ?? shape.sx, color: shape.color });
      if (mass !== undefined) bodies?.add(id, { shape: shape.kind === "sphere" ? "sphere" : "box", sx: shape.sx, sy: shape.sy, sz: shape.sz ?? shape.sx, mass });
      return id;
    };

    // Le meuble (massif, on ne le pousse pas) et son pupitre incliné vers la salle.
    put({ x: DESK.x, y: 0.5, z: DESK.z }, { kind: "box", sx: 2.4, sy: 1, sz: 1, color: "#5b3d24" }, 0);
    put({ x: DESK.x, y: 1.7, z: DESK.z - 0.35 }, { kind: "box", sx: 2.6, sy: 1.4, sz: 0.18, color: "#3a2a1a" }, 0);

    // Six jacks de laiton sur le pupitre, et la clochette d'appel au-dessus.
    for (let i = 0; i < LINES; i++) {
      put(
        { x: DESK.x + (i - (LINES - 1) / 2) * 0.3, y: 1.7, z: DESK.z - 0.25, qx: Math.SQRT1_2 },
        { kind: "cylinder", sx: 0.14, sy: 0.1, color: "#c9a227" },
      );
    }
    put({ x: DESK.x + 1.05, y: 2.55, z: DESK.z - 0.35 }, { kind: "sphere", sx: 0.26, sy: 0.26, color: "#a03030" });
  });

  ctx.on("player:join", ({ id, name }) => {
    score.add(id, { points: 0 });
    const total = ctx.store.get<number>(`total:${name}`) ?? 0;
    ctx.sendTo(id, "welcome", {
      total,
      text:
        total > 0
          ? `Rebonjour ${name} ! Tu as déjà patché ${total} appel${total > 1 ? "s" : ""}. Le standard sonne.`
          : `Bienvenue au standard, ${name} ! Des appels vont arriver : ouvre le pupitre (P) près du meuble et patche la ligne qui sonne sur le bon poste.`,
    });
  });

  ctx.on("tick", () => {
    const now = Date.now();

    if (now >= nextSpawnAt && calls.size < MAX_CALLS && ctx.world.query("player").length > 0) {
      nextSpawnAt = now + SPAWN_MIN_MS + Math.floor(Math.random() * (SPAWN_MAX_MS - SPAWN_MIN_MS));
      const line = freeLine();
      if (line > 0) {
        const { name, city } = pick(CALLERS);
        const dest = pick(POSTS);
        const reason = pick(REASONS);
        const id = ctx.world.create();
        calls.add(id, { caller: name, city, dest, reason, line });
        expiry.set(id, now + PATIENCE_MS);
        ctx.broadcast("ring", { text: `☎ Ligne ${line} : ${name} (${city}) demande ${dest}.` });
      }
    }

    for (const [id, deadline] of expiry) {
      if (now >= deadline && calls.has(id)) {
        const c = calls.get(id)!;
        hangUp(id, `${c.caller} s'impatiente et raccroche (ligne ${c.line}).`);
        ctx.emit("standard:perdu", { caller: c.caller, city: c.city, dest: c.dest, raison: "impatience" });
      }
    }
  });

  ctx.onMessage("patch", Patch, (from, { line, dest }) => {
    if (!POSTS.includes(dest)) return;

    const me = transforms.get(from);
    if (!me || Math.hypot(me.x - DESK.x, me.z - DESK.z) > RANGE) {
      ctx.sendTo(from, "feedback", { ok: false, text: "Approche-toi du standard pour brancher un câble." });
      return;
    }

    let callId: string | undefined;
    for (const [id, c] of calls.entries()) if (c.line === line) { callId = id; break; }
    if (!callId) {
      ctx.sendTo(from, "feedback", { ok: false, text: `La ligne ${line} ne sonne pas : rien à y brancher.` });
      return;
    }
    const call = calls.get(callId)!;

    if (call.dest !== dest) {
      hangUp(callId, `${call.caller} tombe sur ${dest} au lieu de ${call.dest}. Ça coupe net.`);
      ctx.emit("standard:perdu", { id: from, caller: call.caller, city: call.city, dest: call.dest, raison: "mauvais-poste" });
      ctx.sendTo(from, "feedback", { ok: false, text: `Mauvais branchement : ${call.caller} voulait ${call.dest}, pas ${dest}. L'appel est perdu.` });
      return;
    }

    const name = ctx.component("player")?.get(from)?.name ?? "quelqu'un";
    const sc = score.get(from);
    if (sc) sc.points += 1;
    const total = (ctx.store.get<number>(`total:${name}`) ?? 0) + 1;
    ctx.store.set(`total:${name}`, total);
    hangUp(callId, `${call.caller} joint ${dest}. Bel orchestre !`);
    ctx.sendTo(from, "feedback", { ok: true, text: `Parfait : ${call.caller} (${call.city}) joint ${dest}. ${total} au compteur.` });
    ctx.emit("standard:patched", { id: from, caller: call.caller, city: call.city, dest: call.dest });
  });
}
