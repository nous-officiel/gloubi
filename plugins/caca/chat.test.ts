import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAT, PORTEE_BROSSE, SALE, aPortee, emplacement, libre, piecesChat, rattrapage, taille, toucheCrotte } from "./chat.js";
import { CACA, RAYON } from "./forme.js";
import setup from "./server.js";

const HEURE = CHAT.periode * 1000;
afterEach(() => void vi.useRealTimers());

/** Un faux monde où tourne le plugin caca ; `donnees` : son stockage, à garder d'un démarrage à l'autre. */
function monde(donnees = new Map<string, unknown>()) {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => void m.set(id, Object.assign(m.get(id) ?? {}, init)),
      get: (id: string) => m.get(id),
      has: (id: string) => m.has(id),
      remove: (id: string) => void m.delete(id),
      entries: () => m.entries(),
    };
  };
  const listeners = new Map<string, Array<(d: never) => void>>();
  const handlers = new Map<string, (from: string, p: unknown) => void>();
  let n = 0;
  const ctx = {
    name: "caca",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    compte: (id: string) => `compte-${id}`,
    store: { get: (k: string) => donnees.get(k), set: (k: string, v: unknown) => void donnees.set(k, structuredClone(v)) },
    defineComponent: (c: string) => store(c),
    component: (c: string) => store(c),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: (type: string, schema: { safeParse(v: unknown): { success: boolean; data?: unknown } }, fn: (from: string, p: unknown) => void) =>
      void handlers.set(type, (from, p) => {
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
  };
  setup(ctx as never);
  ctx.emit("world:ready", {});
  const crottes = () => [...comps.get("crotte")!.keys()].map((id) => ({ id, ...(comps.get("transform")!.get(id) as { x: number; z: number }), ...(comps.get("crotte")!.get(id) as { sale: number }) }));
  const joueur = (id: string, x: number, z: number) => {
    store("player").add(id, { name: id });
    store("transform").add(id, { x, y: 0.5, z });
  };
  const tick = (secondes: number) => {
    for (let t = 0; t < secondes; t += 0.1) {
      vi.advanceTimersByTime(100);
      ctx.emit("tick", { dt: 0.1, tick: 0 });
    }
  };
  const frotter = (id: string) => {
    vi.advanceTimersByTime(400); // la recharge de la brosse
    handlers.get("frotter")!(id, {});
  };
  return { ctx, comps, donnees, crottes, joueur, tick, frotter, chat: () => [...comps.get("chatGeant")!.values()][0] as { action: string; crottes: number; prochain: number } };
}

describe("le gros chat", () => {
  it("rattrape les cacas faits serveur éteint, sans limite", () => {
    expect(rattrapage(0, HEURE * 0.9)).toEqual({ n: 0, derniere: 0 });
    expect(rattrapage(0, HEURE * 3.5)).toEqual({ n: 3, derniere: HEURE * 3 });
    expect(rattrapage(0, HEURE * 500.2)).toEqual({ n: 500, derniere: HEURE * 500 });
  });

  it("une fois la Place pleine, il les fait les unes sur les autres", () => {
    const poses: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < 1500; i++) poses.push(emplacement(Math.random, poses));
    expect(poses).toHaveLength(1500);
    for (const p of poses) {
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(CHAT.zone + 1e-9);
      expect(Math.hypot(p.x - CACA.x, p.z - CACA.z)).toBeGreaterThan(RAYON);
    }
  });

  it("dépose ses crottes sur la Place, pas dans le gros caca ni les unes sur les autres", () => {
    const poses: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < 60; i++) {
      const p = emplacement(Math.random, poses);
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(CHAT.zone);
      expect(Math.hypot(p.x - CACA.x, p.z - CACA.z)).toBeGreaterThan(RAYON + 1);
      poses.push(p);
    }
    expect(libre(CACA.x, CACA.z, [])).toBe(false);
    expect(libre(poses[0]!.x + 0.5, poses[0]!.z, poses)).toBe(false);
  });

  it("on la brosse de loin, sans avoir besoin de marcher dedans", () => {
    const c = { x: 0, z: 0, sale: SALE };
    expect(toucheCrotte(c, 0.8, 0.5, 0)).toBe(true);
    expect(toucheCrotte(c, 1.6, 0.5, 0)).toBe(false);
    expect(aPortee([["a", c]], 1.6, 0)?.[0]).toBe("a");
    expect(aPortee([["a", c]], PORTEE_BROSSE + 0.1, 0)).toBeUndefined();
    expect(taille(SALE)).toBe(1);
    expect(taille(1)).toBeLessThan(taille(2));
  });

  it("est gros, avec quatre pattes et une queue", () => {
    const p = piecesChat();
    expect(p.filter((x) => x.patte).length).toBe(4);
    expect(p.some((x) => x.tangage !== undefined)).toBe(true);
    expect(Math.max(...p.map((x) => x.y))).toBeGreaterThan(2.8);
  });

  it("fait un caca par heure ; on le nettoie en trois coups de brosse", () => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    const m = monde();
    expect(m.crottes()).toHaveLength(0);
    expect(m.chat().prochain * 1000 - Date.now()).toBeCloseTo(CHAT.premier * 1000, -3);

    // Le premier arrive vite (un serveur tout neuf) ; il lui faut le temps d'aller à son coin.
    m.tick(CHAT.premier + 60);
    expect(m.crottes()).toHaveLength(1);
    expect(m.ctx.broadcast).toHaveBeenCalledWith("plop", expect.anything());
    expect(m.chat().crottes).toBe(1);

    // Le joueur la brosse à 1,8 m : sans marcher dedans.
    const [c] = m.crottes();
    m.joueur("p", c!.x + 1.8, c!.z);
    m.frotter("p");
    m.frotter("p");
    expect(m.crottes()[0]!.sale).toBe(1);
    m.frotter("p");
    expect(m.crottes()).toHaveLength(0);
    expect(m.ctx.sendTo).toHaveBeenCalledWith("p", "nettoye", { perso: 1, restantes: 0 });
    expect(m.donnees.get("nettoyes:compte-p")).toBe(1);
    expect(m.comps.get("pue")?.has("p") ?? false).toBe(false);

    // Trop loin : rien.
    m.frotter("p");
    expect(m.ctx.sendTo).toHaveBeenCalledWith("p", "rien", {});

    // Une heure plus tard, la suivante.
    m.tick(CHAT.periode);
    expect(m.crottes()).toHaveLength(1);
  });

  it("qui marche dans une crotte pue", () => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    const m = monde();
    m.tick(CHAT.premier + 60);
    const [c] = m.crottes();
    m.joueur("p", c!.x + 0.3, c!.z);
    m.tick(0.2);
    expect(m.comps.get("pue")?.get("p")).toBeDefined();
  });

  it("les crottes survivent au redémarrage, et celles faites pendant l'absence apparaissent", () => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    const m = monde();
    m.tick(CHAT.premier + 60);
    expect(m.crottes()).toHaveLength(1);
    // Le serveur s'éteint cinq heures.
    vi.advanceTimersByTime(5 * HEURE);
    const m2 = monde(m.donnees);
    expect(m2.crottes()).toHaveLength(6);
    // Et il ne refait pas tout de suite un caca de plus.
    m2.tick(30);
    expect(m2.crottes()).toHaveLength(6);
  });
});
