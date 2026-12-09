import { afterEach, describe, expect, it, vi } from "vitest";
import type { Saisie } from "../compta/livre.js";
import setup, { CENTRE, REGLAGES } from "./server.js";

const reglages = { ...REGLAGES };
afterEach(() => void Object.assign(REGLAGES, reglages));

/** Un faux monde : composants en mémoire, événements, messages, et une compta qui accepte tout. */
function monde() {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => {
        const v = Object.assign(m.get(id) ?? { x: 0, y: 0, z: 0 }, init);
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
  const saisies: Saisie[] = [];
  let n = 0;
  const ctx = {
    name: "syndicat",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: () => undefined, set: vi.fn() },
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: (type: string, _schema: unknown, fn: (from: string, p: unknown) => void) => void handlers.set(type, fn),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        saisies.push(d.saisie as Saisie);
        d.resultat = { ok: true, id: `E${saisies.length}` };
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
  ctx.emit("world:ready", {});
  const joueur = (id: string, greve: boolean, x = 10, z = -5) => {
    store("player").add(id, { name: id.toUpperCase() });
    store("transform").add(id, { x, y: 0.5, z });
    store("salarie").add(id, { greve });
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 0.5) ctx.emit("tick", { dt: 0.5, tick: 0 });
  };
  const negociation = () => [...store("negociation").entries()][0]![1];
  const annonces = () => ctx.broadcast.mock.calls.filter(([t]) => t === "annonce").map(([, a]) => (a as { type: string }).type);
  const envoyer = (from: string, type: string) => handlers.get(type)!(from, {});
  const reponse = () => ctx.sendTo.mock.calls.at(-1)?.[2] as { ok: boolean; message: string } | undefined;
  return { ctx, store, joueur, tick, negociation, annonces, envoyer, reponse, saisies };
}

describe("syndicat", () => {
  it("lance la manif dès deux grévistes, et elle bloque le contrôleur", () => {
    const m = monde();
    m.joueur("a", true);
    m.tick(2);
    expect(m.negociation().etat).toBe("calme");
    const barrage = { x: CENTRE.x - 3, z: 7 } as { x: number; z: number; bloque?: string };
    m.ctx.emit("controleur-fiscal:barrage", barrage);
    expect(barrage.bloque).toBeUndefined();

    m.joueur("b", true);
    m.tick(2);
    expect(m.negociation()).toMatchObject({ etat: "manif", grevistes: 2, prime: REGLAGES.prime });
    expect([...m.store("pancarte").entries()]).toHaveLength(REGLAGES.manifestants);
    expect(m.annonces()).toEqual(["debut"]);
    m.ctx.emit("controleur-fiscal:barrage", barrage);
    expect(barrage.bloque).toBeTruthy();
    const loin = { x: 15, z: 7 } as { x: number; z: number; bloque?: string };
    m.ctx.emit("controleur-fiscal:barrage", loin);
    expect(loin.bloque).toBeUndefined();
  });

  it("refuser durcit le mouvement ; un gréviste ou quelqu'un de loin ne négocie pas", () => {
    const m = monde();
    m.joueur("a", true, CENTRE.x + 1, CENTRE.z);
    m.joueur("b", true);
    m.joueur("c", false);
    m.tick(2);
    m.envoyer("a", "refuser");
    expect(m.reponse()).toMatchObject({ ok: false, message: expect.stringContaining("toi-même") });
    m.envoyer("c", "refuser");
    expect(m.reponse()).toMatchObject({ ok: false, message: expect.stringContaining("Approche") });
    m.store("transform").add("c", { x: CENTRE.x, z: CENTRE.z + 1.5 });
    m.envoyer("c", "refuser");
    expect(m.negociation()).toMatchObject({ durcissement: 1, prime: 3000 });
    expect([...m.store("pancarte").entries()]).toHaveLength(REGLAGES.manifestants + REGLAGES.renfort);
    expect(m.annonces()).toEqual(["debut", "refus"]);
  });

  it("accorder la prime la passe en compta, disperse le cortège et ouvre une trêve", () => {
    const m = monde();
    m.joueur("a", true);
    m.joueur("b", true);
    m.joueur("c", false, CENTRE.x, CENTRE.z + 1.5);
    m.tick(2);
    m.envoyer("c", "accorder");
    expect(m.reponse()).toMatchObject({ ok: true });
    const s = m.saisies[0]!;
    expect(s.journal).toBe("BQ");
    expect(s.lignes.map((l) => [l.compte, l.debit, l.credit])).toEqual([
      ["641", 4000, 0],
      ["645", 1680, 0],
      ["431", 0, 880 + 1680],
      ["512", 0, 3120],
    ]);
    expect(m.negociation().etat).toBe("treve");
    expect([...m.store("pancarte").entries()]).toHaveLength(0);
    expect(m.store("shape").entries().next().done).toBe(false); // la table et le drapeau restent
    m.tick(REGLAGES.treve - 5);
    expect(m.negociation().etat).toBe("treve"); // toujours en grève, mais la trêve tient
    m.tick(10);
    expect(m.negociation().etat).toBe("manif");
  });

  it("se disperse quand les grévistes sont payés", () => {
    const m = monde();
    m.joueur("a", true);
    m.joueur("b", true);
    m.tick(2);
    m.store("salarie").add("b", { greve: false });
    m.tick(2);
    expect(m.negociation().etat).toBe("calme");
    expect(m.annonces()).toEqual(["debut", "dispersion"]);
    expect([...m.store("pancarte").entries()]).toHaveLength(0);
  });
});
