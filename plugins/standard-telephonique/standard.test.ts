import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import setup, { DESK, JOURNAL_MAX, POSTS } from "./server.js";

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
  const emitted: { name: string; data: unknown }[] = [];
  const data = new Map<string, unknown>();

  const ctx = {
    name: "standard-telephonique",
    log: vi.fn(),
    on: (name: string, fn: (data: unknown) => void) => void events.set(name, fn),
    emit: (name: string, d: unknown) => void emitted.push({ name, data: d }),
    broadcast: (type: string, payload?: unknown) => void broadcasts.push({ type, payload }),
    sendTo: (to: string, type: string, payload?: unknown) => void sent.push({ to, type, payload }),
    component: (name: string) => store(name),
    defineComponent: (name: string) => store(name),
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
    handlers,
    events,
    sent,
    broadcasts,
    emitted,
    data,
    callStore: () => stores.get("switchboardCall")!,
    cordStore: () => stores.get("switchboardCord")!,
    scoreStore: () => stores.get("operatorScore")!,
    addPlayer: (id: string, x = DESK.x, z = DESK.z) => {
      entities.add(id);
      store("player").add(id, { name: "Zorg" });
      store("transform").add(id, { x, z });
      events.get("player:join")!({ id, name: "Zorg", compte: `c_${id}` });
    },
    tick: () => events.get("tick")!({ dt: 1 / 30, tick: 1 }),
  };
}

const spawnCall = (c: ReturnType<typeof fakeCtx>) => {
  vi.setSystemTime(new Date(Date.now() + 13_000));
  c.tick();
  return [...c.callStore().entries()][0]!;
};

describe("standard-telephonique (serveur)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("fait sonner un appel quand des joueurs sont là, avec une ligne libre", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [id, call] = spawnCall(c);

    expect(call.line).toBe(1);
    expect(POSTS).toContain(call.dest);
    expect(c.broadcasts.some((b) => b.type === "ring")).toBe(true);
    expect(c.callStore().has(id)).toBe(true);
  });

  it("ne fait rien sonner sans joueur", () => {
    const c = fakeCtx();
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    expect(c.callStore().size).toBe(0);
  });

  it("fait clignoter la lampe de la ligne qui attend", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    c.events.get("world:ready")!(undefined);
    spawnCall(c);
    const shapes = c.ctx.component("shape");
    const lamp = [...shapes.entries()].find(([, s]) => s.color === "#d43a2f");
    expect(lamp).toBeDefined();
    const [lampId] = lamp!;

    vi.setSystemTime(new Date(Date.now() + 460));
    c.tick();
    const eteinte = shapes.get(lampId)!.color;
    expect(eteinte).not.toBe("#d43a2f");

    vi.setSystemTime(new Date(Date.now() + 460));
    c.tick();
    expect(shapes.get(lampId)!.color).toBe("#d43a2f");
  });

  it("sort un cordon sur la ligne qui sonne, puis le fiche sur le bon poste", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [, call] = spawnCall(c);

    c.handlers.grab!("p1", { line: call.line });
    const cords = [...c.cordStore().entries()];
    expect(cords).toHaveLength(1);
    const [cordId, cord] = cords[0]!;
    expect(cord).toMatchObject({ line: call.line, plugged: false, holder: "p1" });

    const destIndex = POSTS.indexOf(call.dest as string);
    c.handlers.plug!("p1", { dest: destIndex });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: true } });
    expect(c.scoreStore().get("p1")).toMatchObject({ points: 1 });
    expect(c.data.get("total:c_p1")).toBe(1);
    expect(c.emitted).toContainEqual({ name: "standard:patched", data: { id: "p1", caller: call.caller, city: call.city, dest: call.dest } });
    expect(c.cordStore().has(cordId)).toBe(false);
  });

  it("fait raccrocher un mauvais branchement, sans point", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [, call] = spawnCall(c);
    c.handlers.grab!("p1", { line: call.line });
    const wrong = POSTS.findIndex((p) => p !== call.dest);

    c.handlers.plug!("p1", { dest: wrong });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: false } });
    expect(c.scoreStore().get("p1")).toMatchObject({ points: 0 });
    expect(c.callStore().size).toBe(0);
    expect(c.cordStore().size).toBe(0);
    expect(c.broadcasts.some((b) => b.type === "hangup")).toBe(true);
    expect(c.emitted).toContainEqual({ name: "standard:perdu", data: { id: "p1", caller: call.caller, city: call.city, dest: call.dest, raison: "mauvais-poste" } });
  });

  it("refuse de prendre un cordon loin du standard", () => {
    const c = fakeCtx();
    c.addPlayer("p1", DESK.x + 40, DESK.z);
    const [, call] = spawnCall(c);

    c.handlers.grab!("p1", { line: call.line });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: false } });
    expect(c.cordStore().size).toBe(0);
  });

  it("n'autorise qu'un cordon par joueur et par ligne", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [id1, call] = spawnCall(c);

    c.handlers.grab!("p1", { line: call.line });
    c.handlers.grab!("p1", { line: call.line });
    expect(c.cordStore().size).toBe(1);

    // Un autre joueur peut prendre un autre appel sur une autre ligne :
    // ici une seule ligne sonne, le second grab est refusé en silence.
    const [, cord] = [...c.cordStore().entries()][0]!;
    expect(cord.line).toBe(call.line);
    expect(c.callStore().has(id1)).toBe(true);
  });

  it("raccroche l'appel qui a trop attendu et rend le cordon sorti", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [id, call] = spawnCall(c);
    c.handlers.grab!("p1", { line: call.line });
    expect(c.cordStore().size).toBe(1);

    vi.setSystemTime(new Date(Date.now() + 46_000));
    c.tick();

    expect(c.callStore().has(id)).toBe(false);
    expect(c.cordStore().size).toBe(0);
    expect(c.broadcasts.at(-1)?.type).toBe("hangup");
    expect(c.emitted).toContainEqual({ name: "standard:perdu", data: { caller: call.caller, city: call.city, dest: call.dest, raison: "impatience" } });
  });

  it("rend le cordon au clic droit (cancel)", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [, call] = spawnCall(c);
    c.handlers.grab!("p1", { line: call.line });
    expect(c.cordStore().size).toBe(1);

    c.handlers.cancel!("p1", {});
    expect(c.cordStore().size).toBe(0);
    expect(c.callStore().size).toBe(1); // l'appel continue de sonner
  });

  it("fiche le cordon d'un joueur qui a quitté", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    const [, call] = spawnCall(c);
    c.handlers.grab!("p1", { line: call.line });
    expect(c.cordStore().size).toBe(1);

    c.events.get("player:leave")!({ id: "p1", name: "Zorg", compte: "c_p1" });
    expect(c.cordStore().size).toBe(0);
  });

  describe("tableau blanc", () => {
    const journalDuTableau = (c: ReturnType<typeof fakeCtx>) => {
      const [, b] = [...c.ctx.component("switchboardBoard").entries()][0]!;
      return JSON.parse(b!.journal as string) as Record<string, unknown>[];
    };
    /** Un appel de plus (le suivant arrive 12 à 25 s après le précédent). */
    const encoreUn = (c: ReturnType<typeof fakeCtx>) => {
      vi.setSystemTime(new Date(Date.now() + 26_000));
      c.tick();
      return [...c.callStore().entries()][0]!;
    };

    it("ne dit à personne qui demande quoi : les annonces ne portent que la ligne", () => {
      const c = fakeCtx();
      c.addPlayer("p1");
      const [, call] = spawnCall(c);
      c.handlers.grab!("p1", { line: call.line });
      c.handlers.plug!("p1", { dest: POSTS.indexOf(call.dest as string) });

      const dit = JSON.stringify([...c.broadcasts, ...c.sent.filter((m) => m.type !== "welcome")]);
      expect(dit).not.toContain(call.caller as string);
      expect(dit).not.toContain(call.dest as string);
      expect(c.broadcasts.find((b) => b.type === "ring")?.payload).toEqual({ line: call.line });
    });

    it("pose le tableau à côté du standard et y écrit les dénouements, le plus récent en haut", () => {
      const c = fakeCtx();
      c.addPlayer("p1");
      c.events.get("world:ready")!(undefined);
      expect(journalDuTableau(c)).toEqual([]);

      const [, call] = spawnCall(c);
      c.handlers.grab!("p1", { line: call.line });
      c.handlers.plug!("p1", { dest: POSTS.indexOf(call.dest as string) });
      expect(journalDuTableau(c)[0]).toEqual({ issue: "patche", caller: call.caller, dest: call.dest, par: "Zorg" });

      const [, deux] = encoreUn(c);
      const faux = POSTS.findIndex((p) => p !== deux.dest);
      c.handlers.grab!("p1", { line: deux.line });
      c.handlers.plug!("p1", { dest: faux });
      expect(journalDuTableau(c)[0]).toEqual({ issue: "mauvais-poste", caller: deux.caller, dest: deux.dest, vers: POSTS[faux], par: "Zorg" });
      expect(journalDuTableau(c)).toHaveLength(2);
    });

    it("tient la patience à la seconde, puis note l'abonné qui raccroche", () => {
      const c = fakeCtx();
      c.addPlayer("p1");
      c.events.get("world:ready")!(undefined);
      const [id, call] = spawnCall(c);
      expect(call.reste).toBe(45);

      vi.setSystemTime(new Date(Date.now() + 10_200));
      c.tick();
      expect(c.callStore().get(id)!.reste).toBe(35);

      vi.setSystemTime(new Date(Date.now() + 40_000));
      c.tick();
      expect(journalDuTableau(c)[0]).toEqual({ issue: "impatience", caller: call.caller, dest: call.dest });
    });

    it("ne garde que les derniers dénouements", () => {
      const c = fakeCtx();
      c.addPlayer("p1");
      c.events.get("world:ready")!(undefined);
      for (let i = 0; i < JOURNAL_MAX + 2; i++) {
        const [, call] = encoreUn(c);
        c.handlers.grab!("p1", { line: call.line });
        c.handlers.plug!("p1", { dest: POSTS.indexOf(call.dest as string) });
      }
      expect(journalDuTableau(c)).toHaveLength(JOURNAL_MAX);
    });
  });
});
