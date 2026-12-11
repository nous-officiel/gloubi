import { afterEach, describe, expect, it, vi } from "vitest";
import type { Saisie } from "../compta/livre.js";
import setup, { REGLAGES, calculerPaie, compteSalarie } from "./server.js";

const reglages = { ...REGLAGES };
afterEach(() => void Object.assign(REGLAGES, reglages));

/** Un faux monde : composants en mémoire, événements, et une compta réduite à des soldes. */
function monde() {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => {
        const v = Object.assign(m.get(id) ?? { brutCumule: 0, du: 0, greve: false }, init);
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
  const soldes: Record<string, number> = {};
  const saisies: Saisie[] = [];
  const persistant = new Map<string, unknown>();
  let refuser = false;
  const handlers = new Map<string, (from: string, p: unknown) => void>();
  const ctx = {
    onMessage: (type: string, _s: unknown, fn: (from: string, p: unknown) => void) => void handlers.set(type, fn),
    name: "salaires",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: (k: string) => persistant.get(k), set: (k: string, v: unknown) => void persistant.set(k, structuredClone(v)) },
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        if (refuser) d.resultat = { ok: false, erreur: "exercice clôturé" };
        else {
          const s = d.saisie as Saisie;
          saisies.push(s);
          for (const l of s.lignes) soldes[l.compte] = (soldes[l.compte] ?? 0) + l.debit - l.credit;
          d.resultat = { ok: true, id: `E${saisies.length}` };
        }
      }
      if (ev === "compta:soldes") for (const c of d.comptes as string[]) (d.soldes as Record<string, number>)[c] = soldes[c] ?? 0;
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => "x",
      destroy: () => {},
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  };
  setup(ctx as never);
  const joueur = (id: string, name: string) => {
    store("player").add(id, { name });
    store("move").add(id, { speed: 5 });
    ctx.emit("player:join", { id, name, compte: `c_${name}` });
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 1) ctx.emit("tick", { dt: 1, tick: 0 });
  };
  const verser = (compte: string, montant: number) => {
    soldes[compte] = (soldes[compte] ?? 0) + montant;
  };
  const envoyer = (from: string, type: string) => handlers.get(type)!(from, {});
  return { ctx, joueur, tick, saisies, soldes, verser, store, envoyer, refuser: (v: boolean) => void (refuser = v) };
}

describe("salaires", () => {
  it("calcule brut, cotisations et net", () => {
    expect(calculerPaie(10)).toEqual({ brut: 500, salariales: 110, patronales: 210, net: 390 });
    expect(compteSalarie("Mme Lefèvre")).toBe("421MMELEFEVRE");
    expect(compteSalarie("!!!")).toBe("421SALARIE");
  });

  it("passe une paie équilibrée en compta et envoie les bulletins", () => {
    REGLAGES.periode = 600;
    const m = monde();
    m.joueur("a", "Alice");
    m.joueur("b", "Bob");
    m.tick(600);
    expect(m.saisies).toHaveLength(1);
    const s = m.saisies[0]!;
    expect(s.journal).toBe("OD");
    const d = s.lignes.reduce((x, l) => x + l.debit, 0);
    const c = s.lignes.reduce((x, l) => x + l.credit, 0);
    expect(d).toBe(c);
    expect(s.lignes.find((l) => l.compte === "641")!.debit).toBe(1000); // 2 × 10 min × 50 c
    expect(m.soldes["421ALICE"]).toBe(-390);
    expect(m.ctx.sendTo).toHaveBeenCalledWith("a", "bulletin", expect.objectContaining({ nom: "Alice", net: 390 }));
    expect(m.store("salarie").get("a")).toMatchObject({ brutCumule: 500, du: 390, greve: false });
  });

  it("grève quand une paie reste impayée, reprise quand on paie", () => {
    REGLAGES.periode = 60;
    const m = monde();
    m.joueur("a", "Alice");
    m.tick(60);
    expect(m.store("salarie").get("a")!.greve).toBe(false); // une seule paie due : on patiente
    m.tick(60);
    expect(m.store("salarie").get("a")).toMatchObject({ greve: true, du: 78 });
    expect(m.store("move").get("a")!.speed).toBe(2.5);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("greve", { nom: "Alice", greve: true, du: 78, motif: "impaye" });

    // En grève, on ne gagne plus rien.
    m.tick(60);
    expect(m.saisies).toHaveLength(2);

    m.verser("421ALICE", 78);
    m.tick(3);
    expect(m.store("salarie").get("a")).toMatchObject({ greve: false, du: 0 });
    expect(m.store("move").get("a")!.speed).toBe(5);
  });

  it("garde le temps de présence si la compta refuse, et retrouve le salarié par son nom", () => {
    REGLAGES.periode = 60;
    const m = monde();
    m.joueur("a", "Alice");
    m.refuser(true);
    m.tick(60);
    expect(m.saisies).toHaveLength(0);
    expect(m.ctx.log).toHaveBeenCalledOnce();
    m.refuser(false);
    m.tick(60);
    expect(m.saisies).toHaveLength(1);
    expect(m.saisies[0]!.lignes.find((l) => l.compte === "641")!.debit).toBe(100); // 2 minutes
    // Alice revient avec une autre session : même compte, cumul conservé.
    m.store("player").remove("a");
    m.joueur("a2", "Alice");
    expect(m.store("salarie").get("a2")!.brutCumule).toBe(100);
  });

  it("touche G : grève spontanée et reprise, mais pas de reprise tant qu'on doit de l'argent", () => {
    REGLAGES.periode = 60;
    const m = monde();
    m.joueur("a", "Alice");
    m.tick(40);
    m.envoyer("a", "greve");
    expect(m.store("salarie").get("a")).toMatchObject({ greve: true, motif: "volontaire" });
    expect(m.store("move").get("a")!.speed).toBe(2.5);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("greve", expect.objectContaining({ nom: "Alice", greve: true, motif: "volontaire" }));
    m.tick(100); // en grève : la paie ne compte que les 40 premières secondes
    expect(m.saisies).toHaveLength(1);
    expect(m.saisies[0]!.lignes.find((l) => l.compte === "641")!.debit).toBe(35); // 0,7 min × 50 c
    m.envoyer("a", "greve");
    expect(m.store("salarie").get("a")).toMatchObject({ greve: false, motif: "" });
    expect(m.store("move").get("a")!.speed).toBe(5);
    expect(m.ctx.broadcast).toHaveBeenLastCalledWith("greve", expect.objectContaining({ greve: false, motif: "volontaire" }));

    // Grève pour impayés : G ne suffit pas.
    m.tick(140);
    expect(m.store("salarie").get("a")).toMatchObject({ greve: true, motif: "impaye" });
    m.envoyer("a", "greve");
    expect(m.store("salarie").get("a")!.greve).toBe(true);
    expect(m.ctx.sendTo).toHaveBeenLastCalledWith("a", "info", expect.objectContaining({ texte: expect.stringContaining("paient") }));
  });
});
