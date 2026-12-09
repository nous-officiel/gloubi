import { describe, expect, it, vi } from "vitest";
import { DUREE_SCAN, GROSSE_AMENDE } from "./gestes.js";
import setup, { BAREME, BUREAU, ENTREE, PATIENCE_BARRAGE, PREMIERE_VISITE, type Verdict } from "./server.js";

/** Un faux monde minimal : composants en mémoire, événements, messages. */
function monde(constats: Array<{ code: string; message: string; montant?: number }> = []) {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => {
        const v = Object.assign(m.get(id) ?? { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }, init);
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
  let n = 0;
  const enregistrements: unknown[] = [];
  const ctx = {
    name: "controleur-fiscal",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: () => undefined, set: vi.fn() },
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:audit") (d.constats as unknown[]).push(...constats);
      if (ev === "compta:enregistrer") {
        enregistrements.push(d);
        d.resultat = { ok: true, id: "E1" };
      }
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => `e${++n}`,
      destroy: (id: string) => comps.forEach((m) => m.delete(id)),
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  };
  setup(ctx as never);
  const joueur = (id: string, x: number, z: number) => {
    store("player").add(id, { name: id.toUpperCase() });
    store("transform").add(id, { x, y: 0.5, z });
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 1 / 30) ctx.emit("tick", { dt: 1 / 30, tick: 0 });
  };
  const controleur = () => [...(comps.get("controleur")?.entries() ?? [])][0];
  return { ctx, joueur, tick, controleur, enregistrements, store };
}

describe("contrôleur fiscal", () => {
  it("ne vient pas quand l'arène est vide, puis arrive, examine, verbalise et repart", () => {
    const m = monde([{ code: "tva", message: "TVA non liquidée", montant: 200_000 }, { code: "decouvert", message: "Découvert", montant: 1 }]);
    m.tick(PREMIERE_VISITE + 5);
    expect(m.controleur()).toBeUndefined();
    m.joueur("a", 0, -5);
    m.tick(PREMIERE_VISITE + 1);
    const [id, c] = m.controleur()!;
    expect(c).toMatchObject({ phase: "arrivee", geste: "scan" }); // il entre en douce…
    m.tick(DUREE_SCAN + 1);
    expect(c.geste).toBe("marche"); // … puis trotte
    m.tick(7);
    expect(m.controleur()![1]).toMatchObject({ phase: "examen", geste: "examen" });
    const t = m.store("transform").get(id)!;
    expect([t.x, t.z]).toEqual([BUREAU.x, BUREAU.z].map((v) => expect.closeTo(v, 1)));
    m.tick(8);
    const verdict = m.ctx.broadcast.mock.calls.find(([type]) => type === "verdict")![1] as Verdict;
    expect(verdict.lignes.map((l) => [l.code, l.amende])).toEqual([["tva", 20_000], ["decouvert", 0]]);
    expect(verdict).toMatchObject({ total: 20_000, enregistree: true });
    expect(m.controleur()![1].geste).toBe("joie");
    expect(m.enregistrements[0]).toMatchObject({ saisie: { journal: "OD", lignes: [{ compte: "6712", debit: 20_000 }, { compte: "447", credit: 20_000 }] } });
    m.tick(30);
    expect(m.controleur()).toBeUndefined();
    expect(m.store("transform").get(id)).toBeUndefined(); // son entité est partie
  });

  it("verbalise et repousse qui le touche, une fois par visite", () => {
    const m = monde();
    m.joueur("a", 0, -5);
    m.ctx.emit("controleur-fiscal:convoquer", {});
    const impulsions: unknown[] = [];
    m.ctx.on("physics:impulse", (d: never) => void impulsions.push(d));
    // Le joueur se plante sur son chemin et y reste.
    m.joueur("b", -10, 7);
    m.tick(15);
    expect(impulsions.length).toBeGreaterThan(0);
    m.tick(8);
    const verdict = m.ctx.broadcast.mock.calls.find(([type]) => type === "verdict")![1] as Verdict;
    expect(verdict.lignes.filter((l) => l.code === "corruption")).toEqual([expect.objectContaining({ constat: expect.stringContaining("B"), amende: BAREME.corruption!(0) })]);
  });

  it("une grosse amende mérite un salto", () => {
    const m = monde([{ code: "integrite", message: "Livre faux" }]);
    m.joueur("a", 0, -5);
    m.ctx.emit("controleur-fiscal:convoquer", {});
    m.tick(23);
    expect(BAREME.integrite!(0)).toBeGreaterThanOrEqual(GROSSE_AMENDE);
    expect(m.controleur()![1]).toMatchObject({ phase: "verdict", geste: "triomphe" });
  });

  it("une compta propre : pas d'amende, pas d'écriture", () => {
    const m = monde();
    m.joueur("a", 0, -5);
    m.ctx.emit("controleur-fiscal:convoquer", {});
    m.tick(25);
    const verdict = m.ctx.broadcast.mock.calls.find(([type]) => type === "verdict")![1] as Verdict;
    expect(verdict).toMatchObject({ total: 0, lignes: [] });
    expect(m.controleur()![1].geste).toBe("bredouille");
    expect(m.enregistrements).toEqual([]);
  });

  it("repart tout de suite si tout le monde s'en va", () => {
    const m = monde();
    m.joueur("a", 0, -5);
    m.ctx.emit("controleur-fiscal:convoquer", {});
    m.tick(1);
    m.ctx.world.destroy("a");
    m.tick(1);
    expect(m.controleur()).toBeUndefined();
  });

  it("s'arrête devant un barrage, puis rebrousse chemin sans contrôler", () => {
    const m = monde([{ code: "vide", message: "Rien" }]);
    m.joueur("a", 0, -5);
    m.ctx.on("controleur-fiscal:barrage", (b: never) => {
      const d = b as { x: number; bloque?: string };
      if (d.x > -12) d.bloque = "Un piquet de grève ?";
    });
    m.ctx.emit("controleur-fiscal:convoquer", {});
    m.tick(10);
    const [id, c] = m.controleur()!;
    expect(c).toMatchObject({ phase: "arrivee", message: "Un piquet de grève ?", geste: "palabre" });
    expect(m.store("transform").get(id)!.x).toBeLessThan(-11.5);
    m.tick(PATIENCE_BARRAGE - 15);
    expect(m.controleur()![1].phase).toBe("arrivee");
    // Bloqué depuis ~8 s au premier contrôle (après l'entrée en douce) : il renonce vers 48 s.
    let attendu = 0;
    while (m.controleur()?.[1].phase === "arrivee" && attendu < 20) {
      m.tick(0.25);
      attendu += 0.25;
    }
    expect(attendu).toBeGreaterThan(10);
    expect(m.controleur()![1]).toMatchObject({ phase: "depart", message: expect.stringContaining("renforts"), geste: "fuite" });
    m.tick(20);
    expect(m.controleur()).toBeUndefined();
    expect(m.ctx.broadcast.mock.calls.some(([type]) => type === "verdict")).toBe(false);
    expect(ENTREE.x).toBeLessThan(-12);
  });
});
