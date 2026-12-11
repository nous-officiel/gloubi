import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import setup, { PARCOURS, TREMPLIN } from "./server.js";

type AnyStore = {
  add(id: string, init?: Record<string, unknown>): Record<string, unknown>;
  get(id: string): Record<string, unknown> | undefined;
  has(id: string): boolean;
  remove(id: string): void;
  entries(): IterableIterator<[string, Record<string, unknown>]>;
  size: number;
};

function fakeCtx() {
  const stores = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string): AnyStore => {
    let m = stores.get(name);
    if (!m) {
      m = new Map();
      stores.set(name, m);
    }
    const ref = m;
    return {
      add: (id, init) => {
        ref.set(id, { ...(ref.get(id) ?? {}), ...init });
        return ref.get(id)!;
      },
      get: (id) => ref.get(id),
      has: (id) => ref.has(id),
      remove: (id) => void ref.delete(id),
      entries: () => ref.entries(),
      get size() {
        return ref.size;
      },
    };
  };
  const entities = new Set<string>();
  let nextId = 0;

  const events = new Map<string, (data: unknown) => void>();
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  const sent: { to: string; type: string; payload: unknown }[] = [];
  const broadcasts: { type: string; payload: unknown }[] = [];
  const inputs = new Map<string, Record<string, unknown>>();
  const data = new Map<string, unknown>();

  const ctx = {
    name: "santiag-air-race",
    log: vi.fn(),
    on: (name: string, fn: (data: unknown) => void) => void events.set(name, fn),
    emit: vi.fn(),
    broadcast: (type: string, payload?: unknown) => void broadcasts.push({ type, payload }),
    sendTo: (to: string, type: string, payload?: unknown) => void sent.push({ to, type, payload }),
    component: (name: string) => store(name),
    defineComponent: (name: string) => store(name),
    defineInput: () => {},
    input: (name: string, id: string) => inputs.get(`${name}:${id}`),
    world: {
      create: () => {
        const id = `e${nextId++}`;
        entities.add(id);
        return id;
      },
      destroy: (id: string) => {
        entities.delete(id);
        for (const m of stores.values()) m.delete(id);
      },
      exists: (id: string) => entities.has(id),
      query: (...components: string[]) =>
        [...entities].filter((id) => components.every((c) => stores.get(c)?.has(id))),
    },
    store: {
      get: (k: string) => data.get(k),
      set: (k: string, v: unknown) => void data.set(k, v),
      delete: (k: string) => void data.delete(k),
      keys: () => [...data.keys()],
    },
    onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => fn(from, schema.parse(p));
    },
  };
  setup(ctx as never);

  return {
    ctx,
    events,
    sent,
    broadcasts,
    inputs,
    data,
    monteStore: () => stores.get("santiagMonte")!,
    moveStore: () => stores.get("move")!,
    bodyStore: () => stores.get("body")!,
    transformStore: () => stores.get("transform")!,
    addPlayer: (id: string, x = TREMPLIN.x - 1, z = TREMPLIN.z, y = 1) => {
      entities.add(id);
      store("player").add(id, { name: "Zorg" });
      store("transform").add(id, { x, y, z });
      store("move").add(id, { x: 0, z: 0, speed: 5, jump: false, jumpSpeed: 6.5, fall: 0 });
      store("body").add(id, { gravity: 1 });
      events.get("player:join")!({ id, name: "Zorg", compte: `c_${id}` });
    },
    setInput: (name: string, id: string, v: Record<string, unknown>) => void inputs.set(`${name}:${id}`, v),
    tick: () => events.get("tick")!({ dt: 1 / 30, tick: 1 }),
  };
}

describe("santiag-air-race (serveur)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const monte = (c: ReturnType<typeof fakeCtx>, id = "p1") => {
    c.addPlayer(id);
    c.setInput("santiag", id, { monte: true, boost: false });
    c.tick();
    c.setInput("santiag", id, { monte: false, boost: false });
    return [...c.monteStore().entries()][0]!;
  };

  it("monte en santiag près du tremplin : vitesse de course, plané, flotte", () => {
    const c = fakeCtx();
    const [entity] = monte(c);

    expect(c.monteStore().get(entity)).toMatchObject({ cavalier: "p1" });
    expect(c.moveStore().get("p1")).toMatchObject({ speed: 20, fall: 8 });
    // Espace relâché, immobile : le servo pique déjà du nez vers la descente visée.
    expect(c.bodyStore().get("p1")).toMatchObject({ gravity: -1.4 });
    expect(c.sent.some((s) => s.type === "santiag:monte")).toBe(true);
    expect(c.sent.some((s) => s.type === "santiag:circuit")).toBe(true);
  });

  it("refuse de monter loin du tremplin", () => {
    const c = fakeCtx();
    c.addPlayer("p1", 200, 200);
    c.setInput("santiag", "p1", { monte: true, boost: false });
    c.tick();

    expect(c.monteStore().size).toBe(0);
  });

  it("booste avec Maj", () => {
    const c = fakeCtx();
    monte(c);
    c.setInput("santiag", "p1", { monte: false, boost: true });
    c.tick();

    expect(c.moveStore().get("p1")).toMatchObject({ speed: 34 });
  });

  it("le servo vise la montée avec Espace, la descente plane sans", () => {
    const c = fakeCtx();
    monte(c);
    const t = c.transformStore().get("p1")!;
    const dt = 1 / 30;

    // Espace tenu, immobile : la pesanteur part vers le haut (butée).
    c.setInput("move", "p1", { x: 0, z: 0, jump: true });
    c.tick();
    expect(c.bodyStore().get("p1")!.gravity).toBe(1.4);

    // Espace relâché, déjà en descente à la bonne vitesse : servo neutre.
    c.setInput("move", "p1", { x: 0, z: 0, jump: false });
    t.y = (t.y as number) - 5.5 * dt;
    c.tick();
    expect(Math.abs(c.bodyStore().get("p1")!.gravity as number)).toBeLessThan(0.2);
  });

  it("valide les portes dans l'ordre, chronomètre au 1 et enregistre le tour", () => {
    const c = fakeCtx();
    monte(c);
    const teleporte = (i: number) => {
      const [x, y, z] = PARCOURS[i]!;
      Object.assign(c.transformStore().get("p1")!, { x, y, z });
    };

    // Trop tôt : la porte 2 ne compte pas avant la porte 1.
    teleporte(1);
    c.tick();
    expect(c.sent.some((s) => s.type === "santiag:porte")).toBe(false);

    // Porte 1 : le chrono part.
    vi.setSystemTime(new Date(Date.now() + 2000));
    teleporte(0);
    c.tick();
    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "santiag:porte", payload: { passe: 1, total: PARCOURS.length } });

    // Les portes suivantes, dans l'ordre, jusqu'à l'avant-dernière.
    for (let i = 1; i < PARCOURS.length - 1; i++) {
      vi.setSystemTime(new Date(Date.now() + 1000));
      teleporte(i);
      c.tick();
    }
    expect(c.sent.at(-1)?.payload).toMatchObject({ passe: PARCOURS.length - 1 });

    // L'arrivée boucle le tour : chrono, record, et ré-armement.
    vi.setSystemTime(new Date(Date.now() + 5000));
    teleporte(PARCOURS.length - 1);
    c.tick();
    const tour = c.broadcasts.at(-1)!;
    expect(tour.type).toBe("santiag:tour");
    expect(tour.payload).toMatchObject({ nom: "Zorg", battu: true });
    const temps = (tour.payload as { temps: number }).temps;
    expect(temps).toBeGreaterThan(7000);
    expect(c.data.get("santiag:record:c_p1")).toBe(temps);

    // Le circuit se ré-arme : la porte 2 seule ne relance rien.
    teleporte(1);
    c.tick();
    expect(c.sent.filter((s) => s.type === "santiag:porte")).toHaveLength(PARCOURS.length - 1);
  });

  it("démonte avec E et rend la marche normale", () => {
    const c = fakeCtx();
    monte(c);
    c.setInput("santiag", "p1", { monte: true, boost: false });
    c.tick();

    expect(c.monteStore().size).toBe(0);
    expect(c.moveStore().get("p1")).toMatchObject({ speed: 5, fall: 0 });
    expect(c.bodyStore().get("p1")).toMatchObject({ gravity: 1 });
    expect(c.sent.some((s) => s.type === "santiag:démonte")).toBe(true);
  });

  it("nettoie au départ du joueur", () => {
    const c = fakeCtx();
    monte(c);
    c.events.get("player:leave")!({ id: "p1", name: "Zorg", compte: "c_p1" });

    expect(c.monteStore().size).toBe(0);
  });
});
