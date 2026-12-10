import { afterEach, describe, expect, it, vi } from "vitest";
import type { Livre } from "../compta/livre.js";
import setupCompta from "../compta/server.js";
import { ecritureHonoraires, ttc } from "./regles.js";
import setup, { CABINET, REGLAGES } from "./server.js";

const reglages = { ...REGLAGES };
afterEach(() => void Object.assign(REGLAGES, reglages));

/** Un faux monde où tournent la vraie compta et le cabinet, reliés par les mêmes événements. */
function monde() {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => {
        const v = Object.assign(m.get(id) ?? {}, init);
        m.set(id, v);
        return v;
      },
      get: (id: string) => m.get(id),
      has: (id: string) => m.has(id),
      remove: (id: string) => void m.delete(id),
      entries: () => m.entries(),
    };
  };
  const listeners = new Map<string, Array<(d: never) => void>>();
  const handlers = new Map<string, (from: string, p: unknown) => void>();
  const donnees = new Map<string, unknown>();
  let n = 0;
  const contexte = (name: string) => ({
    name,
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: (k: string) => donnees.get(`${name}:${k}`), set: (k: string, v: unknown) => void donnees.set(`${name}:${k}`, v) },
    defineComponent: (c: string) => store(c),
    component: (c: string) => store(c),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: (type: string, schema: { safeParse(v: unknown): { success: boolean; data?: unknown } }, fn: (from: string, p: unknown) => void) =>
      void handlers.set(`${name}:${type}`, (from, p) => {
        const r = schema.safeParse(p);
        if (r.success) fn(from, r.data);
      }),
    emit: (ev: string, d: unknown) => {
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => `e${++n}`,
      destroy: (id: string) => comps.forEach((m) => m.delete(id)),
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  });
  const compta = contexte("compta");
  setupCompta(compta as never);
  const ctx = contexte("comptable");
  setup(ctx as never);
  ctx.emit("world:ready", {});
  store("player").add("p", { name: "Zoé" });
  store("transform").add("p", { x: CABINET.x, y: 0.5, z: CABINET.z - 1.5 });

  const jour = new Date().toISOString().slice(0, 10);
  const ecrire = (libelle: string, lignes: Array<[string, number, number]>, date = jour) => {
    const d = { saisie: { journal: "OD", date, libelle, lignes: lignes.map(([compte, debit, credit]) => ({ compte, debit, credit })) }, resultat: undefined as unknown };
    compta.emit("compta:enregistrer", d);
    expect(d.resultat).toMatchObject({ ok: true });
  };
  const constats = () => {
    const d = { constats: [] as Array<{ code: string }> };
    ctx.emit("compta:audit", d);
    return d.constats.map((c) => c.code);
  };
  const solde = (compte: string) => {
    const d = { comptes: [compte], soldes: {} as Record<string, number> };
    ctx.emit("compta:soldes", d);
    return d.soldes[compte]!;
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 0.5) ctx.emit("tick", { dt: 0.5, tick: 0 });
  };
  const envoyer = (type: string) => handlers.get(`comptable:${type}`)!("p", {});
  const reponse = () => ctx.sendTo.mock.calls.filter(([, t]) => t === "reponse").at(-1)?.[2] as { ok: boolean; texte: string } | undefined;
  const cabinet = () => [...store("cabinet").entries()][0]![1] as { embauche: boolean; taches: number; impayes: number };
  const presente = () => [...store("comptable").entries()].length > 0;
  const livre = () => donnees.get("compta:livre") as Livre;
  return { ctx, ecrire, constats, solde, tick, envoyer, reponse, cabinet, presente, livre, store };
}

describe("cabinet comptable", () => {
  it("honoraires : écriture équilibrée 622 + 44566 / 512", () => {
    const e = ecritureHonoraires(3);
    expect(e.lignes.map((l) => l.compte)).toEqual(["622", "44566", "512"]);
    expect(e.lignes.reduce((t, l) => t + l.debit - l.credit, 0)).toBe(0);
    expect(e.lignes[2]!.credit).toBe(ttc());
  });

  it("sans argent, pas de comptable : on se débrouille", () => {
    const m = monde();
    m.ecrire("Apport", [["512", 50_000, 0], ["101", 0, 50_000]]);
    m.envoyer("embaucher");
    expect(m.reponse()).toMatchObject({ ok: false });
    expect(m.reponse()!.texte).toContain("Il faut au moins");
    expect(m.cabinet().embauche).toBe(false);
    expect(m.presente()).toBe(false);
  });

  it("il faut être au kiosque", () => {
    const m = monde();
    m.store("transform").add("p", { x: 30, z: 30 });
    m.envoyer("embaucher");
    expect(m.reponse()).toMatchObject({ ok: false });
  });

  it("embauchée, elle facture, puis remet les comptes d'aplomb pour le contrôleur", () => {
    const m = monde();
    // Une compta faite « à la main » par des joueurs pas comptables.
    m.ecrire("Apport", [["512", 1_000_000, 0], ["101", 0, 1_000_000]]);
    m.ecrire("Je sais pas où mettre ça", [["471", 3_000, 0], ["512", 0, 3_000]]);
    m.ecrire("Amende du contrôle", [["6712", 12_000, 0], ["447", 0, 12_000]]);
    expect(m.constats()).toEqual(expect.arrayContaining(["attente", "impaye"]));

    m.envoyer("embaucher");
    expect(m.reponse()).toMatchObject({ ok: true });
    expect(m.cabinet().embauche).toBe(true);
    expect(m.presente()).toBe(true);
    expect(m.solde("622")).toBe(REGLAGES.honoraires); // première facture

    m.tick(5); // premier passage
    expect(m.constats()).toEqual([]);
    expect(m.solde("471")).toBe(0);
    expect(m.solde("447")).toBe(0);
    expect(m.cabinet().taches).toBe(2);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("annonce", expect.objectContaining({ type: "succes" }));
  });

  it("deux factures impayées : elle démissionne et s'en va", () => {
    Object.assign(REGLAGES, { periode: 10, passage: 1000 });
    const m = monde();
    m.ecrire("Apport", [["512", 300_000, 0], ["101", 0, 300_000]]);
    m.envoyer("embaucher");
    m.ecrire("Grosse dépense", [["626", 290_000, 0], ["512", 0, 290_000]]); // plus de quoi payer
    m.tick(10.5);
    expect(m.cabinet().impayes).toBe(1);
    expect(m.cabinet().embauche).toBe(true);
    m.tick(10);
    expect(m.cabinet().embauche).toBe(false);
    m.tick(5);
    expect(m.presente()).toBe(false);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("annonce", expect.objectContaining({ type: "echec" }));
  });

  it("on peut la licencier", () => {
    const m = monde();
    m.ecrire("Apport", [["512", 300_000, 0], ["101", 0, 300_000]]);
    m.envoyer("embaucher");
    m.envoyer("licencier");
    expect(m.reponse()).toMatchObject({ ok: true });
    expect(m.cabinet().embauche).toBe(false);
    m.tick(5);
    expect(m.presente()).toBe(false);
    // Elle ne facture plus.
    const avant = m.solde("622");
    m.tick(REGLAGES.periode + 1);
    expect(m.solde("622")).toBe(avant);
  });
});
