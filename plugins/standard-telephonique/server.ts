import type { ComponentStore, ServerContext } from "@gloubi/server/context";
import type { Components } from "@gloubi/shared";
import { z } from "zod";
import type {} from "../progression/types.js";
import "./types.js";

/**
 * Le standard téléphonique, façon baie de brassage : les appels sonnent sur
 * les jacks de la rangée du haut, les postes à joindre sont sur la rangée du
 * bas. Un joueur proche clique sur un jack qui sonne pour sortir un cordon,
 * puis sur le jack du poste pour le brancher. Le serveur valide tout.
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

const Grab = z.object({ line: z.number().int().min(1).max(LINES) });
const Plug = z.object({ dest: z.number().int().min(0).max(POSTS.length - 1) });
const Cancel = z.object({});

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

export default function setup(ctx: ServerContext) {
  const calls = ctx.defineComponent("switchboardCall", {
    caller: "string",
    city: "string",
    dest: "string",
    reason: "string",
    line: "uint8",
  });
  const jacks = ctx.defineComponent("switchboardJack", { kind: "string", index: "uint8" });
  const cords = ctx.defineComponent("switchboardCord", {
    line: "uint8",
    dest: "uint8",
    plugged: "boolean",
    holder: "string",
  });
  const score = ctx.defineComponent("operatorScore", { points: "int32" });
  const transforms = ctx.component("transform")!;

  const expiry = new Map<string, number>();
  let nextSpawnAt = Date.now() + SPAWN_MIN_MS;

  const near = (id: string) => {
    const me = transforms.get(id);
    return !!me && Math.hypot(me.x - DESK.x, me.z - DESK.z) <= RANGE;
  };

  const callIdOfLine = (line: number) => {
    for (const [id, c] of calls.entries()) if (c.line === line) return id;
    return undefined;
  };

  const freeLine = () => {
    const used = new Set<number>();
    for (const [, c] of calls.entries()) used.add(c.line);
    for (let line = 1; line <= LINES; line++) if (!used.has(line)) return line;
    return 0;
  };

  const dropCordsOfLine = (line: number) => {
    for (const [id, cord] of [...cords.entries()]) if (cord.line === line) ctx.world.destroy(id);
  };

  const hangUp = (id: string, text: string) => {
    const call = calls.get(id);
    if (call) {
      setLamp(call.line, false);
      dropCordsOfLine(call.line);
    }
    expiry.delete(id);
    ctx.world.destroy(id);
    ctx.broadcast("hangup", { text });
  };

  /** Compte (identifiant stable du cœur) de chaque joueur en jeu : le total le suit, pas le pseudo. */
  const comptes = new Map<string, string>();
  const cleTotal = (id: string) => `total:${comptes.get(id) ?? id}`;
  const scoreUp = (from: string) => {
    const sc = score.get(from);
    if (sc) sc.points += 1;
    const total = (ctx.store.get<number>(cleTotal(from)) ?? 0) + 1;
    ctx.store.set(cleTotal(from), total);
    return total;
  };

  // Un invité rejoint son compte : les appels patchés s'additionnent.
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = ctx.store.get<number>(`total:${de}`) ?? 0;
    if (a > 0) ctx.store.set(`total:${vers}`, (ctx.store.get<number>(`total:${vers}`) ?? 0) + a);
    ctx.store.delete(`total:${de}`);
  });

  // ---------- décor : un standard à cordons des PTT ----------
  // Meuble bois sombre, plateau incliné : jacks de lignes en haut (avec leurs
  // lampes), jacks de postes en bas, cordons noirs à fiches laiton pendus.

  const WOOD = "#4a3220";
  const WOOD_DARK = "#33220f";
  const BRASS = "#c9a227";
  const TILT = 0.5; // inclinaison du plateau (rad, vers la salle)
  const LAMP_IDLE = "#e8dfc8"; // crème au repos
  const LAMP_RING = "#d43a2f"; // rouge vif, appel en attente
  const LAMP_DIM = "#571512"; // rouge éteint, la demi-période du clignotement
  const BLINK_MS = 450; // demi-période du clignotement de la lampe
  const lamps = new Map<number, string>();
  let lampShapes: ComponentStore<Components["shape"]> | undefined;

  const lampColor = (line: number, color: string) => {
    const id = lamps.get(line);
    if (id && lampShapes) lampShapes.get(id)!.color = color;
  };

  const setLamp = (line: number, ringing: boolean) => lampColor(line, ringing ? LAMP_RING : LAMP_IDLE);

  ctx.on("world:ready", () => {
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    if (!shapes) return;
    lampShapes = shapes;

    const cos = Math.cos(TILT);
    const sin = Math.sin(TILT);
    // Point du plateau incliné : offset local (dx, dy, dz) depuis son centre.
    const onBoard = (dx: number, dy: number, dz: number) => ({
      x: DESK.x + dx,
      y: 1.78 + dy * cos - dz * sin,
      z: DESK.z + 0.25 + dy * sin + dz * cos,
    });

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

    // Caisse basse et caisse haute, massives (on ne les pousse pas).
    put({ x: DESK.x, y: 0.5, z: DESK.z }, { kind: "box", sx: 2.8, sy: 1, sz: 1, color: WOOD }, 0);
    put({ x: DESK.x, y: 1.5, z: DESK.z - 0.2 }, { kind: "box", sx: 2.8, sy: 1, sz: 0.6, color: WOOD }, 0);

    // Plateau incliné vers la salle, et son liseré de laiton.
    put({ ...onBoard(0, 0, 0), qx: Math.sin(TILT / 2) }, { kind: "box", sx: 2.8, sy: 0.12, sz: 0.95, color: WOOD_DARK });
    put({ x: DESK.x, y: 0.95, z: DESK.z + 0.5 }, { kind: "box", sx: 2.82, sy: 0.05, sz: 0.02, color: BRASS });

    const jackQ = Math.sin(TILT / 2);
    const jack = (index: number, kind: string, dx: number, dz: number) => {
      const id = put(
        { ...onBoard(dx, 0.09, dz), qx: jackQ },
        { kind: "cylinder", sx: 0.13, sy: 0.1, color: BRASS },
      );
      jacks.add(id, { kind, index });
    };

    // Rangée du haut : les 6 jacks de lignes (là où sonnent les appels).
    for (let i = 0; i < LINES; i++) jack(i + 1, "line", (i - (LINES - 1) / 2) * 0.3, -0.22);
    // Rangée du bas : les 8 jacks de postes à joindre.
    for (let i = 0; i < POSTS.length; i++) jack(i, "dest", (i - (POSTS.length - 1) / 2) * 0.3, 0.24);
    // Une rangée de trous vides entre les deux, comme sur les vrais standards.
    for (let i = 0; i < 12; i++) {
      put({ ...onBoard((i - 5.5) * 0.21, 0.07, 0.01), qx: jackQ }, { kind: "cylinder", sx: 0.08, sy: 0.05, color: "#1a1208" });
    }

    // Lampes de ligne, une par jack, sur la barre au-dessus du plateau
    // (reculées pour ne pas cacher les jacks quand on vise).
    put({ x: DESK.x, y: 2.18, z: DESK.z - 0.34 }, { kind: "box", sx: 2.8, sy: 0.16, sz: 0.06, color: WOOD });
    for (let i = 0; i < LINES; i++) {
      const id = put(
        { x: DESK.x + (i - (LINES - 1) / 2) * 0.3, y: 2.34, z: DESK.z - 0.34 },
        { kind: "sphere", sx: 0.14, sy: 0.14, color: "#e8dfc8" },
      );
      lamps.set(i + 1, id);
    }

    // Deux cordons de réserve pendus devant, fiches laiton posées sur la caisse.
    for (const cx of [DESK.x - 1.0, DESK.x + 1.0]) {
      put({ x: cx, y: 1.55, z: DESK.z + 0.42 }, { kind: "cylinder", sx: 0.04, sy: 0.55, color: "#17120c" });
      put({ x: cx, y: 1.26, z: DESK.z + 0.44 }, { kind: "sphere", sx: 0.08, sy: 0.08, color: "#17120c" });
      put({ x: cx, y: 1.05, z: DESK.z + 0.47, qx: Math.SQRT1_2 }, { kind: "cylinder", sx: 0.09, sy: 0.24, color: BRASS });
    }
  });

  ctx.on("player:join", ({ id, name, compte }) => {
    comptes.set(id, compte);
    // Avant les comptes, le total était rangé par pseudo : le premier compte qui arrive avec ce pseudo le reprend.
    const ancien = ctx.store.get<number>(`total:${name}`);
    if (ancien !== undefined && name !== compte && ctx.store.get<number>(cleTotal(id)) === undefined) {
      ctx.store.set(cleTotal(id), ancien);
      ctx.store.delete(`total:${name}`);
    }
    score.add(id, { points: 0 });
    const total = ctx.store.get<number>(cleTotal(id)) ?? 0;
    ctx.sendTo(id, "welcome", {
      total,
      text:
        total > 0
          ? `Rebonjour ${name} ! Tu as déjà patché ${total} appel${total > 1 ? "s" : ""}. Le standard sonne.`
          : `Bienvenue au standard, ${name} ! Des appels vont arriver : clique sur une ligne qui sonne pour sortir un cordon, puis sur le poste demandé pour le brancher.`,
    });
  });

  ctx.on("player:leave", ({ id }) => {
    comptes.delete(id);
    for (const [cordId, cord] of [...cords.entries()]) if (cord.holder === id) ctx.world.destroy(cordId);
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
        setLamp(line, true);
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

    // Les lampes des lignes qui attendent clignotent (rouge vif / rouge éteint).
    const allumee = Math.floor(now / BLINK_MS) % 2 === 0;
    for (const [, c] of calls.entries()) lampColor(c.line, allumee ? LAMP_RING : LAMP_DIM);
  });

  // Un cordon sur la ligne qui sonne.
  ctx.onMessage("grab", Grab, (from, { line }) => {
    if (!near(from)) {
      ctx.sendTo(from, "feedback", { ok: false, text: "Approche-toi du standard pour prendre un cordon." });
      return;
    }
    for (const [, cord] of cords.entries()) {
      if (cord.holder === from) {
        ctx.sendTo(from, "feedback", { ok: false, text: "Tu as déjà un cordon en main : branche-le ou rends-le (clic droit)." });
        return;
      }
      if (cord.line === line) return; // un cordon sorti sur cette ligne : silencieux
    }
    if (!callIdOfLine(line)) return; // pas d'appel : rien ne se passe

    const id = ctx.world.create();
    cords.add(id, { line, dest: 0, plugged: false, holder: from });
  });

  // Ficher le cordon tenu sur un poste.
  ctx.onMessage("plug", Plug, (from, { dest }) => {
    let cordId: string | undefined;
    for (const [id, cord] of cords.entries()) if (cord.holder === from && !cord.plugged) { cordId = id; break; }
    if (!cordId) return; // pas de cordon en main : rien ne se passe

    const cord = cords.get(cordId)!;
    const callId = callIdOfLine(cord.line);
    if (!callId) {
      ctx.world.destroy(cordId);
      ctx.sendTo(from, "feedback", { ok: false, text: "Trop tard : la ligne a raccroché pendant que tu tenais le cordon." });
      return;
    }
    const call = calls.get(callId)!;
    const post = POSTS[dest]!;

    if (call.dest !== post) {
      hangUp(callId, `${call.caller} tombe sur ${post} au lieu de ${call.dest}. Ça coupe net.`);
      ctx.emit("standard:perdu", { id: from, caller: call.caller, city: call.city, dest: call.dest, raison: "mauvais-poste" });
      ctx.sendTo(from, "feedback", { ok: false, text: `Mauvais branchement : ${call.caller} voulait ${call.dest}, pas ${post}. L'appel est perdu.` });
      return;
    }

    const total = scoreUp(from);
    hangUp(callId, `${call.caller} joint ${post}. Bel orchestre !`);
    ctx.sendTo(from, "feedback", { ok: true, text: `Parfait : ${call.caller} (${call.city}) joint ${post}. ${total} au compteur.` });
    ctx.emit("standard:patched", { id: from, caller: call.caller, city: call.city, dest: call.dest });
    ctx.emit("progression:avance", { id: "standard-telephonique:appels", ajoute: 1, par: ctx.component("player")?.get(from)?.name });
  });

  // Relance de prestige : les compteurs des opératrices et opérateurs repartent de zéro.
  ctx.on("progression:relance", () => {
    for (const k of ctx.store.keys("total:")) ctx.store.delete(k);
    for (const [, sc] of score.entries()) sc.points = 0;
  });

  // Un objectif de la carte (plugin progression) : tenir le standard. Plus de prestige, plus d'appels.
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "standard-telephonique:appels",
      titre: "Tenir le standard téléphonique",
      detail: "Sur la Place : brancher le cordon de chaque ligne qui sonne sur le bon poste.",
      cible: 15 * (1 + d.prestige),
      unite: "appels",
      dessin: "M24 16 Q12 20 14 34 Q22 66 54 86 Q66 92 76 82 L84 72 L68 58 L57 66 Q44 58 36 44 L44 34 L32 14 Z M60 30 Q70 32 72 42 M62 16 Q84 20 86 42",
    });
  });

  // Rendre le cordon.
  ctx.onMessage("cancel", Cancel, (from) => {
    for (const [id, cord] of [...cords.entries()]) if (cord.holder === from && !cord.plugged) ctx.world.destroy(id);
  });
}
