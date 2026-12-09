import { describe, expect, it, vi } from "vitest";
import { advance, buy, click, fmt, freshState, loadState, MACHINES, priceOf, ratePerSecond } from "./game.js";
import setup from "./server.js";

describe("idle (règles)", () => {
  it("produit selon les machines, et plafonne le hors-ligne", () => {
    const s = freshState(0);
    s.owned.mixeur = 2;
    expect(advance(s, 10_000)).toBeCloseTo(20);
    expect(advance(s, 10_000 + 3_600_000, 60)).toBeCloseTo(120);
  });

  it("achète tant qu'on peut payer, et le prix monte", () => {
    const s = freshState(0);
    const cuillere = MACHINES[0]!;
    expect(buy(s, cuillere, 1, "a").ok).toBe(false);
    s.gloubis = 40;
    const r = buy(s, cuillere, 10, "a");
    expect(r).toMatchObject({ ok: true, count: 2, spent: 15 + 18 });
    expect(priceOf(s, cuillere)).toBe(Math.ceil(15 * 1.15 ** 2));
    expect(ratePerSecond(s)).toBeCloseTo(0.4);
  });

  it("un clic rapporte au moins 1 et compte pour le joueur", () => {
    const s = freshState(0);
    click(s, "Zorg");
    expect(s.gloubis).toBe(1);
    expect(s.fans.Zorg).toBe(1);
  });

  it("relit un état abîmé sans planter", () => {
    const s = loadState({ gloubis: "beaucoup", owned: { mixeur: 3.7, x: 9 }, fans: null }, 5);
    expect(s.gloubis).toBe(0);
    expect(s.owned.mixeur).toBe(3);
    expect(s.at).toBe(5);
  });

  it("formate les grands nombres", () => {
    expect(fmt(1_500_000)).toMatch(/^1,5 M$/);
  });
});

describe("idle (serveur)", () => {
  function fakeCtx() {
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const data = new Map<string, unknown>();
    const ctx = {
      name: "idle",
      on: vi.fn(),
      emit: vi.fn(),
      log: vi.fn(),
      broadcast: vi.fn(),
      sendTo: vi.fn(),
      component: () => ({ get: () => ({ name: "Zorg" }) }),
      store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v) },
      onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
        handlers[type] = (from, p) => fn(from, schema.parse(p));
      },
    };
    setup(ctx as never);
    return { ctx, handlers, data };
  }

  it("compte les clics, en limitant la cadence", () => {
    const { ctx, handlers } = fakeCtx();
    handlers.click!("a", {});
    handlers.click!("a", {}); // trop rapproché : ignoré
    handlers.click!("b", {});
    expect(ctx.broadcast).toHaveBeenCalledTimes(2);
    expect(ctx.broadcast).toHaveBeenCalledWith("pop", { name: "Zorg", gain: 1 }, { except: "a" });
  });

  it("achète, prévient et sauvegarde quand il y a de quoi", () => {
    const { ctx, handlers, data } = fakeCtx();
    handlers.buy!("a", { machine: "cuillere" });
    expect(ctx.emit).not.toHaveBeenCalled();
    for (let i = 0; i < 15; i++) handlers.click!(`p${i}`, {});
    handlers.buy!("a", { machine: "cuillere", count: 5 });
    expect(ctx.emit).toHaveBeenCalledWith("idle:achat", { id: "a", name: "Zorg", machine: "cuillere", count: 1 });
    expect(data.get("state")).toMatchObject({ owned: { cuillere: 1 } });
  });

  it("refuse les messages mal formés", () => {
    const { handlers } = fakeCtx();
    expect(() => handlers.buy!("a", { machine: "cuillere", count: 1e9 })).toThrow();
    handlers.buy!("a", { machine: "licorne" }); // machine inconnue : rien
  });
});
