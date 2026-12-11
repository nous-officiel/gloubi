// Le plugin combat dans un faux monde : composants en Map, bus d'événements, entrées.
import { describe, expect, it, vi } from "vitest";
import { ARMES, ATOURS, BOITE, PV_MAX } from "./armes.js";
import setup from "./server.js";

type Row = Record<string, unknown>;

function monde(base = new Map<string, unknown>()) {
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
    store: {
      get: (k: string) => (base.has(k) ? JSON.parse(JSON.stringify(base.get(k))) : undefined),
      set: (k: string, v: unknown) => void base.set(k, JSON.parse(JSON.stringify(v))),
      delete: (k: string) => void base.delete(k),
      keys: (p = "") => [...base.keys()].filter((k) => k.startsWith(p)).sort(),
    },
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
  const joueur = (id: string, x: number, y: number, z: number, compte = `c_${id}`) => {
    store("player").add(id, { name: id.toUpperCase() });
    store("transform").add(id, { x, y, z, qx: 0, qy: 0, qz: 0, qw: 1 });
    ctx.emit("player:join", { id, name: id, compte });
  };
  const part = (id: string, compte = `c_${id}`) => {
    ctx.emit("player:leave", { id, name: id, compte });
    ctx.world.destroy(id);
  };
  return { ctx, store, inputs, handlers, tick, joueur, part, base };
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

  it("une téléportation vers le bas n'est pas une chute, même courte", () => {
    const w = monde();
    w.joueur("a", 0, -100, 0);
    w.tick(3);
    for (const d of [2, 5, 30, 400]) {
      const t = w.store("transform").get("a")!;
      t.y = (t.y as number) - d; // des gradins vers la salle, de la salle vers la Place…
      w.tick(3);
    }
    expect(w.store("vie").get("a")!.pv).toBe(PV_MAX);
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

describe("combat : points d'accroche (boss, objets uniques)", () => {
  const monstre = (w: ReturnType<typeof monde>, id: string, x: number, y: number, z: number, pv: number) => {
    w.store("transform").add(id, { x, y, z, qx: 0, qy: 0, qz: 0, qw: 1 });
    w.store("vie").add(id, { pv, max: pv });
  };

  it("un tir touche une entité qui a des pv ; à 0, combat:ko prévient son plugin", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    monstre(w, "boss", 0, -140, 10, 30);
    const ko = vi.fn();
    w.ctx.on("combat:ko", ko);
    w.store("sac").add("a", { arme: "pistolet", armes: "pistolet", munitions: 5 });
    w.ctx.on("physics:raycast", (q) => void ((q as { hit?: unknown }).hit = { id: "boss", x: 0, y: -140, z: 9, nx: 0, ny: 0, nz: -1, distance: 9 }));
    w.inputs.set("a", { dx: 0, dy: 0, dz: 1, feu: true });
    w.tick(2);
    expect(w.store("vie").get("boss")!.pv).toBe(30 - ARMES.pistolet!.degats);
    w.tick(12);
    expect(ko).toHaveBeenCalledOnce();
    expect(ko).toHaveBeenCalledWith(expect.objectContaining({ id: "boss", par: "a" }));
    expect(w.store("transform").get("boss")).toBeDefined(); // rien d'autre : c'est au plugin du boss de décider
  });

  it("combat:reapparition choisit où revient un mort", () => {
    const w = monde();
    w.joueur("a", 50, -140, 50);
    w.ctx.on("combat:reapparition", (r) => Object.assign(r as object, { x: 1000, y: -95, z: 7 }));
    w.ctx.emit("combat:degats", { id: "a", montant: 500 });
    w.tick();
    expect(w.store("transform").get("a")).toMatchObject({ x: 1000, y: -95, z: 7 });
  });

  it("la Cape du Rideau protège, puis rend intouchable un instant ; elle tombe à la mort", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    w.store("sac").add("a", { atours: "cape" });
    w.ctx.emit("combat:degats", { id: "a", montant: 20 });
    w.tick();
    expect(w.store("vie").get("a")!.pv).toBe(PV_MAX - Math.round(20 * (1 - ATOURS.cape!.protection)));
    const pv = w.store("vie").get("a")!.pv;
    w.ctx.emit("combat:degats", { id: "a", montant: 20 }); // pendant le rideau
    w.tick();
    expect(w.store("vie").get("a")!.pv).toBe(pv);
    w.ctx.emit("combat:degats", { id: "a", montant: 999 });
    w.tick(60);
    w.ctx.emit("combat:degats", { id: "a", montant: 999 });
    w.tick();
    expect(w.store("sac").get("a")!.atours).toBe("");
    expect([...w.store("butin").entries()].map(([, b]) => b.sorte)).toContain("cape");
  });

  it("Baguette du Maestro : explosion autour de l'impact, et la série fait monter les dégâts", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    monstre(w, "boss", 0, -140, 10, 10_000);
    monstre(w, "voisin", 1, -140, 10, 10_000);
    w.store("sac").add("a", { arme: "baguette", armes: "baguette", munitions: 10 });
    w.ctx.on("physics:raycast", (q) => void ((q as { hit?: unknown }).hit = { id: "boss", x: 0, y: -140, z: 9.6, nx: 0, ny: 0, nz: -1, distance: 9.6 }));
    w.inputs.set("a", { dx: 0, dy: 0, dz: 1, feu: true });
    w.tick(2);
    const premier = 10_000 - (w.store("vie").get("boss")!.pv as number);
    expect(premier).toBe(ARMES.baguette!.degats);
    expect(w.store("vie").get("voisin")!.pv).toBeLessThan(10_000); // pris dans l'explosion
    w.tick(30 * 3); // quelques tirs de plus, sans être touché
    const total = 10_000 - (w.store("vie").get("boss")!.pv as number);
    const tirs = 10 - (w.store("sac").get("a")!.munitions as number);
    expect(total).toBeGreaterThan(tirs * ARMES.baguette!.degats); // la série a payé
  });

  it("Diapason Brisé : l'onde soigne les joueurs proches et repousse le reste, sans munitions", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    w.joueur("b", 2, -140, 0);
    monstre(w, "boss", 0, -140, 4, 500);
    w.store("vie").get("b")!.pv = 50;
    w.store("sac").add("a", { arme: "diapason", armes: "diapason", munitions: 0 });
    const lance = vi.fn();
    w.ctx.on("physics:launch", lance);
    w.inputs.set("a", { dx: 0, dy: 0, dz: 1, feu: true });
    w.tick(2);
    expect(w.store("vie").get("b")!.pv).toBe(50 + ARMES.diapason!.soigne!);
    expect(w.store("vie").get("boss")!.pv).toBe(500 - ARMES.diapason!.degats);
    expect(lance).toHaveBeenCalledWith(expect.objectContaining({ id: "boss" }));
  });

  it("un objet inconnu se ramasse si un plugin le prend (combat:ramasse)", () => {
    const w = monde();
    w.joueur("a", 0, -140, 0);
    const miettes = w.ctx.world.create();
    w.store("transform").add(miettes, { x: 0.5, y: -140, z: 0 });
    w.store("butin").add(miettes, { sorte: "miettes", retour: 0, attente: 0 });
    w.tick();
    expect(w.store("butin").has(miettes)).toBe(true); // personne ne s'en occupe
    w.ctx.on("combat:ramasse", (q) => void ((q as { pris: boolean }).pris = true));
    w.tick();
    expect(w.store("butin").has(miettes)).toBe(false);
  });

  describe("le sac suit le compte", () => {
    it("on retrouve armes, munitions, atours et pv en revenant, même après un redémarrage", () => {
      const w = monde();
      w.joueur("a", 50, -140, 50);
      w.store("sac").add("a", { arme: "arbalete", armes: "pistolet,arbalete", munitions: 31, atours: "cape" });
      w.store("vie").get("a")!.pv = 64;
      w.tick();
      w.part("a");
      // Le serveur redémarre : un monde neuf, la même base.
      const w2 = monde(w.base);
      w2.joueur("a2", 0, 3, 0, "c_a");
      expect(w2.store("sac").get("a2")).toMatchObject({ arme: "arbalete", armes: "pistolet,arbalete", munitions: 31, atours: "cape" });
      expect(w2.store("vie").get("a2")!.pv).toBe(64);
      // Un autre compte arrive les mains vides.
      w2.joueur("b", 0, 3, 0);
      expect(w2.store("sac").get("b")).toMatchObject({ arme: "", armes: "", munitions: 0, atours: "" });
    });

    it("mourir vide le sac pour de bon : on revient les mains vides", () => {
      const w = monde();
      w.joueur("a", 50, -140, 50);
      w.store("sac").add("a", { arme: "pistolet", armes: "pistolet", munitions: 10 });
      w.tick();
      w.ctx.emit("combat:degats", { id: "a", montant: 500, par: "b", cause: "tir" });
      w.tick();
      w.part("a");
      w.joueur("a2", 0, 3, 0, "c_a");
      expect(w.store("sac").get("a2")).toMatchObject({ arme: "", armes: "", munitions: 0 });
      expect(w.store("vie").get("a2")!.pv).toBe(PV_MAX);
    });

    it("partie reprise ailleurs : la nouvelle session lit le sac, l'ancienne n'écrit plus", () => {
      const w = monde();
      w.joueur("ici", 50, -140, 50, "c_x");
      w.store("sac").add("ici", { arme: "pistolet", armes: "pistolet", munitions: 20 });
      w.tick();
      // La même personne reprend sur une autre machine, avant que l'ancienne session soit partie.
      w.joueur("labas", 0, 3, 0, "c_x");
      expect(w.store("sac").get("labas")).toMatchObject({ armes: "pistolet", munitions: 20 });
      w.store("sac").get("labas")!.munitions = 12;
      w.store("sac").get("ici")!.munitions = 0;
      w.tick();
      w.part("ici", "c_x");
      w.tick();
      expect((w.base.get("sac:c_x") as { munitions: number }).munitions).toBe(12);
      w.part("labas", "c_x");
      expect((w.base.get("sac:c_x") as { munitions: number }).munitions).toBe(12);
    });

    it("un sac abîmé ou d'une arme disparue est relu sans planter", () => {
      const base = new Map<string, unknown>([["sac:c_a", { arme: "bazooka", armes: "bazooka,pistolet,toString", munitions: 5000, atours: "cape,chapeau", pv: -3 }]]);
      const w = monde(base);
      w.joueur("a", 0, 3, 0);
      expect(w.store("sac").get("a")).toMatchObject({ arme: "pistolet", armes: "pistolet", munitions: 999, atours: "cape" });
      expect(w.store("vie").get("a")!.pv).toBe(PV_MAX);
    });

    it("un invité qui rejoint son compte y verse son sac", () => {
      const w = monde();
      w.base.set("sac:c_invite", { arme: "mitraillette", armes: "mitraillette", munitions: 40, atours: "", pv: 30 });
      w.base.set("sac:c_compte", { arme: "pistolet", armes: "pistolet", munitions: 5, atours: "cape", pv: 80 });
      w.ctx.emit("compte:fusion", { de: "c_invite", vers: "c_compte" });
      expect(w.base.has("sac:c_invite")).toBe(false);
      expect(w.base.get("sac:c_compte")).toEqual({ arme: "pistolet", armes: "pistolet,mitraillette", munitions: 45, atours: "cape", pv: 80 });
    });

    it("la relance de prestige vide tous les sacs, en jeu comme en base", () => {
      const w = monde();
      w.base.set("sac:c_absent", { arme: "pistolet", armes: "pistolet", munitions: 5, atours: "", pv: 50 });
      w.joueur("a", 50, -140, 50);
      w.store("sac").add("a", { arme: "pistolet", armes: "pistolet", munitions: 10, atours: "cape" });
      w.store("vie").get("a")!.pv = 20;
      w.tick();
      w.ctx.emit("progression:relance", { prestige: 1, par: "A" });
      expect(w.store("sac").get("a")).toMatchObject({ arme: "", armes: "", munitions: 0, atours: "" });
      expect(w.store("vie").get("a")!.pv).toBe(PV_MAX);
      expect(w.base.has("sac:c_absent")).toBe(false);
      expect(w.base.get("sac:c_a")).toMatchObject({ armes: "", munitions: 0 });
    });
  });
});
