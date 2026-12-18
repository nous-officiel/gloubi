/**
 * Gloubi Idle : une marmite commune à tous les joueurs, qui se remplit toute seule.
 * Le client (touche I) envoie ses intentions (touiller, acheter, voter…) ; le serveur décide et diffuse l'état.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../progression/types.js";
import {
  advance, bougerCours, buy, buyCapacity, buyUpgrade, capacity, click, COURS_PERIODE_S, essenceGain, frapper, FRENZY_MAX,
  FRENZY_WINDOW_MS, fmt, freshState, GLOUBIS_PAR_COIN, levelOf, loadState, MACHINES, QUANTITE_MAX, OFFLINE_CAP_S, prixHT, saisieVente, TAUX_TVA,
  vidange, view,
} from "./game.js";
import { distXZ, ILE, MARMITE, PASSERELLE, STIR_RADIUS_SERVER } from "./lieu.js";

const CLICK_COOLDOWN_MS = 900; // ~1 touillage par seconde et par joueur // ~3 touillages/s max par joueur (un peu sous STIR_EVERY_MS côté client, pour la gigue réseau)
const SAVE_EVERY_S = 10;
const MAX_BUY = 100;
/**
 * Clé de sauvegarde. Changer de clé repart d'une marmite neuve (remise à zéro voulue à l'arrivée
 * de l'Île du Gloubi) ; l'ancienne partie reste en base sous "state", rien n'est effacé.
 */
const SAVE_KEY = "state-v2";

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Un joueur a acheté des machines dans Gloubi Idle (serveur). */
    "idle:achat": { id: string; name: string; machine: string; count: number };
    /** Un joueur a vendu un lot de gloubi coins (`lot`, en GC), passé en compta (montant HT en centimes). */
    "idle:vente": { id: string; name: string; lot: number; ht: number };
    /** Un joueur a frappé des gloubi coins avec les gloubis de la marmite (serveur). */
    "idle:frappe": { id: string; name: string; coins: number };
    /** La marmite a changé de niveau (serveur). */
    "idle:niveau": { level: number };
    /** Les joueurs ont voté la Grande Vidange (prestige) : `essence` = total après la vidange. */
    "idle:vidange": { essence: number; gain: number };
    /**
     * Serveur : un autre plugin puise dans la marmite commune (ex. `solidarite` paie un gréviste
     * en gloubis). On demande une valeur TTC en centimes (`voulu`) ; Gloubi Idle retire ce qu'il
     * faut au cours du moment, dans la limite du stock, et remplit `gloubis` (retirés), `ht`, `tva`
     * (centimes) et `cours`. Rien n'est passé en compta : c'est à l'appelant de le faire, et de
     * rendre les gloubis avec `idle:rendre` si la compta refuse.
     */
    "idle:prelever": { voulu: number; gloubis?: number; ht?: number; tva?: number; cours?: number };
    /** Serveur : remet des gloubis dans la marmite (ex. une écriture refusée après `idle:prelever`). */
    "idle:rendre": { gloubis: number };
    /** Serveur : le cours du moment (gloubis pour 1 €), rempli par Gloubi Idle. */
    "idle:cours": { cours?: number };
    /**
     * Serveur : un autre plugin consomme des gloubis de la marmite commune (ex. `affaires` : le stand
     * de soupe). Tout ou rien : `ok` vaut true si les `gloubis` ont été retirés.
     */
    "idle:payer": { gloubis: number; ok?: boolean };
  }
}

const Buy = z.object({ machine: z.string().max(40), count: z.number().int().min(1).max(MAX_BUY).optional() });

export default function setup(ctx: ServerContext) {
  const state = loadState(ctx.store.get(SAVE_KEY), Date.now());
  // Ce qui a été produit pendant que le serveur était éteint (plafonné, et la marmite refroidit).
  const offline = advance(state, Date.now(), OFFLINE_CAP_S);
  if (offline >= 1) ctx.log(`${fmt(offline)} gloubis produits hors ligne`);

  const lastClick = new Map<string, number>();
  const votes = new Set<string>();
  let level = levelOf(state.total);
  let sinceSync = 0;
  let sinceSave = 0;
  let sinceCours = 0;
  let sinceObjectif = 0;

  // Objectifs de la carte (plugin progression).
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "idle:produire",
      titre: "Remplir la marmite de gloubis",
      detail: "Sur l'Île du Gloubi (touche I) : touiller, acheter des machines. Gloubis produits en tout.",
      cible: 1_000_000 * 10 ** d.prestige,
      unite: "gloubis",
      dessin: "M24 46 L76 46 L72 76 Q50 92 28 76 Z M16 46 L84 46 M20 54 L12 50 M80 54 L88 50 M38 36 Q44 28 38 20 Q34 14 40 8 M52 36 Q58 28 52 20 Q48 14 54 8 M66 36 Q72 28 66 20",
    });
    d.objectifs.push({
      id: "idle:vendre",
      titre: "Vendre des gloubi coins",
      detail: "Onglet Marché de Gloubi Idle : frappe des gloubi coins (100 gloubis = 1 GC), puis vends-les : la vente passe dans GloubiCompta.",
      dessin: "M14 50 L44 18 L84 18 L84 56 L52 88 Z M66 30 A5 5 0 1 1 65.99 30 M34 58 L58 34 M42 66 L66 42",
    });
  });
  // Relance de prestige (plugin progression) : une marmite neuve, sans essence ni machines.
  ctx.on("progression:relance", () => {
    Object.assign(state, freshState(Date.now()));
    votes.clear();
    lastClick.clear();
    level = 1;
    save();
    sync();
  });

  const nameOf = (id: string) => ctx.component("player")?.get(id)?.name ?? "?";
  const connected = () => [...(ctx.component("player")?.entries() ?? [])].length;
  const votesNeeded = () => Math.floor(connected() / 2) + 1;
  /** Joueurs différents qui ont touillé ces 10 dernières secondes. */
  const frenzy = () => {
    const now = Date.now();
    let n = 0;
    for (const t of lastClick.values()) if (now - t < FRENZY_WINDOW_MS) n++;
    return Math.min(FRENZY_MAX, Math.max(1, n));
  };

  const save = () => ctx.store.set(SAVE_KEY, state);
  /** Joueurs qui touillent en ce moment (un clic il y a moins de 0,6 s). */
  const stirrers = () => {
    const now = Date.now();
    return [...lastClick].filter(([, t]) => now - t < 600).map(([id]) => id);
  };
  const snapshot = () => view(state, { frenzy: frenzy(), votes: votes.size, votesNeeded: votesNeeded(), stirrers: stirrers() });
  const nearPot = (id: string) => {
    const t = ctx.component("transform")?.get(id);
    return !!t && distXZ(t, MARMITE) <= STIR_RADIUS_SERVER && Math.abs(t.y - MARMITE.y) < 4;
  };
  const sync = () => ctx.broadcast("state", snapshot());
  const announce = (text: string) => ctx.broadcast("news", { text });

  const checkLevel = () => {
    const now = levelOf(state.total);
    if (now === level) return;
    if (now > level) {
      announce(`🎉 La marmite passe au niveau ${now} !`);
      ctx.emit("idle:niveau", { level: now });
    }
    level = now;
  };

  /** La Grande Vidange : majorité des joueurs connectés, et au moins 1 point d'essence à gagner. */
  const checkVote = () => {
    if (votes.size < votesNeeded() || essenceGain(state) < 1) return;
    const gain = vidangeNow();
    announce(`🌀 Grande Vidange votée ! +${gain} essence de gloubi (${state.essence} en tout, +${state.essence * 2} % de production).`);
  };
  const vidangeNow = () => {
    const gain = vidange(state, Date.now()); // garde l'essence, les fans et le cours
    votes.clear();
    level = 1;
    ctx.broadcast("vidange-fx", { gain });
    ctx.emit("idle:vidange", { essence: state.essence, gain });
    sync();
    save();
    return gain;
  };

  // L'Île du Gloubi : un disque d'herbe solide, son dessous de roche, une passerelle depuis la Place,
  // et un corps invisible pour la marmite (qui elle-même est dessinée par scene3d.ts).
  ctx.on("world:ready", () => {
    const put = (p: { x: number; y: number; z: number; kind: string; sx: number; sy: number; sz?: number; color: string; rot?: number; body?: boolean; glow?: number; invisible?: boolean }) => {
      const id = ctx.world.create();
      const q = p.rot ? { qx: 0, qy: Math.sin(p.rot / 2), qz: 0, qw: Math.cos(p.rot / 2) } : {};
      ctx.component("transform")!.add(id, { x: p.x, y: p.y, z: p.z, ...q });
      const sz = p.sz ?? p.sx;
      if (!p.invisible) ctx.component("shape")?.add(id, { kind: p.kind, sx: p.sx, sy: p.sy, sz, color: p.color, glow: p.glow ?? 0 });
      if (p.body !== false && (p.kind === "box" || p.kind === "cylinder")) {
        ctx.component("body")?.add(id, { shape: p.kind, sx: p.sx, sy: p.sy, sz, mass: 0 });
      }
    };
    const d = ILE.r * 2;
    put({ x: ILE.x, y: ILE.y - 0.5, z: ILE.z, kind: "cylinder", sx: d, sy: 1, color: "#7d5fa8" });
    put({ x: ILE.x, y: ILE.y - 0.97, z: ILE.z, kind: "cylinder", sx: d * 0.92, sy: 0.08, color: "#5e8a4f", body: false });
    put({ x: ILE.x, y: ILE.y - 1 - ILE.r * 0.3, z: ILE.z, kind: "cone", sx: d * 0.85, sy: ILE.r * 0.6, sz: d, color: "#5b4a6e", body: false });
    put({ x: ILE.x, y: ILE.y - 1 - ILE.r * 0.95, z: ILE.z, kind: "cone", sx: 0, sy: ILE.r * 0.7, sz: d * 0.8, color: "#3e3350", body: false });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      put({ x: ILE.x + Math.cos(a) * ILE.r * 0.7, y: ILE.y - 1 - ILE.r * 0.45, z: ILE.z + Math.sin(a) * ILE.r * 0.7, kind: "cone", sx: 0, sy: 2.6, sz: 0.9, color: "#c77dff", glow: 0.9, body: false });
    }
    // Passerelle en bois avec garde-corps.
    const P = PASSERELLE;
    put({ x: P.x, y: -0.2, z: P.z, kind: "box", sx: P.largeur, sy: 0.4, sz: P.longueur, color: "#8a5a33", rot: P.rot });
    for (const side of [-1, 1]) {
      const ox = Math.cos(P.rot) * side * (P.largeur / 2), oz = -Math.sin(P.rot) * side * (P.largeur / 2);
      put({ x: P.x + ox, y: 0.45, z: P.z + oz, kind: "box", sx: 0.15, sy: 0.9, sz: P.longueur, color: "#6b4426", rot: P.rot });
    }
    // Corps de la marmite (invisible) : on ne traverse pas la marmite.
    put({ x: MARMITE.x, y: MARMITE.y + 1, z: MARMITE.z, kind: "cylinder", sx: 3.4, sy: 2, color: "#000000", invisible: true });
  });

  ctx.on("player:join", ({ id }) => ctx.sendTo(id, "state", snapshot()));
  ctx.on("player:leave", ({ id }) => {
    lastClick.delete(id);
    votes.delete(id);
    checkVote(); // un votant de moins à convaincre
  });

  ctx.on("tick", ({ dt }) => {
    advance(state, Date.now());
    checkLevel();
    sinceSync += dt;
    sinceSave += dt;
    sinceCours += dt;
    if (sinceCours >= COURS_PERIODE_S) {
      sinceCours = 0;
      bougerCours(state);
    }
    if (sinceSync >= 0.5) {
      sinceSync = 0;
      sync();
    }
    sinceObjectif += dt;
    if (sinceObjectif >= 2) {
      sinceObjectif = 0;
      ctx.emit("progression:avance", { id: "idle:produire", valeur: state.lifetime });
    }
    if (sinceSave >= SAVE_EVERY_S) {
      sinceSave = 0;
      save();
    }
  });

  ctx.onMessage("click", z.object({}), (from) => {
    const now = Date.now();
    if (now - (lastClick.get(from) ?? 0) < CLICK_COOLDOWN_MS) return;
    if (!nearPot(from)) return; // on touille sur l'Île du Gloubi, pas à distance
    lastClick.set(from, now);
    const name = nameOf(from);
    const gain = click(state, name, frenzy());
    ctx.broadcast("pop", { name, gain }, { except: from });
  });

  ctx.onMessage("buy", Buy, (from, { machine, count = 1 }) => {
    const m = MACHINES.find((x) => x.key === machine);
    if (!m) return;
    const name = nameOf(from);
    const r = buy(state, m, count, name);
    if (!r.ok) return;
    ctx.broadcast("bought", { name, label: m.label, count: r.count });
    ctx.emit("idle:achat", { id: from, name, machine: m.key, count: r.count });
    sync();
    save();
  });

  ctx.onMessage("upgrade", z.object({ key: z.string().max(40) }), (from, { key }) => {
    const name = nameOf(from);
    const u = buyUpgrade(state, key, name);
    if (!u) return;
    announce(`✨ ${name} achète « ${u.label} » : ${u.desc}.`);
    sync();
    save();
  });

  ctx.onMessage("capacity", z.object({}), (from) => {
    const name = nameOf(from);
    if (!buyCapacity(state, name)) return;
    announce(`🍲 ${name} agrandit la marmite : ${fmt(capacity(state))} gloubis max.`);
    sync();
    save();
  });

  ctx.onMessage("vote", z.object({ yes: z.boolean() }), (from, { yes }) => {
    if (yes) votes.add(from);
    else votes.delete(from);
    checkVote();
    sync();
  });

  // Points d'accroche : d'autres plugins puisent dans la marmite (voir `idle:prelever`).
  ctx.on("idle:prelever", (d) => {
    const dispo = Math.floor(state.gloubis);
    if (!(d.voulu > 0) || dispo < 1) return void Object.assign(d, { gloubis: 0, ht: 0, tva: 0, cours: state.cours });
    const htVoulu = Math.round(d.voulu / (1 + TAUX_TVA));
    const gloubis = Math.min(dispo, Math.max(1, Math.ceil((htVoulu * state.cours) / 100)));
    const ht = prixHT(gloubis / GLOUBIS_PAR_COIN, state.cours);
    state.gloubis -= gloubis;
    Object.assign(d, { gloubis, ht, tva: Math.round(ht * TAUX_TVA), cours: state.cours });
    sync();
    save();
  });
  ctx.on("idle:cours", (d) => void (d.cours = state.cours));
  ctx.on("idle:payer", (d) => {
    d.ok = false;
    if (!(d.gloubis > 0) || state.gloubis < d.gloubis) return;
    state.gloubis -= d.gloubis;
    d.ok = true;
  });
  ctx.on("idle:rendre", ({ gloubis }) => {
    if (!(gloubis > 0)) return;
    state.gloubis += gloubis; // même au-delà de la capacité : on rend ce qu'on a pris
    sync();
    save();
  });

  // Frapper des gloubi coins : 100 gloubis de la marmite = 1 GC, taux fixe.
  ctx.onMessage("frapper", z.object({ coins: z.number().int() }), (from, { coins }) => {
    if (!(coins > 0 && coins <= QUANTITE_MAX)) return;
    const name = nameOf(from);
    if (!frapper(state, coins, name)) {
      return ctx.sendTo(from, "sell-error", { text: `Pas assez de gloubis : il en faut ${fmt(coins * GLOUBIS_PAR_COIN)} pour frapper ${fmt(coins)} gloubi coin${coins > 1 ? "s" : ""}.` });
    }
    ctx.broadcast("frappe", { name, coins });
    ctx.emit("idle:frappe", { id: from, name, coins });
    sync();
    save();
  });

  // Vendre un lot de gloubi coins au cours du moment : une vraie vente dans GloubiCompta (plugin compta).
  ctx.onMessage("sell", z.object({ lot: z.number().int() }), (from, { lot }) => {
    if (!(lot > 0 && lot <= QUANTITE_MAX)) return;
    const name = nameOf(from);
    if (state.coins < lot) return ctx.sendTo(from, "sell-error", { text: `Il faut ${fmt(lot)} gloubi coins pour en vendre autant : frappe-les d'abord.` });
    const today = new Date().toISOString().slice(0, 10);
    const { ht, tva, saisie } = saisieVente(lot, state.cours, name, today);
    const d: GameEvents["compta:enregistrer"] = { saisie, auteur: "Gloubi Idle" };
    ctx.emit("compta:enregistrer", d);
    if (!d.resultat) return ctx.sendTo(from, "sell-error", { text: "Le logiciel de compta n'est pas là : vente impossible." });
    if (!d.resultat.ok) return ctx.sendTo(from, "sell-error", { text: `La compta refuse la vente : ${d.resultat.erreur}` });
    state.coins -= lot;
    ctx.broadcast("sold", { name, lot, ttc: ht + tva });
    ctx.emit("idle:vente", { id: from, name, lot, ht });
    ctx.emit("progression:avance", { id: "idle:vendre", valeur: 1, par: name });
    sync();
    save();
  });
}
