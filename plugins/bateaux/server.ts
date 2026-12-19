/**
 * Des bateaux pour traverser la mer : voiliers et jet-skis.
 *
 * - Les bateaux libres sont des entités (`navire`) amarrées autour de l'Île Sauvage, au Port et au
 *   Caillou du Bout du Monde (lieux.ts). E à côté : on embarque.
 * - À bord, il n'y a plus d'entité bateau : la boule du joueur devient la coque (`aBord`). C'est
 *   physics qui la simule et la prédit chez le joueur ; nous lui disons seulement quelles vitesses
 *   imposer (conduite.ts, regles.ts : flottaison, vent, barre). Tout le reste du jeu continue de
 *   voir un joueur ordinaire (combat, bestioles, caméra).
 * - E à nouveau : on débarque (sur la terre ou le ponton s'il y en a à côté, sinon debout sur le
 *   pont), et le bateau reste là. Un bateau abandonné au large finit par disparaître ; chaque
 *   amarre retrouve un bateau quand le sien est parti.
 * - Le tour du monde : quitter l'île, toucher le Caillou (aux antipodes), revenir. Chronométré,
 *   record par joueur (à la voile, ou en jet-ski), et un objectif de la carte.
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../boss/types.js";
import type {} from "../combat/types.js";
import { MER } from "../ile-sauvage/terrain.js";
import { altitude, haut, LOIN, PLANETE, planetiser, type Pose } from "../physics/planete.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import type {} from "../render/types.js";
import { type Bord, conducteur } from "./conduite.js";
import { AMARRES, auCaillou, CAILLOU, DEMI_TOUR, ENSEIGNE, LANTERNE, LARGE, PRES_DU_CAILLOU } from "./lieux.js";
import { FLOTTE, type Sorte } from "./regles.js";
import "./types.js";

/** Distance (m) pour embarquer avec E (les pontons du Port sont hauts). */
export const PORTEE = 7;
/** La coque d'un bateau libre : une boîte où l'on peut se tenir (largeur, hauteur, longueur). */
const COQUE: Record<Sorte, [number, number, number]> = { voilier: [2.5, 0.5, 6.6], jetski: [1.5, 0.5, 3.7] };
/** Une amarre vide depuis tant de secondes retrouve un bateau. */
const RETOUR = 40;
/** Un bateau laissé hors d'une amarre, sans personne à moins de LOIN_DE_TOUS m, disparaît après tant de secondes. */
const ABANDON = 240;
const LOIN_DE_TOUS = 80;
/** Rayon du joueur (sa boule), pour le poser debout. */
const BOULE = 0.54;

interface Libre {
  sorte: Sorte;
  /** Secondes sans personne autour (seulement hors d'une amarre). */
  seul: number;
}

interface Tour {
  /** Quand il a quitté l'île (ms), 0 = pas parti. */
  parti: number;
  /** Il a embarqué (ou est repassé) près de l'île : un tour commence là, pas au Caillou. */
  pret: boolean;
  caillou: boolean;
  /** Il a touché un jet-ski pendant ce tour. */
  jet: boolean;
}

export interface Records {
  voile?: number;
  jet?: number;
}

/** « 4 min 07 s ». */
export function duree(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

const quat = (lacet: number) => {
  const q = Quaternion.RotationYawPitchRoll(lacet, 0, 0);
  return { qx: q.x, qy: q.y, qz: q.z, qw: q.w };
};

export default function setup(ctx: ServerContext) {
  const navires = ctx.defineComponent("navire", { sorte: "string", teinte: "string" });
  const bords = ctx.defineComponent("aBord", { sorte: "string", teinte: "string", voile: "boolean" });
  ctx.defineInput("navire", { barre: "float32", gaz: "float32" });

  const T = () => ctx.component("transform")!;
  const libres = new Map<string, Libre>();
  const tours = new Map<string, Tour>();
  /** Où était chaque joueur embarqué au pas d'avant (pour laisser son bateau s'il est téléporté). */
  const avant = new Map<string, Pose>();

  // La boule d'un joueur embarqué est conduite comme un bateau (le client fait pareil : prédiction).
  ctx.emit("physics:conducteur", {
    conduire: conducteur({
      bord: (id) => bords.get(id) as Bord | undefined,
      commande: (id) => ctx.input("navire", id),
    }),
  });

  // --- Les amarres ------------------------------------------------------------------------------

  const amarres = AMARRES.map((a) => ({
    ...a,
    pose: a.caillou ? auCaillou(a.x, FLOTTE, a.z, a.cap, true) : planetiser({ x: a.x, y: MER + FLOTTE, z: a.z, ...quat(a.cap) }),
    vide: RETOUR,
  }));

  function poser(sorte: Sorte, teinte: string, p: Pose): string {
    const id = ctx.world.create();
    T().add(id, { x: p.x, y: p.y, z: p.z, qx: p.qx ?? 0, qy: p.qy ?? 0, qz: p.qz ?? 0, qw: p.qw ?? 1 });
    navires.add(id, { sorte, teinte });
    const [sx, sy, sz] = COQUE[sorte];
    ctx.component("body")?.add(id, { shape: "box", sx, sy, sz, mass: 0, friction: 0.9 });
    libres.set(id, { sorte, seul: 0 });
    return id;
  }

  ctx.on("world:ready", () => {
    // Le Caillou du Bout du Monde.
    const shapes = ctx.component("shape");
    for (const b of CAILLOU) {
      const id = ctx.world.create();
      T().add(id, auCaillou(b.x, b.y, b.z, b.rot ?? 0));
      shapes?.add(id, { kind: b.kind, sx: b.sx, sy: b.sy, sz: b.sz, color: b.color, glow: b.glow ?? 0 });
      if (b.solide) ctx.component("body")?.add(id, { shape: b.kind, sx: b.sx, sy: b.sy, sz: b.sz, mass: 0, friction: 0.9 });
    }
    {
      const id = ctx.world.create();
      T().add(id, auCaillou(LANTERNE.x, LANTERNE.y, LANTERNE.z));
      ctx.component("lumiere")?.add(id, { couleur: "#ffe2a0", portee: 30, intensite: 1.6, dy: 0 });
    }
    {
      const id = ctx.world.create();
      T().add(id, auCaillou(ENSEIGNE.x, ENSEIGNE.y, ENSEIGNE.z));
      ctx.component("etiquette")?.add(id, { texte: ENSEIGNE.texte, taille: 1.6, couleur: "#ffe9a8" });
    }
    for (const a of amarres) {
      poser(a.sorte, a.teinte, a.pose);
      a.vide = 0;
    }
    ctx.log(`bateaux : ${amarres.length} bateaux amarrés`);
  });

  // --- Embarquer, débarquer ---------------------------------------------------------------------

  const u = { x: 0, y: 0, z: 0 };
  /** La pose d'un bateau à flot ici, droit, avec le cap de la rotation `t`. */
  function aFlot(t: Pose): Pose {
    haut(t.x, t.y, t.z, u);
    const k = FLOTTE - altitude(t.x, t.y, t.z);
    return { x: t.x + u.x * k, y: t.y + u.y * k, z: t.z + u.z * k, qx: t.qx ?? 0, qy: t.qy ?? 0, qz: t.qz ?? 0, qw: t.qw ?? 1 };
  }

  function embarquer(id: string, bateau: string): boolean {
    const libre = libres.get(bateau);
    const n = navires.get(bateau);
    const b = T().get(bateau);
    const t = T().get(id);
    if (!libre || !n || !b || !t || bords.has(id) || !ctx.component("player")!.has(id)) return false;
    if (Math.hypot(t.x - b.x, t.y - b.y, t.z - b.z) > PORTEE + 1.5) return false;
    const vie = ctx.component("vie")?.get(id);
    if (vie && vie.pv <= 0) return false;
    Object.assign(t, { x: b.x, y: b.y, z: b.z, qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw });
    libres.delete(bateau);
    ctx.world.destroy(bateau);
    bords.add(id, { sorte: n.sorte, teinte: n.teinte, voile: false });
    avant.set(id, { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw });
    const tour = tours.get(id);
    if (tour?.parti && n.sorte === "jetski") tour.jet = true;
    ctx.emit("bateaux:bord", { id, aBord: true, sorte: n.sorte });
    return true;
  }

  /** Un endroit sec où poser le pied à côté du bateau (terre, ponton, pont d'un autre), s'il y en a. */
  function pied(id: string, t: Pose): { x: number; y: number; z: number } | undefined {
    haut(t.x, t.y, t.z, u);
    // Deux horizontales d'ici.
    let ax = u.y;
    let ay = -u.x;
    let az = 0;
    let l = Math.hypot(ax, ay);
    if (l < 1e-3) [ax, ay, az, l] = [0, u.z, -u.y, Math.hypot(u.z, u.y)];
    [ax, ay, az] = [ax / l, ay / l, az / l];
    const bx = u.y * az - u.z * ay;
    const by = u.z * ax - u.x * az;
    const bz = u.x * ay - u.y * ax;
    for (const r of [2.4, 3.6, 5, 6.5]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const dx = (ax * Math.cos(a) + bx * Math.sin(a)) * r;
        const dy = (ay * Math.cos(a) + by * Math.sin(a)) * r;
        const dz = (az * Math.cos(a) + bz * Math.sin(a)) * r;
        const q: Parameters<typeof ctx.emit<"physics:raycast">>[1] = {
          from: { x: t.x + dx + u.x * 4, y: t.y + dy + u.y * 4, z: t.z + dz + u.z * 4 },
          to: { x: t.x + dx - u.x * 2, y: t.y + dy - u.y * 2, z: t.z + dz - u.z * 2 },
          ignore: [id],
        };
        ctx.emit("physics:raycast", q);
        const h = q.hit;
        if (!h || altitude(h.x, h.y, h.z) < 0.3 || h.nx * u.x + h.ny * u.y + h.nz * u.z < 0.6) continue;
        return { x: h.x + u.x * (BOULE + 0.15), y: h.y + u.y * (BOULE + 0.15), z: h.z + u.z * (BOULE + 0.15) };
      }
    }
    return undefined;
  }

  /** Le joueur quitte son bateau, qui reste à `ou` (par défaut : là où il est). `pied` : le poser à côté. */
  function debarquer(id: string, ou?: Pose, aPied = true) {
    const b = bords.get(id);
    if (!b) return;
    const t = T().get(id);
    const la = ou ?? t;
    bords.remove(id);
    avant.delete(id);
    if (la && altitude(la.x, la.y, la.z) < 8) {
      const p = aFlot(la);
      if (aPied && t) {
        const sec = pied(id, p);
        haut(p.x, p.y, p.z, u);
        // Sinon, debout sur le pont.
        const h = COQUE[b.sorte as Sorte][1] / 2 + BOULE + 0.1;
        Object.assign(t, sec ?? { x: p.x + u.x * h, y: p.y + u.y * h, z: p.z + u.z * h });
      }
      poser(b.sorte as Sorte, b.teinte, p);
    }
    ctx.emit("bateaux:bord", { id, aBord: false, sorte: b.sorte });
  }

  ctx.onMessage("embarquer", z.object({ id: z.string().max(64) }), (from, { id }) => void embarquer(from, id));
  ctx.onMessage("debarquer", z.object({}), (from) => debarquer(from));

  ctx.on("player:leave", ({ id }) => {
    debarquer(id, undefined, false);
    tours.delete(id);
  });

  // --- Le tour du monde -------------------------------------------------------------------------

  const records = (compte: string) => ctx.store.get<Records>(`record:${compte}`) ?? {};
  const meilleurs = () => ctx.store.get<{ voile?: { nom: string; ms: number }; jet?: { nom: string; ms: number } }>("meilleurs") ?? {};

  ctx.on("player:join", ({ id, compte }) => {
    ctx.sendTo(id, "records", { miens: records(compte), meilleurs: meilleurs() });
  });
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = records(de);
    const b = records(vers);
    const min = (x?: number, y?: number) => (x === undefined ? y : y === undefined ? x : Math.min(x, y));
    ctx.store.set(`record:${vers}`, { voile: min(a.voile, b.voile), jet: min(a.jet, b.jet) }, { vite: true });
    ctx.store.delete(`record:${de}`, { vite: true });
  });

  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "bateaux:tour",
      titre: "Faire le tour du monde en bateau",
      detail: "Embarque sur un voilier ou un jet-ski au bord de l'Île Sauvage (E), va jusqu'au Caillou du Bout du Monde, aux antipodes, et reviens à l'île.",
      cible: 1 + d.prestige,
      unite: "tours",
      dessin: "M14 70 L86 70 L74 86 L26 86 Z M50 70 L50 12 M50 14 L80 60 L50 60 M50 24 L28 60 L50 60",
    });
  });

  /** Distance au pôle nord, le long de la mer (m). */
  function arc(t: { x: number; y: number; z: number }): number {
    if (!PLANETE) return Math.hypot(t.x, t.z);
    haut(t.x, t.y, t.z, u);
    return Math.acos(Math.max(-1, Math.min(1, u.y))) * PLANETE.rayon;
  }

  function suivreTour(id: string, t: { x: number; y: number; z: number }, sorte: string) {
    let tour = tours.get(id);
    if (!tour) tours.set(id, (tour = { parti: 0, pret: false, caillou: false, jet: false }));
    const d = arc(t);
    const now = Date.now();
    if (!tour.parti) {
      if (d <= LARGE) tour.pret = true;
      else if (tour.pret) {
        Object.assign(tour, { parti: now, caillou: false, jet: sorte === "jetski" });
        ctx.sendTo(id, "tour", { etat: "parti", depuis: 0 });
      }
      return;
    }
    if (sorte === "jetski") tour.jet = true;
    if (!tour.caillou) {
      if (d < LARGE - 25) {
        tour.parti = 0;
        ctx.sendTo(id, "tour", { etat: "rentre" });
      } else if (d > DEMI_TOUR - PRES_DU_CAILLOU) {
        tour.caillou = true;
        ctx.sendTo(id, "tour", { etat: "caillou", depuis: now - tour.parti });
      }
      return;
    }
    if (d > LARGE) return;
    // Bouclé !
    const ms = now - tour.parti;
    const voile = !tour.jet;
    tour.parti = 0;
    tour.caillou = false;
    const compte = ctx.compte(id);
    const nom = ctx.component("player")!.get(id)?.name ?? "?";
    const cle = voile ? "voile" : "jet";
    let record = false;
    if (compte) {
      const r = records(compte);
      if (r[cle] === undefined || ms < r[cle]) {
        record = true;
        ctx.store.set(`record:${compte}`, { ...r, [cle]: ms }, { vite: true });
      }
    }
    const m = meilleurs();
    const duMonde = m[cle] === undefined || ms < m[cle].ms;
    if (duMonde) ctx.store.set("meilleurs", { ...m, [cle]: { nom, ms } }, { vite: true });
    ctx.sendTo(id, "tour", { etat: "boucle", ms, voile, record, duMonde });
    ctx.broadcast("records", { meilleurs: meilleurs() });
    if (compte) ctx.sendTo(id, "records", { miens: records(compte), meilleurs: meilleurs() });
    ctx.emit("chat:annonce", {
      texte: `${voile ? "⛵" : "🚤"} ${nom} a bouclé le tour du monde ${voile ? "à la voile" : "en jet-ski"} en ${duree(ms)}${duMonde ? " : record du monde !" : record ? " (son record)" : ""}`,
    });
    ctx.emit("progression:avance", { id: "bateaux:tour", ajoute: 1, par: nom });
    ctx.emit("bateaux:tour", { id, nom, ms, voile, record });
  }

  // --- À chaque pas -----------------------------------------------------------------------------

  let seconde = 0;
  ctx.on("tick", ({ dt }) => {
    const transforms = T();
    for (const [id, b] of bords.entries()) {
      const t = transforms.get(id);
      if (!t) continue;
      const etait = avant.get(id);
      // Téléporté (mort, Rayon du phare, salle d'un boss…) : le bateau reste où il était.
      const horsMonde = PLANETE && Math.hypot(t.x - PLANETE.x, t.y - PLANETE.y, t.z - PLANETE.z) > PLANETE.rayon * LOIN;
      if (horsMonde || altitude(t.x, t.y, t.z) > 25 || (etait && Math.hypot(t.x - etait.x, t.y - etait.y, t.z - etait.z) > 30)) {
        debarquer(id, etait, false);
        tours.delete(id);
        continue;
      }
      if (etait) Object.assign(etait, { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw });
      // La voile : Z la hisse, S l'affale.
      if (b.sorte === "voilier") {
        const gaz = ctx.input("navire", id)?.gaz ?? 0;
        if (gaz > 0.5 && !b.voile) b.voile = true;
        else if (gaz < -0.5 && b.voile) b.voile = false;
      }
      suivreTour(id, t, b.sorte);
    }

    if ((seconde += dt) < 1) return;
    seconde -= 1;
    const joueurs: Array<{ x: number; y: number; z: number }> = [];
    for (const id of ctx.world.query("player", "transform")) joueurs.push(transforms.get(id)!);
    const pres = (p: { x: number; y: number; z: number }, d: number) => joueurs.some((j) => Math.hypot(j.x - p.x, j.y - p.y, j.z - p.z) < d);
    // Chaque amarre retrouve un bateau quand le sien est parti depuis un moment.
    const occupee = new Set<string>();
    for (const a of amarres) {
      let prise = false;
      for (const id of libres.keys()) {
        const t = transforms.get(id);
        if (!t || Math.hypot(t.x - a.pose.x, t.y - a.pose.y, t.z - a.pose.z) > 5) continue;
        prise = true;
        occupee.add(id);
      }
      // Quelqu'un manœuvre juste là : on attend qu'il s'éloigne.
      if (prise || pres(a.pose, 9)) a.vide = prise ? 0 : Math.min(a.vide, RETOUR - 5);
      else if ((a.vide += 1) >= RETOUR) {
        poser(a.sorte, a.teinte, a.pose);
        a.vide = 0;
      }
    }
    // Les bateaux laissés au large rentrent tout seuls (ils disparaissent) quand plus personne n'est là.
    for (const [id, l] of libres) {
      const t = transforms.get(id);
      if (!t) {
        libres.delete(id);
        continue;
      }
      if (occupee.has(id) || pres(t, LOIN_DE_TOUS)) l.seul = 0;
      else if ((l.seul += 1) >= ABANDON) {
        libres.delete(id);
        ctx.world.destroy(id);
      }
    }
  });
}
