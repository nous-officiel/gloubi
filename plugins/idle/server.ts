/**
 * Gloubi Idle : une marmite commune à tous les joueurs, qui se remplit toute seule.
 * Le client (touche I) envoie ses intentions (touiller, acheter, voter…) ; le serveur décide et diffuse l'état.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import {
  advance, bougerCours, buy, buyCapacity, buyUpgrade, capacity, click, COURS_PERIODE_S, essenceGain, FRENZY_MAX, FRENZY_WINDOW_MS,
  fmt, levelOf, loadState, LOTS, MACHINES, OFFLINE_CAP_S, saisieVente, vidange, view,
} from "./game.js";

const CLICK_COOLDOWN_MS = 80; // ~12 clics/s max par joueur
const SAVE_EVERY_S = 10;
const MAX_BUY = 100;

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Un joueur a acheté des machines dans Gloubi Idle (serveur). */
    "idle:achat": { id: string; name: string; machine: string; count: number };
    /** Un joueur a vendu un lot de gloubis, passé en compta (montant HT en centimes). */
    "idle:vente": { id: string; name: string; lot: number; ht: number };
    /** La marmite a changé de niveau (serveur). */
    "idle:niveau": { level: number };
    /** Les joueurs ont voté la Grande Vidange (prestige) : `essence` = total après la vidange. */
    "idle:vidange": { essence: number; gain: number };
  }
}

const Buy = z.object({ machine: z.string().max(40), count: z.number().int().min(1).max(MAX_BUY).optional() });

export default function setup(ctx: ServerContext) {
  const state = loadState(ctx.store.get("state"), Date.now());
  // Ce qui a été produit pendant que le serveur était éteint (plafonné, et la marmite refroidit).
  const offline = advance(state, Date.now(), OFFLINE_CAP_S);
  if (offline >= 1) ctx.log(`${fmt(offline)} gloubis produits hors ligne`);

  const lastClick = new Map<string, number>();
  const votes = new Set<string>();
  let level = levelOf(state.total);
  let sinceSync = 0;
  let sinceSave = 0;
  let sinceCours = 0;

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

  const save = () => ctx.store.set("state", state);
  const snapshot = () => view(state, { frenzy: frenzy(), votes: votes.size, votesNeeded: votesNeeded() });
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
    ctx.emit("idle:vidange", { essence: state.essence, gain });
    sync();
    save();
    return gain;
  };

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
    if (sinceSave >= SAVE_EVERY_S) {
      sinceSave = 0;
      save();
    }
  });

  ctx.onMessage("click", z.object({}), (from) => {
    const now = Date.now();
    if (now - (lastClick.get(from) ?? 0) < CLICK_COOLDOWN_MS) return;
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

  // Vendre un lot de gloubis au cours du moment : une vraie vente dans GloubiCompta (plugin compta).
  ctx.onMessage("sell", z.object({ lot: z.number().int() }), (from, { lot }) => {
    if (!LOTS.includes(lot)) return;
    const name = nameOf(from);
    if (state.gloubis < lot) return ctx.sendTo(from, "sell-error", { text: `Il faut ${fmt(lot)} gloubis pour vendre ce lot.` });
    const today = new Date().toISOString().slice(0, 10);
    const { ht, tva, saisie } = saisieVente(lot, state.cours, name, today);
    const d: GameEvents["compta:enregistrer"] = { saisie, auteur: "Gloubi Idle" };
    ctx.emit("compta:enregistrer", d);
    if (!d.resultat) return ctx.sendTo(from, "sell-error", { text: "Le logiciel de compta n'est pas là : vente impossible." });
    if (!d.resultat.ok) return ctx.sendTo(from, "sell-error", { text: `La compta refuse la vente : ${d.resultat.erreur}` });
    state.gloubis -= lot;
    ctx.broadcast("sold", { name, lot, ttc: ht + tva });
    ctx.emit("idle:vente", { id: from, name, lot, ht });
    sync();
    save();
  });
}
