/**
 * Gloubi Idle : une marmite commune à tous les joueurs, qui se remplit toute seule.
 * Le client (touche I) envoie « click » et « buy » ; le serveur décide et diffuse l'état.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { advance, buy, click, fmt, loadState, LOTS, MACHINES, OFFLINE_CAP_S, saisieVente, view } from "./game.js";

const CLICK_COOLDOWN_MS = 80; // ~12 clics/s max par joueur
const SAVE_EVERY_S = 10;
const MAX_BUY = 100;

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Un joueur a acheté des machines dans Gloubi Idle (serveur). */
    "idle:achat": { id: string; name: string; machine: string; count: number };
    /** Un joueur a vendu un lot de gloubis, passé en compta (montant HT en centimes). */
    "idle:vente": { id: string; name: string; lot: number; ht: number };
  }
}

const Buy = z.object({ machine: z.string().max(40), count: z.number().int().min(1).max(MAX_BUY).optional() });

export default function setup(ctx: ServerContext) {
  const state = loadState(ctx.store.get("state"), Date.now());
  // Ce qui a été produit pendant que le serveur était éteint (plafonné).
  const offline = advance(state, Date.now(), OFFLINE_CAP_S);
  if (offline >= 1) ctx.log(`${fmt(offline)} gloubis produits hors ligne`);

  const lastClick = new Map<string, number>();
  let sinceSync = 0;
  let sinceSave = 0;

  const save = () => ctx.store.set("state", state);
  const sync = () => ctx.broadcast("state", view(state));
  const nameOf = (id: string) => ctx.component("player")?.get(id)?.name ?? "?";

  ctx.on("player:join", ({ id }) => ctx.sendTo(id, "state", view(state)));
  ctx.on("player:leave", ({ id }) => {
    lastClick.delete(id);
  });

  ctx.on("tick", ({ dt }) => {
    advance(state, Date.now());
    sinceSync += dt;
    sinceSave += dt;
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
    const gain = click(state, name);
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

  // Vendre un lot de gloubis : une vraie vente dans GloubiCompta (plugin compta).
  ctx.onMessage("sell", z.object({ lot: z.number().int() }), (from, { lot }) => {
    if (!LOTS.includes(lot)) return;
    const name = nameOf(from);
    if (state.gloubis < lot) return ctx.sendTo(from, "sell-error", { text: `Il faut ${fmt(lot)} gloubis pour vendre ce lot.` });
    const today = new Date().toISOString().slice(0, 10);
    const { ht, tva, saisie } = saisieVente(lot, name, today);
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
