import { afterEach, describe, expect, it, vi } from "vitest";
import type { Saisie } from "../compta/livre.js";
import { montantOffre, tableauEmprunt } from "./emprunt.js";
import setup, { GUICHET, REGLAGES } from "./server.js";

const reglages = { ...REGLAGES };
afterEach(() => void Object.assign(REGLAGES, reglages));

/** Un faux monde : composants, événements, messages, et une compta réduite à des soldes. */
function monde(solde512 = -50_000) {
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
  const soldes: Record<string, number> = { "512": solde512 };
  const saisies: Saisie[] = [];
  let n = 0;
  const ctx = {
    name: "banquier",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: () => undefined, set: vi.fn() },
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: (type: string, _s: unknown, fn: (from: string, p: unknown) => void) => void handlers.set(type, fn),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        const s = d.saisie as Saisie;
        saisies.push(s);
        for (const l of s.lignes) soldes[l.compte] = (soldes[l.compte] ?? 0) + l.debit - l.credit;
        d.resultat = { ok: true, id: `E${saisies.length}` };
      }
      if (ev === "compta:soldes") for (const c of d.comptes as string[]) (d.soldes as Record<string, number>)[c] = soldes[c] ?? 0;
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => `e${++n}`,
      destroy: (id: string) => comps.forEach((m) => m.delete(id)),
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  };
  setup(ctx as never);
  // Deux ordinateurs de compta, comme les pose le plugin compta.
  store("ordinateur").add("pc1", { logiciel: "compta" });
  store("ordinateur").add("pc2", { logiciel: "compta" });
  ctx.emit("world:ready", {});
  store("player").add("p", { name: "Zoé" });
  store("transform").add("p", { x: GUICHET.x, y: 0.5, z: GUICHET.z - 1.5 });
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 0.5) ctx.emit("tick", { dt: 0.5, tick: 0 });
  };
  const banquier = () => [...store("banquier").entries()][0]?.[1];
  const agence = () => [...store("agence").entries()][0]![1];
  const annonces = () => ctx.broadcast.mock.calls.filter(([t]) => t === "annonce").map(([, a]) => (a as { type: string }).type);
  const envoyer = (type: string) => handlers.get(type)!("p", {});
  const logiciels = () => ["pc1", "pc2"].map((id) => store("ordinateur").get(id)!.logiciel);
  return { ctx, tick, banquier, agence, annonces, envoyer, logiciels, saisies, soldes };
}

describe("emprunt", () => {
  it("tableau à annuités constantes qui solde exactement le capital", () => {
    const t = tableauEmprunt(150_000, 0.03, 6);
    expect(t).toHaveLength(6);
    expect(t.reduce((s, l) => s + l.capital, 0)).toBe(150_000);
    expect(t.at(-1)!.restant).toBe(0);
    expect(t[0]).toMatchObject({ interet: 4500, total: 27_690 });
    for (const l of t.slice(0, -1)) expect(Math.abs(l.total - t[0]!.total)).toBeLessThanOrEqual(1);
    expect(montantOffre(50_000)).toBe(150_000);
    expect(montantOffre(0)).toBe(100_000);
  });
});

describe("banquier", () => {
  it("vient au découvert, propose un prêt ; accepté, il est passé en compta puis prélevé", () => {
    const m = monde(-50_000);
    m.tick(REGLAGES.delaiDecouvert + 2);
    expect(m.banquier()?.phase).toBe("arrivee");
    m.tick(15);
    expect(m.banquier()).toMatchObject({ phase: "attente", offre: 150_000 });
    m.envoyer("accepter");
    expect(m.saisies[0]).toMatchObject({ journal: "BQ", lignes: [{ compte: "512", debit: 150_000 }, { compte: "164", credit: 150_000 }] });
    expect(m.soldes["512"]).toBe(100_000);
    expect(m.banquier()?.phase).toBe("depart");
    expect(m.agence()).toMatchObject({ restant: 150_000, echeance: 27_690 });

    m.tick(REGLAGES.periode + 1);
    expect(m.saisies[1]).toMatchObject({ lignes: [{ compte: "164", debit: 23_190 }, { compte: "661", debit: 4500 }, { compte: "512", credit: 27_690 }] });
    expect(m.agence().restant).toBe(150_000 - 23_190);
    expect(m.banquier()).toBeUndefined(); // reparti
  });

  it("deux échéances rejetées : l'huissier saisit les ordinateurs, puis on les rachète", () => {
    REGLAGES.periode = 60;
    const m = monde(-50_000);
    m.tick(REGLAGES.delaiDecouvert + 17);
    m.envoyer("accepter");
    m.soldes["512"] = -1; // l'argent a fondu
    m.tick(61);
    expect(m.annonces()).toContain("rejet");
    expect(m.saisies.at(-1)).toMatchObject({ lignes: [{ compte: "627", debit: REGLAGES.fraisRejet }, { compte: "512" }] });
    m.tick(60);
    expect(m.banquier()?.phase).toBe("arrivee");
    m.tick(20);
    expect(m.logiciels()).toEqual(["saisi", "saisi"]);
    const saisie = m.saisies.find((s) => s.piece === "SAISIE")!;
    // Le matériel ne couvre que sa valeur ; le reste du prêt est prélevé d'un coup.
    expect(saisie.lignes).toEqual([
      expect.objectContaining({ compte: "164", debit: 150_000 }),
      expect.objectContaining({ compte: "775", credit: REGLAGES.prixRachat }),
      expect.objectContaining({ compte: "512", credit: 150_000 - REGLAGES.prixRachat }),
    ]);
    expect(m.soldes["164"]).toBe(0);
    expect(m.agence()).toMatchObject({ restant: 0, saisie: expect.any(Number) });
    m.tick(REGLAGES.dureeSaisie);
    expect(m.logiciels()).toEqual(["compta", "compta"]);
    expect(m.saisies.at(-1)).toMatchObject({ piece: "RACHAT", lignes: [{ compte: "2183", debit: REGLAGES.prixRachat }, { compte: "512", credit: REGLAGES.prixRachat }] });
  });

  it("refusé, il repasse ; au deuxième refus, il saisit (le matériel ne couvre que sa valeur)", () => {
    const m = monde(-500_000); // -5 000 € d'amendes
    m.tick(REGLAGES.delaiDecouvert + 17);
    m.envoyer("refuser");
    expect(m.banquier()?.phase).toBe("depart");
    expect(m.annonces()).toContain("refus");
    m.tick(30);
    expect(m.banquier()).toBeUndefined();
    m.tick(REGLAGES.retour);
    expect(m.banquier()?.phase).toBe("attente");
    m.envoyer("refuser");
    expect(m.logiciels()).toEqual(["saisi", "saisi"]);
    expect(m.saisies.find((s) => s.piece === "SAISIE")!.lignes[0]).toMatchObject({ compte: "512", debit: REGLAGES.prixRachat });
    // Le découvert reste : -5 000 € + 500 € de matériel - 300 € d'huissier.
    expect(m.soldes["512"]).toBe(-500_000 + REGLAGES.prixRachat - REGLAGES.fraisHuissier);
    m.tick(REGLAGES.dureeSaisie + 1);
    expect(m.soldes["512"]).toBe(-500_000 - REGLAGES.fraisHuissier); // rachat au prix du matériel
  });

  it("un petit découvert : la saisie ne le rend pas positif", () => {
    const m = monde(-10_000);
    m.tick(REGLAGES.delaiDecouvert + 17);
    m.envoyer("refuser");
    m.tick(30 + REGLAGES.retour);
    m.envoyer("refuser");
    expect(m.saisies.find((s) => s.piece === "SAISIE")!.lignes[0]).toMatchObject({ compte: "512", debit: 10_000 });
    expect(m.soldes["512"]).toBe(-REGLAGES.fraisHuissier);
  });

  it("ne vient pas quand le compte est positif, et refuse une réponse de loin", () => {
    const m = monde(10_000);
    m.tick(REGLAGES.delaiDecouvert * 3);
    expect(m.banquier()).toBeUndefined();
    m.soldes["512"] = -1;
    m.tick(REGLAGES.delaiDecouvert + 17);
    m.ctx.component("transform").add("p", { x: -20, z: 0 });
    m.envoyer("accepter");
    expect(m.ctx.sendTo).toHaveBeenLastCalledWith("p", "reponse", expect.objectContaining({ ok: false, message: expect.stringContaining("Approche") }));
  });

  it("un onglet ouvert où personne ne répond : le découvert ne s'emballe pas, et ne s'efface pas", () => {
    const depart = -4_100_000_000; // -41 M€
    const m = monde(depart);
    m.tick(24 * 3600);
    const rachats = m.saisies.filter((s) => s.piece === "RACHAT").length;
    expect(rachats).toBeGreaterThan(50);
    // Chaque saisie ne coûte que l'huissier : ni ×1,1, ni remise à zéro.
    expect(m.soldes["512"]).toBeLessThan(depart);
    expect(m.soldes["512"]).toBeGreaterThanOrEqual(depart - (rachats + 1) * REGLAGES.fraisHuissier);
  });
});
