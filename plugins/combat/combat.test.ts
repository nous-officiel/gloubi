// Le plugin combat dans un faux monde : composants en Map, bus d'événements, entrées.
import { describe, expect, it, vi } from "vitest";
import { ARMES, BOITE, PV_MAX } from "./armes.js";
import setup from "./server.js";

type Row = Record<string, unknown>;

function monde() {
  const stores = new Map<string, Map<string, Row>>();
  const defaults = new Map<string, Row>();
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return {
      add: (id: string, v: Row) => {
        const row = { ...(defaults.get(name) ?? {}), ...(m.get(id) ?? {}), ...v };
        m.set(id, row);
        return row;
      },
      get: (id: string) => m.get(id),
      has: (id: string) => m.has(id),
      remove: (id: string) => void m.delete(id),
      entries: () => m.entries(),
    };
  };
  const listeners = new Map<string, Array<(p: unknown) => void>>();
  const inputs = new Map<string, Row>();
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  let n = 0;
  const ctx = {
    name: "combat",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    defineComponent: (name: string, spec: Record<string, unknown>) => {
      const d: Row = {};
      for (const [k, v] of Object.entries(spec)) d[k] = typeof v === "object" && v && "default" in v ? v.default : typeof v === "string" && v === "string" ? "" : v === "boolean" ? false : 0;
      defaults.set(name, d);
      return store(name);
    },
    defineInput: vi.fn(),
    component: (name: string) => store(name),
    input: (_name: string, id: string) => inputs.get(id),
    on: (ev: string, fn: (p: unknown) => void) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev)!.push(fn);
    },
    emit: (ev: string, p: unknown) => {
      for (const fn of listeners.get(ev) ?? []) fn(p);
    },
    onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => fn(from, schema.parse(p));
    },
    world: {
      create: () => `e${n++}`,
      destroy: (id: string) => {
        for (const m of stores.values()) m.delete(id);
      },
      query: (...names: string[]) => [...(stores.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((k) => stores.get(k)?.has(id))),
    },
  };
  setup(ctx as never);
  const tick = (k = 1) => {
    for (let i = 0; i < k; i++) ctx.emit("tick", { dt: 1 / 30, tick: 0 });
  };
  const joueur = (id: string, x: number, y: number, z: number) => {
    store("player").add(id, { name: id.toUpperCase() });
    store("transform").add(id, { x, y, z, qx: 0, qy: 0, qz: 0, qw: 1 });
    ctx.emit("player:join", { id, name: id });
  };
  return { ctx, store, inputs, handlers, tick, joueur };
}

describe("combat (serveur)", () => {
  it("un tir touche le joueur visé, sur l'île ; pas dans la zone sûre", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    w.joueur("b", 0, -140, 10);
    w.store("sac").add("a", { arme: "pistolet", armes: "pistolet", munitions: 3 });
    // Le rayon touche b.
    w.ctx.on("physics:raycast", (q) => {
      (q as { hit?: unknown }).hit = { id: "b", x: 0, y: -140, z: 9.5, nx: 0, ny: 0, nz: -1, distance: 9.5 };
    });
    w.inputs.set("a", { dx: 0, dy: 0, dz: 1, feu: true });
    w.tick(2); // tir, puis dégâts appliqués au pas suivant
    expect(w.store("vie").get("b")!.pv).toBe(PV_MAX - ARMES.pistolet!.degats);
    expect(w.store("sac").get("a")!.munitions).toBe(2);
    expect(w.ctx.broadcast).toHaveBeenCalledWith("tir", expect.objectContaining({ de: "a", touche: 1 }));

    // Sur l'archipel : rien.
    w.store("transform").get("a")!.y = 1;
    w.inputs.set("a", { dx: 0, dy: 0, dz: 1, feu: true });
    w.tick(30);
    expect(w.store("sac").get("a")!.munitions).toBe(2);
  });

  it("à 0 pv : le sac tombe par terre, retour sur la Place, mains vides", () => {
    const w = monde();
    w.joueur("a", 50, -140, 50);
    w.store("sac").add("a", { arme: "mitraillette", armes: "pistolet,mitraillette", munitions: 40 });
    w.ctx.emit("combat:degats", { id: "a", montant: 500, par: "b", cause: "tir" });
    w.tick();
    const t = w.store("transform").get("a")!;
    expect(t.y).toBe(3);
    expect(Math.abs(t.x as number)).toBeLessThan(4);
    expect(w.store("sac").get("a")).toMatchObject({ arme: "", armes: "", munitions: 0 });
    expect(w.store("vie").get("a")!.pv).toBe(PV_MAX);
    const tas = [...w.store("butin").entries()].map(([, b]) => b.sorte).sort();
    expect(tas).toEqual(["mitraillette", "munitions", "pistolet"]);
  });

  it("ramasser : une arme s'équipe avec son chargeur, le butin revient plus tard", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    const id = w.ctx.world.create();
    w.store("transform").add(id, { x: 0.5, y: -140, z: 0 });
    w.store("butin").add(id, { sorte: "arbalete", retour: 1, attente: 0 });
    w.tick();
    expect(w.store("sac").get("a")).toMatchObject({ arme: "arbalete", armes: "arbalete", munitions: ARMES.arbalete!.chargeur });
    expect(w.store("butin").get(id)!.attente).toBeGreaterThan(0);
    // Le joueur s'éloigne ; une seconde plus tard, l'objet est revenu.
    w.store("transform").get("a")!.x = 20;
    w.tick(40);
    expect(w.store("butin").get(id)!.attente).toBe(0);
    // Une boîte de munitions.
    const boite = w.ctx.world.create();
    w.store("transform").add(boite, { x: 20, y: -140, z: 0.3 });
    w.store("butin").add(boite, { sorte: "munitions", retour: 0, attente: 0 });
    w.tick();
    expect(w.store("sac").get("a")!.munitions).toBe(ARMES.arbalete!.chargeur + BOITE);
    expect(w.store("butin").has(boite)).toBe(false);
  });

  it("une grosse chute fait mal, une petite non", () => {
    const w = monde();
    w.joueur("a", 0, -100, 0);
    let vy = 0;
    const tombe = (jusqua: number) => {
      const t = w.store("transform").get("a")!;
      while ((t.y as number) > jusqua) {
        vy -= 9.81 / 30;
        t.y = Math.max(jusqua, (t.y as number) + vy / 30);
        w.tick();
      }
      vy = 0;
      w.tick(3); // posé
    };
    tombe(-103); // 3 m
    expect(w.store("vie").get("a")!.pv).toBe(PV_MAX);
    tombe(-125); // 22 m : ~21 m/s
    const pv = w.store("vie").get("a")!.pv as number;
    expect(pv).toBeLessThan(PV_MAX);
    expect(pv).toBeGreaterThan(0);
  });

  it("choisir une arme qu'on n'a pas ne fait rien", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    w.store("sac").add("a", { arme: "", armes: "pistolet", munitions: 5 });
    w.handlers.choisir!("a", { arme: "arbalete" });
    expect(w.store("sac").get("a")!.arme).toBe("");
    w.handlers.choisir!("a", { arme: "pistolet" });
    expect(w.store("sac").get("a")!.arme).toBe("pistolet");
  });
});
