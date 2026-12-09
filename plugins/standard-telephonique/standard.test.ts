import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import setup, { DESK, POSTS } from "./server.js";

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
    scoreStore: () => stores.get("operatorScore")!,
    addPlayer: (id: string, x = DESK.x, z = DESK.z) => {
      entities.add(id);
      store("player").add(id, { name: "Zorg" });
      store("transform").add(id, { x, z });
      events.get("player:join")!({ id, name: "Zorg" });
    },
    tick: () => events.get("tick")!({ dt: 1 / 30, tick: 1 }),
  };
}

const callEntries = (c: ReturnType<typeof fakeCtx>) => [...c.callStore().entries()];

describe("standard-telephonique (serveur)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-01-01T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("fait sonner un appel quand des joueurs sont là, avec une ligne libre", () => {
    const c = fakeCtx();
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.addPlayer("p1");
    c.tick();

    const calls = callEntries(c);
    expect(calls).toHaveLength(1);
    const [, call] = calls[0]!;
    expect(call.line).toBe(1);
    expect(POSTS).toContain(call.dest);
    expect(c.broadcasts.some((b) => b.type === "ring")).toBe(true);
  });

  it("ne fait rien sonner sans joueur", () => {
    const c = fakeCtx();
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    expect(callEntries(c)).toHaveLength(0);
  });

  it("récompense un bon branchement près du standard", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    const [id, call] = callEntries(c)[0]!;

    c.handlers.patch!("p1", { line: call.line, dest: call.dest });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: true } });
    expect(c.scoreStore().get("p1")).toMatchObject({ points: 1 });
    expect(c.data.get("total:Zorg")).toBe(1);
    expect(c.emitted).toContainEqual({ name: "standard:patched", data: { id: "p1", caller: call.caller, city: call.city, dest: call.dest } });
    expect(c.callStore().has(id)).toBe(false);
  });

  it("fait raccrocher un mauvais branchement, sans point", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    const [id, call] = callEntries(c)[0]!;
    const wrong = POSTS.find((p) => p !== call.dest)!;

    c.handlers.patch!("p1", { line: call.line, dest: wrong });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: false } });
    expect(c.scoreStore().get("p1")).toMatchObject({ points: 0 });
    expect(c.callStore().has(id)).toBe(false);
    expect(c.broadcasts.some((b) => b.type === "hangup")).toBe(true);
  });

  it("refuse de patcher loin du standard", () => {
    const c = fakeCtx();
    c.addPlayer("p1", DESK.x + 40, DESK.z);
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    const [id, call] = callEntries(c)[0]!;

    c.handlers.patch!("p1", { line: call.line, dest: call.dest });

    expect(c.sent.at(-1)).toMatchObject({ to: "p1", type: "feedback", payload: { ok: false } });
    expect(c.callStore().has(id)).toBe(true);
  });

  it("raccroche l'appel qui a trop attendu", () => {
    const c = fakeCtx();
    c.addPlayer("p1");
    vi.setSystemTime(new Date(Date.now() + 13_000));
    c.tick();
    const [id] = callEntries(c)[0]!;

    vi.setSystemTime(new Date(Date.now() + 46_000));
    c.tick();

    expect(c.callStore().has(id)).toBe(false);
    expect(c.broadcasts.at(-1)?.type).toBe("hangup");
  });
});
