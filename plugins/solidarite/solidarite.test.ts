import { describe, expect, it, vi } from "vitest";
import type { Saisie } from "../compta/livre.js";
import { compteSalarie as compteSalaires } from "../salaires/server.js";
import { REGLAGES, allocation, compteSalarie } from "./regles.js";
import setup from "./server.js";

/** Un faux monde : composants en mémoire, une compta réduite à des soldes, une marmite. */
function monde({ marmite = true } = {}) {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => (m.set(id, { ...(m.get(id) ?? {}), ...init }), m.get(id)!),
      get: (id: string) => m.get(id),
      has: (id: string) => m.has(id),
      entries: () => m.entries(),
    };
  };
  const soldes: Record<string, number> = {};
  const saisies: Saisie[] = [];
  const persistant = new Map<string, unknown>();
  const handlers = new Map<string, (from: string, p: unknown) => void>();
  const listeners = new Map<string, Array<(d: never) => void>>();
  const gloubis = { stock: 0, cours: 1000 }; // 1000 gloubis pour 1 € HT
  const ctx = {
    name: "solidarite",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    onMessage: (type: string, _s: unknown, fn: (from: string, p: unknown) => void) => void handlers.set(type, fn),
    store: { get: (k: string) => persistant.get(k), set: (k: string, v: unknown) => void persistant.set(k, structuredClone(v)) },
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        const s = d.saisie as Saisie;
        saisies.push(s);
        for (const l of s.lignes) soldes[l.compte] = (soldes[l.compte] ?? 0) + l.debit - l.credit;
        d.resultat = { ok: true, id: `E${saisies.length}` };
      }
      if (ev === "compta:soldes") for (const c of d.comptes as string[]) (d.soldes as Record<string, number>)[c] = soldes[c] ?? 0;
      if (ev === "idle:prelever" && marmite) {
        const ht = Math.round((d.voulu as number) / 1.2);
        const n = Math.min(gloubis.stock, Math.ceil((ht * gloubis.cours) / 100));
        const vrai = Math.round((n * 100) / gloubis.cours);
        gloubis.stock -= n;
        Object.assign(d, { gloubis: n, ht: vrai, tva: Math.round(vrai * 0.2), cours: gloubis.cours });
      }
      if (ev === "idle:rendre") gloubis.stock += d.gloubis as number;
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: { query: (name: string) => [...(comps.get(name)?.keys() ?? [])] },
  };
  setup(ctx as never);
  /** Un joueur ; `du` > 0 : en grève pour impayés, et la compta lui doit `du`. */
  const joueur = (id: string, name: string, du = 0, x = 0) => {
    store("player").add(id, { name });
    store("transform").add(id, { x, y: 0, z: 0 });
    store("salarie").add(id, { du, greve: du > 0, motif: du > 0 ? "impaye" : "" });
    soldes[compteSalarie(name)] = -du;
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t++) ctx.emit("tick", { dt: 1, tick: 0 });
  };
  const envoyer = (from: string, type: string, p: unknown) => handlers.get(type)!(from, p);
  return { ctx, joueur, tick, envoyer, soldes, saisies, gloubis };
}

describe("solidarite", () => {
  it("retrouve le même compte 421 que le plugin salaires", () => {
    for (const nom of ["Mme Lefèvre", "Jean-Éric", "", "ÇA_VA?"]) expect(compteSalarie(nom)).toBe(compteSalaires(nom));
  });

  it("l'allocation vaut 20 % du dû, au moins 1 €, jamais plus que le dû", () => {
    expect(allocation(10_000)).toBe(2_000);
    expect(allocation(300)).toBe(100);
    expect(allocation(40)).toBe(40);
  });

  it("banque vide : l'État verse l'activité partielle toutes les 30 s, en compta", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_000);
    m.tick(REGLAGES.intervalle - 1);
    expect(m.saisies).toHaveLength(0);
    m.tick(1);
    expect(m.saisies).toHaveLength(1);
    expect(m.saisies[0]!.lignes).toEqual([
      expect.objectContaining({ compte: "421ALICE", debit: 200, credit: 0 }),
      expect.objectContaining({ compte: "740", debit: 0, credit: 200 }),
    ]);
    expect(m.soldes["421ALICE"]).toBe(-800);
    expect(m.ctx.sendTo).toHaveBeenCalledWith("a", "allocation", { montant: 200, reste: 800 });
  });

  it("sans rien faire, le dû finit par être payé", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_000);
    m.tick(REGLAGES.intervalle * 20);
    expect(m.soldes["421ALICE"]).toBe(0);
  });

  it("la banque peut payer : l'État ne verse rien, c'est aux comptables", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_000);
    m.soldes["512"] = 5_000;
    m.tick(REGLAGES.intervalle * 3);
    expect(m.saisies).toHaveLength(0);
  });

  it("ne verse rien aux grévistes volontaires", () => {
    const m = monde();
    m.joueur("a", "Alice");
    m.ctx.component("salarie").add("a", { greve: true, motif: "volontaire" });
    m.tick(REGLAGES.intervalle);
    expect(m.saisies).toHaveLength(0);
  });

  it("un camarade paie tout le dû en gloubis de la marmite (paiement en nature)", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_200);
    m.joueur("b", "Bob", 0, 2);
    m.gloubis.stock = 50_000;
    m.envoyer("b", "payer", { id: "a" });
    expect(m.gloubis.stock).toBe(40_000); // 10 € HT à 1000 gloubis l'euro
    const s = m.saisies[0]!;
    expect(s.lignes.map((l) => [l.compte, l.debit, l.credit])).toEqual([
      ["421ALICE", 1_200, 0],
      ["701", 0, 1_000],
      ["44571", 0, 200],
    ]);
    expect(m.soldes["421ALICE"]).toBe(0);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("annonce", expect.objectContaining({ texte: expect.stringContaining("Bob paie Alice") }));
  });

  it("pas assez de gloubis : on paie ce qu'on peut", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_200);
    m.joueur("b", "Bob", 0, 2);
    m.gloubis.stock = 5_000;
    m.envoyer("b", "payer", { id: "a" });
    expect(m.gloubis.stock).toBe(0);
    expect(m.soldes["421ALICE"]).toBe(-600);
  });

  it("refuse : trop loin, soi-même, pas gréviste, marmite vide ou absente", () => {
    const m = monde();
    m.joueur("a", "Alice", 1_200);
    m.joueur("b", "Bob", 0, 10);
    m.envoyer("b", "payer", { id: "a" });
    m.envoyer("a", "payer", { id: "a" });
    m.envoyer("a", "payer", { id: "b" });
    m.ctx.component("transform").add("b", { x: 1 });
    m.envoyer("b", "payer", { id: "a" }); // marmite vide
    expect(m.saisies).toHaveLength(0);
    expect(m.ctx.sendTo).toHaveBeenCalledTimes(4);
    for (const c of m.ctx.sendTo.mock.calls) expect(c[2]).toMatchObject({ ok: false });

    const sans = monde({ marmite: false });
    sans.joueur("a", "Alice", 1_200);
    sans.joueur("b", "Bob", 0, 1);
    sans.envoyer("b", "payer", { id: "a" });
    expect(sans.ctx.sendTo).toHaveBeenCalledWith("b", "reponse", expect.objectContaining({ ok: false, message: expect.stringContaining("Pas de marmite") }));
  });
});
