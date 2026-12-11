import type { ComponentStore, ServerContext } from "@gloubi/server/context";
import type { Components } from "@gloubi/shared";
import { z } from "zod";
import type {} from "../progression/types.js";
import type { EntreeJournal } from "./types.js";
import "./types.js";

/**
 * Le standard téléphonique, façon baie de brassage : les appels sonnent sur
 * les jacks de la rangée du haut, les postes à joindre sont sur la rangée du
 * bas. Un joueur proche clique sur un jack qui sonne pour sortir un cordon,
 * puis sur le jack du poste pour le brancher. Le serveur valide tout.
 *
 * Qui demande quoi ne s'affiche pas au HUD : c'est écrit sur le tableau blanc
 * posé à côté du standard (composant `switchboardBoard`, dessiné par client.ts).
 * Il faut venir le lire, comme une vraie opératrice.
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

/** Le tableau blanc : centre au sol, et rotation autour de y (tourné vers l'opératrice). */
export const BOARD = { x: DESK.x + 2.6, z: DESK.z + 0.2, yaw: -0.5 };
/** Taille de la surface blanche (m) ; client.ts y colle le dessin. */
export const BOARD_SIZE = { w: 1.9, h: 1.3, y: 1.78 };
/** Combien de dénouements le journal du tableau garde. */
export const JOURNAL_MAX = 4;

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
    reste: "uint8",
  });
  const boards = ctx.defineComponent("switchboardBoard", { journal: "string" });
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

  // ---------- le journal du tableau blanc ----------
  let journal: EntreeJournal[] = [];
  let boardId: string | undefined;
  const noter = (e: EntreeJournal) => {
    journal = [e, ...journal].slice(0, JOURNAL_MAX);
    const b = boardId ? boards.get(boardId) : undefined;
    if (b) b.journal = JSON.stringify(journal);
  };
  const pseudo = (id: string) => ctx.component("player")?.get(id)?.name;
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

  /** Fin d'un appel. Le message ne dit que la ligne : le détail est écrit au tableau. */
  const hangUp = (id: string, ok: boolean) => {
    const call = calls.get(id);
    if (call) {
      setLamp(call.line, false);
      dropCordsOfLine(call.line);
    }
    expiry.delete(id);
    ctx.world.destroy(id);
    ctx.broadcast("hangup", { line: call?.line ?? 0, ok });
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
      init: { x: number; y: number; z: number; qx?: number; qy?: number; qz?: number; qw?: number },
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

    // ---------- le tableau blanc, sur son chevalet, tourné vers l'opératrice ----------
    const sy = Math.sin(BOARD.yaw / 2);
    const cy = Math.cos(BOARD.yaw / 2);
    const yaw = { qx: 0, qy: sy, qz: 0, qw: cy };
    // Couché le long de x local (cylindre tourné de 90° autour de z, puis du lacet du tableau).
    const couche = { qx: sy * Math.SQRT1_2, qy: sy * Math.SQRT1_2, qz: cy * Math.SQRT1_2, qw: cy * Math.SQRT1_2 };
    const ici = (dx: number, y: number, dz: number) => ({
      x: BOARD.x + dx * Math.cos(BOARD.yaw) + dz * Math.sin(BOARD.yaw),
      y,
      z: BOARD.z - dx * Math.sin(BOARD.yaw) + dz * Math.cos(BOARD.yaw),
    });
    const { w, h, y: by } = BOARD_SIZE;
    const ALU = "#a7abb1";
    const PIED = "#3b3f45";

    // Chevalet : deux montants et leurs pieds, solides (on ne traverse pas le tableau).
    for (const dx of [-(w / 2 - 0.12), w / 2 - 0.12]) {
      put({ ...ici(dx, 1.25, -0.06), ...yaw }, { kind: "box", sx: 0.05, sy: 2.5, sz: 0.05, color: PIED }, 0);
      put({ ...ici(dx, 0.03, -0.06), ...yaw }, { kind: "box", sx: 0.07, sy: 0.06, sz: 0.75, color: PIED }, 0);
    }
    // La surface blanche (c'est elle que le client recouvre de son dessin) et son cadre alu.
    boardId = put({ ...ici(0, by, 0), ...yaw }, { kind: "box", sx: w, sy: h, sz: 0.035, color: "#efefe9" });
    boards.add(boardId, { journal: JSON.stringify(journal) });
    for (const dy of [-(h / 2 + 0.025), h / 2 + 0.025]) {
      put({ ...ici(0, by + dy, 0), ...yaw }, { kind: "box", sx: w + 0.1, sy: 0.05, sz: 0.055, color: ALU });
    }
    for (const dx of [-(w / 2 + 0.025), w / 2 + 0.025]) {
      put({ ...ici(dx, by, 0), ...yaw }, { kind: "box", sx: 0.05, sy: h, sz: 0.055, color: ALU });
    }
    // L'auget et ses trois feutres (rouge, bleu, noir) ; l'éponge.
    put({ ...ici(0, by - h / 2 - 0.07, 0.06), ...yaw }, { kind: "box", sx: w * 0.7, sy: 0.025, sz: 0.1, color: ALU });
    [["#c22a22", -0.32], ["#1f4fa8", -0.16], ["#1d1f24", 0.02]].forEach(([couleur, dx]) => {
      put({ ...ici(dx as number, by - h / 2 - 0.04, 0.07), ...couche }, { kind: "cylinder", sx: 0.025, sy: 0.14, color: couleur as string });
    });
    put({ ...ici(0.36, by - h / 2 - 0.035, 0.065), ...yaw }, { kind: "box", sx: 0.14, sy: 0.04, sz: 0.06, color: "#2d5c8c" });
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
          : `Bienvenue au standard, ${name} ! Qui demande quoi est écrit sur le tableau blanc d'à côté : clique la ligne qui sonne pour sortir un cordon, puis le poste demandé.`,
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
        calls.add(id, { caller: name, city, dest, reason, line, reste: Math.ceil(PATIENCE_MS / 1000) });
        expiry.set(id, now + PATIENCE_MS);
        setLamp(line, true);
        ctx.broadcast("ring", { line });
      }
    }

    for (const [id, deadline] of expiry) {
      const c = calls.get(id);
      if (!c) continue;
      if (now >= deadline) {
        hangUp(id, false);
        noter({ issue: "impatience", caller: c.caller, dest: c.dest });
        ctx.emit("standard:perdu", { caller: c.caller, city: c.city, dest: c.dest, raison: "impatience" });
        continue;
      }
      // La patience qui reste, à la seconde : le tableau en fait une jauge.
      const reste = Math.ceil((deadline - now) / 1000);
      if (c.reste !== reste) c.reste = reste;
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
      hangUp(callId, false);
      noter({ issue: "mauvais-poste", caller: call.caller, dest: call.dest, vers: post, par: pseudo(from) });
      ctx.emit("standard:perdu", { id: from, caller: call.caller, city: call.city, dest: call.dest, raison: "mauvais-poste" });
      ctx.sendTo(from, "feedback", { ok: false, text: "Mauvais poste : ça coupe net, l'appel est perdu. Relis le tableau !" });
      return;
    }

    const total = scoreUp(from);
    hangUp(callId, true);
    noter({ issue: "patche", caller: call.caller, dest: call.dest, par: pseudo(from) });
    ctx.sendTo(from, "feedback", { ok: true, text: `Branché, la communication passe ! ${total} au compteur.` });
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
