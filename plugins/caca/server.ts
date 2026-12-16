/**
 * Le gros caca, côté serveur : il le bâtit sur la Place au démarrage (des formes du plugin render,
 * des corps immobiles du plugin physics pour grimper dessus), sent qui marche dedans (lui ou une
 * crotte du chat, voir minet.ts), fait puer les joueurs et refile la puanteur à ceux qui se collent.
 */
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { CACA, CONTAGION, ETAGES, MARRON, MARRON_CLAIR, POINTE, PUANTEUR, contagion, touche } from "./forme.js";
import { installerChat } from "./minet.js";
import "./types.js";

type Forme = { kind: string; sx: number; sy: number; sz: number; color: string; glow?: number };
type Piece = { x: number; y: number; z: number; lacet?: number; forme: Forme; corps?: { sx: number; sy: number } };

/** Le caca regarde le centre de la Place, là où l'on apparaît. */
const LACET = Math.atan2(-CACA.x, -CACA.z);

/** Toutes les pièces, dans le repère du caca (x, z autour de son axe, y depuis le sol). */
export function pieces(): Piece[] {
  const p: Piece[] = [];
  ETAGES.forEach((e, i) => {
    const couleur = i % 2 ? MARRON_CLAIR : MARRON;
    // Le tore : `sx` est le diamètre de son cercle central, `sy` l'épaisseur du boudin.
    p.push({ x: 0, y: e.y, z: 0, forme: { kind: "torus", sx: e.d - e.e, sy: e.e, sz: e.d - e.e, color: couleur }, corps: { sx: e.d - 0.25, sy: e.e } });
    p.push({ x: 0, y: e.y, z: 0, forme: { kind: "ellipsoid", sx: e.d - e.e, sy: e.e * 0.95, sz: e.d - e.e, color: couleur } });
  });
  p.push({ x: 0.08, y: POINTE.y, z: 0, lacet: 0.4, forme: { kind: "cone", sx: POINTE.d, sy: POINTE.h, sz: 0.12, color: MARRON_CLAIR }, corps: { sx: POINTE.d * 0.6, sy: POINTE.h } });

  // Une tête d'émoji, tournée vers le centre de la Place : deux yeux sur le troisième étage, un sourire sur le deuxième.
  const devant = (etage: number, angle: number, dy: number, enfonce: number) => {
    const e = ETAGES[etage]!;
    const r = e.d / 2 - enfonce;
    return { x: Math.sin(angle) * r, y: e.y + dy, z: Math.cos(angle) * r };
  };
  for (const cote of [-1, 1]) {
    const a = cote * 0.36;
    p.push({ ...devant(2, a, 0.05, 0.12), lacet: a, forme: { kind: "ellipsoid", sx: 0.5, sy: 0.62, sz: 0.3, color: "#ffffff" } });
    p.push({ ...devant(2, a, 0.0, 0.0), lacet: a, forme: { kind: "sphere", sx: 0.24, sy: 0.24, sz: 0.24, color: "#1b1b1b" } });
    p.push({ ...devant(2, a * 0.98, 0.07, -0.08), lacet: a, forme: { kind: "sphere", sx: 0.08, sy: 0.08, sz: 0.08, color: "#ffffff", glow: 0.6 } });
  }
  p.push({ ...devant(1, 0, -0.05, 0.12), forme: { kind: "ellipsoid", sx: 1.1, sy: 0.38, sz: 0.3, color: "#2a0e0e" } });
  p.push({ ...devant(1, 0, -0.12, 0.05), forme: { kind: "ellipsoid", sx: 0.55, sy: 0.16, sz: 0.18, color: "#e05a7a" } });
  return p;
}

export default function setup(ctx: ServerContext) {
  const cacas = ctx.defineComponent("caca", { marches: "uint32" });
  const pues = ctx.defineComponent("pue", { reste: "float32" });
  let total = ctx.store.get<number>("marches") ?? 0;
  let caca: string | undefined;
  const chat = installerChat(ctx);

  ctx.on("world:ready", () => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    const cos = Math.cos(LACET);
    const sin = Math.sin(LACET);
    pieces().forEach((piece, i) => {
      // Dans le repère du monde : tourné vers le centre, posé en CACA.
      const x = CACA.x + piece.x * cos + piece.z * sin;
      const z = CACA.z - piece.x * sin + piece.z * cos;
      const lacet = LACET + (piece.lacet ?? 0);
      const id = ctx.world.create();
      t.add(id, { x, y: piece.y, z, qx: 0, qy: Math.sin(lacet / 2), qz: 0, qw: Math.cos(lacet / 2) });
      shapes?.add(id, { glow: 0, ...piece.forme });
      if (piece.corps) bodies?.add(id, { shape: "cylinder", sx: piece.corps.sx, sy: piece.corps.sy, sz: piece.corps.sx, mass: 0, friction: 0.9 });
      if (i === 0) {
        caca = id;
        cacas.add(id, { marches: total });
      }
    });
    ctx.log(`un gros caca trône sur la Place (piétiné ${total} fois)`);
  });

  /** Qui touche le caca en ce moment, et quand il a marché dedans pour la dernière fois (ms). */
  const dedans = new Set<string>();
  const derniere = new Map<string, number>();

  const puer = (id: string, reste: number) => {
    const p = pues.get(id);
    if (p) p.reste = Math.max(p.reste, reste);
    else pues.add(id, { reste });
  };

  ctx.on("player:leave", ({ id }) => {
    dedans.delete(id);
    derniere.delete(id);
  });

  ctx.on("tick", ({ dt }) => {
    const transforms = ctx.component("transform")!;
    const joueurs = [...ctx.world.query("player", "transform")];
    const maintenant = Date.now();

    for (const id of joueurs) {
      const tr = transforms.get(id)!;
      if (!touche(tr.x, tr.y, tr.z) && !chat.dansUneCrotte(tr.x, tr.y, tr.z)) {
        dedans.delete(id);
        continue;
      }
      if (dedans.has(id)) {
        puer(id, PUANTEUR); // tant qu'on reste dedans, on ne se lave pas
        continue;
      }
      dedans.add(id);
      puer(id, PUANTEUR);
      // Un frôlement qui tremble au bord ne compte qu'une fois.
      if (maintenant - (derniere.get(id) ?? 0) < 3000) continue;
      derniere.set(id, maintenant);
      total++;
      ctx.store.set("marches", total);
      const c = caca ? cacas.get(caca) : undefined;
      if (c) c.marches = total;
      ctx.broadcast("marche", { id });
      ctx.emit("caca:marche", { id, total });
    }

    // La puanteur se refile entre joueurs collés, puis s'évapore.
    for (const a of joueurs) {
      const pa = pues.get(a);
      if (!pa) continue;
      const ta = transforms.get(a)!;
      for (const b of joueurs) {
        if (b === a) continue;
        const tb = transforms.get(b)!;
        if (Math.hypot(ta.x - tb.x, ta.y - tb.y, ta.z - tb.z) > CONTAGION) continue;
        const avant = pues.get(b)?.reste ?? 0;
        const apres = contagion(pa.reste, avant);
        if (apres > avant) {
          puer(b, apres);
          if (avant <= 0) ctx.broadcast("contagion", { de: a, vers: b });
        }
      }
    }
    for (const [id, p] of [...pues.entries()]) {
      p.reste -= dt;
      if (p.reste <= 0) pues.remove(id);
    }
  });
}
