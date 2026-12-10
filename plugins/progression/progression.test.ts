import { describe, expect, it, vi } from "vitest";
import { avancer, complet, degatsJoueurs, dessinPropre, difficulte, neuve, propre, relancer, relire, vue } from "./regles.js";
import setup, { APPUI_S, BOUTON } from "./server.js";
import type { Objectif } from "./types.js";

describe("règles de la progression", () => {
  const o = propre({ id: "idle:produire", titre: "Produire", cible: 100 })!;

  it("additionne, garde la plus grande valeur, et s'arrête à la cible", () => {
    const s = neuve(0);
    expect(avancer(s, o, { ajoute: 30 }, 1)).toBe(false);
    expect(avancer(s, o, { valeur: 10 }, 1)).toBe(false); // une valeur plus petite ne fait pas reculer
    expect(s.suivis[o.id]!.valeur).toBe(30);
    expect(avancer(s, o, { valeur: 250, par: "Zorg" }, 5)).toBe(true);
    expect(s.suivis[o.id]).toEqual({ valeur: 100, fait: true, par: "Zorg", quand: 5 });
    expect(avancer(s, o, { ajoute: 1 }, 6)).toBe(false); // déjà fait
  });

  it("refuse une déclaration sans id ni titre, et met la cible à 1 par défaut", () => {
    expect(propre({ id: "", titre: "x" })).toBeUndefined();
    expect(propre({ id: "a:b", titre: "" })).toBeUndefined();
    expect(propre({ id: "a:b", titre: "B", cible: -3 })!.cible).toBe(1);
  });

  it("garde un dessin SVG simple, refuse le reste", () => {
    expect(propre({ id: "a:b", titre: "B" })!.dessin).toBe("");
    expect(dessinPropre(" M10 10 L90 90 Z M5,5 Q50 0 95 5 ")).toBe("M10 10 L90 90 Z M5,5 Q50 0 95 5");
    expect(dessinPropre("<script>")).toBe("");
    expect(dessinPropre("L10 10")).toBe(""); // doit commencer par M
    expect(dessinPropre(42)).toBe("");
    expect(dessinPropre(`M0 0 ${"L1 1 ".repeat(400)}`)).toBe("");
  });

  it("100 % seulement si tout est fait (et qu'il y a au moins un objectif)", () => {
    expect(complet(0, 0)).toBe(false);
    expect(complet(2, 3)).toBe(false);
    expect(complet(3, 3)).toBe(true);
    const s = neuve(0);
    const v = vue(s, [o]);
    expect(v).toMatchObject({ faits: 0, total: 1, bouton: false });
    expect(v.objectifs[0]).toMatchObject({ plugin: "idle", valeur: 0, fait: false });
  });

  it("la relance remet les objectifs à zéro et monte la difficulté", () => {
    const s = neuve(0);
    avancer(s, o, { valeur: 100 }, 1);
    relancer(s, "Zorg", 3_600_000);
    expect(s.prestige).toBe(1);
    expect(s.suivis).toEqual({});
    expect(s.relances[0]).toMatchObject({ prestige: 1, par: "Zorg", duree: 3_600_000 });
    expect(difficulte(0)).toBe(1);
    expect(difficulte(2)).toBe(2);
    expect(degatsJoueurs(1)).toBe(1.25);
  });

  it("relit une sauvegarde abîmée sans planter", () => {
    expect(relire("n'importe quoi", 7).prestige).toBe(0);
    const s = relire({ prestige: 2.7, suivis: { a: { valeur: "x", fait: true }, b: null } }, 7);
    expect(s.prestige).toBe(2);
    expect(s.suivis.a).toEqual({ valeur: 0, fait: true, par: "", quand: 0 });
    expect(s.suivis.b).toBeUndefined();
  });
});

/** Un faux monde : composants, événements, messages, stockage. */
function monde(declarations: (d: { prestige: number; objectifs: Objectif[] }) => void, stocke?: unknown) {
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
  const data = new Map<string, unknown>(stocke ? [["partie", stocke]] : []);
  const emis: Array<[string, unknown]> = [];
  let n = 0;
  const ctx = {
    name: "progression",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, structuredClone(v)) },
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: vi.fn(),
    emit: (ev: string, d: unknown) => {
      emis.push([ev, d]);
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => `e${++n}`,
      destroy: (id: string) => comps.forEach((m) => m.delete(id)),
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  };
  // Un « autre plugin » qui déclare ses objectifs.
  ctx.on("progression:declarer", declarations as never);
  setup(ctx as never);
  ctx.emit("world:ready", {});
  const tick = (s = 1 / 30) => ctx.emit("tick", { dt: s, tick: 0 });
  const joueur = (id: string, p: { x: number; y: number; z: number }) => {
    store("player").add(id, { name: id });
    store("transform").add(id, p);
  };
  return { ctx, emis, data, tick, joueur, store };
}

const deux = (d: { prestige: number; objectifs: Objectif[] }) => {
  d.objectifs.push({ id: "maestro:vaincre", titre: "Vaincre le Maestro" });
  d.objectifs.push({ id: "idle:produire", titre: "Produire", cible: 100 * (1 + d.prestige) });
};

describe("progression (serveur)", () => {
  it("collecte les objectifs des plugins, avance, et annonce ce qui est fait", () => {
    const { ctx, store } = monde(deux);
    const resume = () => [...store("progression").entries()][0]![1];
    expect(resume()).toMatchObject({ faits: 0, total: 2, prestige: 0 });
    ctx.emit("progression:avance", { id: "maestro:vaincre", valeur: 1, par: "Zorg" });
    expect(resume()).toMatchObject({ faits: 1 });
    expect(ctx.broadcast).toHaveBeenCalledWith("fait", expect.objectContaining({ titre: "Vaincre le Maestro", par: "Zorg" }));
    ctx.emit("progression:avance", { id: "inconnu:truc", valeur: 1 }); // ignoré
  });

  it("à 100 %, le bouton sort ; 3 s dessus relancent au prestige suivant", () => {
    const { ctx, emis, tick, joueur, store } = monde(deux);
    ctx.emit("progression:avance", { id: "maestro:vaincre", valeur: 1 });
    ctx.emit("progression:avance", { id: "idle:produire", valeur: 100 });
    expect(ctx.broadcast).toHaveBeenCalledWith("complet", expect.anything());
    joueur("zorg", { x: BOUTON.x, y: BOUTON.y + 0.5, z: BOUTON.z });
    for (let t = 0; t < APPUI_S - 0.2; t += 1 / 30) tick();
    expect(emis.some(([ev]) => ev === "progression:relance")).toBe(false);
    for (let i = 0; i < 10; i++) tick();
    expect(emis.find(([ev]) => ev === "progression:relance")?.[1]).toEqual({ prestige: 1, par: "zorg" });
    const r = [...store("progression").entries()][0]![1];
    expect(r).toMatchObject({ prestige: 1, faits: 0, total: 2, difficulte: 1.5 });
    // Les cibles suivent le prestige, et le joueur est revenu sur la Place.
    const etat = (ctx.broadcast.mock.calls.filter((c) => c[0] === "relance").length);
    expect(etat).toBe(1);
    expect(Math.abs(store("transform").get("zorg")!.x as number)).toBeLessThan(4);
  });

  it("rend les joueurs plus fragiles au prestige, et répond à la difficulté", () => {
    const { ctx, joueur } = monde(deux, { prestige: 2, debut: 1, suivis: {}, relances: [] });
    joueur("zorg", { x: 0, y: 0, z: 0 });
    const d = { id: "zorg", montant: 10 };
    ctx.emit("combat:degats", d);
    expect(d.montant).toBe(15);
    const boss = { id: "boss", montant: 10 };
    ctx.emit("combat:degats", boss);
    expect(boss.montant).toBe(10);
    const q = { facteur: 1, prestige: 0 };
    ctx.emit("progression:difficulte", q);
    expect(q).toEqual({ facteur: 2, prestige: 2 });
  });

  it("garde la progression entre deux démarrages", () => {
    const a = monde(deux);
    a.ctx.emit("progression:avance", { id: "idle:produire", ajoute: 40 });
    const b = monde(deux, a.data.get("partie"));
    b.ctx.emit("progression:avance", { id: "idle:produire", ajoute: 60, par: "Zorg" });
    expect(b.ctx.broadcast).toHaveBeenCalledWith("fait", expect.objectContaining({ titre: "Produire" }));
  });
});
