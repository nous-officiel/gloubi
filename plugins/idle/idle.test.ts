import { describe, expect, it, vi } from "vitest";
import {
  advance, bougerCours, buy, buyCapacity, buyUpgrade, capacity, click, COURS_MAX, COURS_MIN, essenceGain, fmt, freshState, HEAT_PER_CLICK,
  levelOf, loadState, MACHINES, nextLevelAt, priceOf, ratePerSecond, saisieVente, vidange,
} from "./game.js";
import setup from "./server.js";

const cuillere = MACHINES[0]!;
const mixeur = MACHINES[1]!;

describe("idle (règles)", () => {
  it("produit selon les machines, marmite chaude", () => {
    const s = freshState(0);
    s.owned.mixeur = 2;
    s.cuve = 3;
    expect(advance(s, 10_000)).toBeGreaterThan(19); // ~20, la marmite refroidit à peine en 10 s
  });

  it("refroidit sans touillage, jusqu'à 25 %, et un clic la réchauffe", () => {
    const s = freshState(0);
    s.owned.mixeur = 10;
    s.cuve = 10;
    advance(s, 3_600_000); // 1 h sans personne
    expect(s.heat).toBe(0);
    expect(ratePerSecond(s)).toBeCloseTo(10 * 0.25);
    click(s, "a");
    expect(s.heat).toBeCloseTo(HEAT_PER_CLICK);
  });

  it("plafonne le hors-ligne", () => {
    const s = freshState(0);
    s.owned.mixeur = 1;
    s.cuve = 10;
    expect(advance(s, 100 * 3_600_000, 60)).toBeLessThanOrEqual(60);
  });

  it("déborde : rien ne rentre au-delà de la capacité, et on peut l'agrandir", () => {
    const s = freshState(0);
    s.owned.mixeur = 100;
    advance(s, 3_600_000);
    expect(s.gloubis).toBe(capacity(s));
    expect(click(s, "a")).toBe(0);
    expect(buyCapacity(s, "a")).toBe(true);
    expect(capacity(s)).toBe(4_000);
    expect(s.gloubis).toBe(200);
  });

  it("prix +20 % par machine, et machines bloquées par le niveau", () => {
    const s = freshState(0);
    s.gloubis = 40;
    expect(buy(s, cuillere, 10, "a")).toMatchObject({ ok: true, count: 2, spent: 15 + 18 });
    expect(priceOf(s, cuillere)).toBe(Math.ceil(15 * 1.2 ** 2));
    s.gloubis = 1_000;
    expect(buy(s, mixeur, 1, "a")).toMatchObject({ ok: false, reason: "niveau" });
    s.total = 1_000;
    expect(buy(s, mixeur, 1, "a").ok).toBe(true);
  });

  it("niveaux de plus en plus loin", () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(999)).toBe(1);
    expect(levelOf(1_000)).toBe(2);
    expect(levelOf(6_000)).toBe(3);
    expect(nextLevelAt(2)).toBe(6_000);
    expect(levelOf(nextLevelAt(9))).toBe(10);
  });

  it("améliorations : niveau requis, prix, effet", () => {
    const s = freshState(0);
    s.gloubis = 1_000;
    s.owned.cuillere = 10;
    expect(buyUpgrade(s, "cuillere-titane", "a")).toBeUndefined(); // niveau 2 requis
    s.total = 1_000;
    const avant = ratePerSecond(s);
    expect(buyUpgrade(s, "cuillere-titane", "a")?.label).toBe("Cuillère en titane");
    expect(ratePerSecond(s)).toBeCloseTo(avant * 2);
    expect(buyUpgrade(s, "cuillere-titane", "a")).toBeUndefined(); // une seule fois
  });

  it("frénésie : 1 gloubi par touillage, mais la marmite chauffe plus vite", () => {
    const seul = freshState(0);
    const trois = freshState(0);
    seul.heat = trois.heat = 0.25;
    expect(click(seul, "a", 1)).toBe(1);
    expect(click(trois, "a", 3)).toBe(1);
    expect(trois.heat - 0.25).toBeCloseTo(3 * (seul.heat - 0.25));
  });

  it("vidange : remet à zéro mais donne de l'essence, qui booste la production", () => {
    const s = freshState(0);
    s.total = 8_000_000;
    s.gloubis = 500;
    s.owned.mixeur = 5;
    s.fans.Zorg = 42;
    expect(essenceGain(s)).toBe(2);
    expect(vidange(s, 1)).toBe(2);
    expect(s).toMatchObject({ essence: 2, vidanges: 1, gloubis: 0, total: 0, fans: { Zorg: 42 } });
    expect(s.owned.mixeur).toBeUndefined();
    s.owned.mixeur = 1;
    expect(ratePerSecond(s)).toBeCloseTo(1.04);
  });

  it("le cours reste entre ses bornes", () => {
    const s = freshState(0);
    for (let i = 0; i < 500; i++) bougerCours(s, () => (i % 7 < 4 ? 0.99 : 0.01));
    expect(s.cours).toBeGreaterThanOrEqual(COURS_MIN);
    expect(s.cours).toBeLessThanOrEqual(COURS_MAX);
    expect(s.coursHist.length).toBeLessThanOrEqual(80);
  });

  it("relit une vieille sauvegarde sans rien perdre", () => {
    const s = loadState({ gloubis: 50_000, total: 60_000, owned: { mixeur: 3.7, x: 9 }, fans: null }, 5);
    expect(s.gloubis).toBe(50_000);
    expect(capacity(s)).toBeGreaterThanOrEqual(50_000);
    expect(s.owned.mixeur).toBe(3);
    expect(s.upgrades).toEqual([]);
    expect(s.heat).toBe(1);
    expect(loadState({ gloubis: "beaucoup" }, 5).gloubis).toBe(0);
  });

  it("formate les grands nombres", () => {
    expect(fmt(1_500_000)).toMatch(/^1,5 M$/);
  });
});

describe("idle (serveur)", () => {
  function fakeCtx(players = ["a"]) {
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const data = new Map<string, unknown>();
    const ctx = {
      name: "idle",
      on: vi.fn(),
      emit: vi.fn(),
      log: vi.fn(),
      broadcast: vi.fn(),
      sendTo: vi.fn(),
      component: () => ({ get: () => ({ name: "Zorg", x: -44, y: 0, z: 44 }), entries: () => players.map((p) => [p, { name: p }]).values() }),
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
    expect(ctx.broadcast).toHaveBeenLastCalledWith("pop", { name: "Zorg", gain: 1 }, { except: "b" }); // à deux : 1 chacun
  });

  it("achète, prévient et sauvegarde quand il y a de quoi", () => {
    const { ctx, handlers, data } = fakeCtx();
    handlers.buy!("a", { machine: "cuillere" });
    expect(ctx.emit).not.toHaveBeenCalled();
    for (let i = 0; i < 15; i++) handlers.click!(`p${i}`, {});
    handlers.buy!("a", { machine: "cuillere", count: 5 });
    expect(ctx.emit).toHaveBeenCalledWith("idle:achat", expect.objectContaining({ machine: "cuillere" }));
    expect(data.get("state-v2")).toMatchObject({ owned: { cuillere: expect.any(Number) } });
  });

  it("repart d'une marmite neuve à la relance de prestige (plugin progression)", () => {
    const { ctx, handlers, data } = fakeCtx();
    for (let i = 0; i < 20; i++) handlers.click!(`p${i}`, {});
    handlers.buy!("a", { machine: "cuillere" });
    const relance = ctx.on.mock.calls.find(([ev]) => ev === "progression:relance")![1];
    relance({ prestige: 1, par: "Zorg" });
    expect(data.get("state-v2")).toMatchObject({ gloubis: 0, lifetime: 0, essence: 0, owned: {} });
  });

  it("refuse les messages mal formés", () => {
    const { handlers } = fakeCtx();
    expect(() => handlers.buy!("a", { machine: "cuillere", count: 1e9 })).toThrow();
    handlers.buy!("a", { machine: "licorne" }); // machine inconnue : rien
  });

  it("vidange votée à la majorité des connectés", () => {
    const ctx2 = fakeCtxWith({ total: 1_000_000, gloubis: 10 }, ["a", "b", "c"]);
    ctx2.handlers.vote!("a", { yes: true });
    expect(ctx2.ctx.emit).not.toHaveBeenCalledWith("idle:vidange", expect.anything());
    ctx2.handlers.vote!("b", { yes: true });
    expect(ctx2.ctx.emit).toHaveBeenCalledWith("idle:vidange", { essence: 1, gain: 1 });
    expect(ctx2.data.get("state-v2")).toMatchObject({ essence: 1, gloubis: 0 });
    const pauvre = fakeCtxWith({ total: 10 }, ["a"]);
    pauvre.handlers.vote!("a", { yes: true }); // pas assez produit : rien
    expect(pauvre.ctx.emit).not.toHaveBeenCalledWith("idle:vidange", expect.anything());
  });

  function fakeCtxWith(state: object, players: string[]) {
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const data = new Map<string, unknown>([["state-v2", { ...state, at: Date.now() }]]);
    const ctx = {
      name: "idle",
      on: vi.fn(),
      emit: vi.fn(),
      log: vi.fn(),
      broadcast: vi.fn(),
      sendTo: vi.fn(),
      component: () => ({ get: () => ({ name: "Zorg", x: -44, y: 0, z: 44 }), entries: () => players.map((p) => [p, { name: p }]).values() }),
      store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v) },
      onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
        handlers[type] = (from, p) => fn(from, schema.parse(p));
      },
    };
    setup(ctx as never);
    return { ctx, handlers, data };
  }

  it("frappe des gloubi coins (100 gloubis = 1 GC) et les vend à la compta, au cours du moment", () => {
    const { ctx, handlers, data } = fakeCtxWith({ gloubis: 600, cours: 500 }, ["a"]);
    const passees: Array<{ lignes: Array<{ debit: number }> }> = [];
    ctx.emit.mockImplementation((ev: string, d: { saisie: never; resultat?: unknown }) => {
      if (ev === "compta:enregistrer") {
        passees.push(d.saisie);
        d.resultat = { ok: true, id: "VE-1" };
      }
    });
    const etat = () => data.get("state-v2") as { gloubis: number; coins: number };
    handlers.sell!("a", { lot: 5 }); // pas encore de coins : on ne vend pas de gloubis
    expect(passees).toHaveLength(0);
    expect(ctx.sendTo).toHaveBeenLastCalledWith("a", "sell-error", expect.anything());
    handlers.frapper!("a", { coins: 1 });
    expect(etat().coins).toBe(1);
    expect(etat().gloubis).toBeCloseTo(500, 0);
    handlers.frapper!("a", { coins: 10 }); // 1 000 gloubis : pas assez
    expect(etat().coins).toBe(1);
    handlers.frapper!("a", { coins: 0 }); // zéro ou négatif : rien
    handlers.frapper!("a", { coins: -2 });
    expect(etat().coins).toBe(1);
    handlers.frapper!("a", { coins: 3 }); // n'importe quel nombre, pas seulement 1, 10 ou 100
    expect(etat().coins).toBe(4);
    handlers.frapper!("a", { coins: 1 });
    expect(etat().coins).toBe(5);
    handlers.sell!("a", { lot: 5 });
    expect(passees).toHaveLength(1);
    expect(passees[0]!.lignes[0]!.debit).toBe(120); // 5 GC à 500 gloubis/€ = 1 € HT + 20 % de TVA
    expect(ctx.broadcast).toHaveBeenCalledWith("sold", { name: "Zorg", lot: 5, ttc: 120 });
    expect(etat().coins).toBe(0);
    expect(etat().gloubis).toBeCloseTo(100, 0);
    handlers.sell!("a", { lot: 5 }); // plus assez
    expect(ctx.sendTo).toHaveBeenLastCalledWith("a", "sell-error", expect.anything());
    handlers.sell!("a", { lot: 0 }); // zéro : rien
    expect(passees).toHaveLength(1);
    handlers.frapper!("a", { coins: 1 });
    handlers.sell!("a", { lot: 1 }); // n'importe quel nombre, pas seulement 5, 50 ou 500
    expect(passees).toHaveLength(2);
    expect(passees[1]!.lignes[0]!.debit).toBe(24); // 1 GC = 0,20 € HT + TVA
    expect(etat().coins).toBe(0);
  });

  it("laisse un autre plugin puiser dans la marmite (idle:prelever / idle:rendre)", () => {
    const { ctx, data } = fakeCtxWith({ gloubis: 3_000, cours: 500 }, ["a"]);
    const ecoute = (ev: string) => ctx.on.mock.calls.find((c: unknown[]) => c[0] === ev)![1] as (d: Record<string, number>) => void;
    const stock = () => (data.get("state-v2") as { gloubis: number }).gloubis;
    const d: Record<string, number> = { voulu: 240 }; // 2 € HT + TVA = 1 000 gloubis à 500/€
    ecoute("idle:prelever")(d);
    expect(d).toMatchObject({ gloubis: 1_000, ht: 200, tva: 40, cours: 500 });
    expect(stock()).toBeCloseTo(2_000, 0);
    const trop: Record<string, number> = { voulu: 100_000 }; // pas assez : on prend tout
    ecoute("idle:prelever")(trop);
    expect(trop.gloubis).toBe(2_000);
    expect(stock()).toBeCloseTo(0, 0);
    ecoute("idle:rendre")({ gloubis: 500 });
    expect(stock()).toBeCloseTo(500, 0);
  });

  it("garde les gloubi coins si la compta refuse ou est absente", () => {
    const { ctx, handlers, data } = fakeCtxWith({ coins: 10 }, ["a"]);
    handlers.sell!("a", { lot: 5 }); // personne ne répond
    expect(ctx.sendTo).toHaveBeenLastCalledWith("a", "sell-error", { text: expect.stringContaining("pas là") });
    ctx.emit.mockImplementation((_ev: string, d: { resultat?: unknown }) => void (d.resultat = { ok: false, erreur: "exercice clôturé" }));
    handlers.sell!("a", { lot: 5 });
    expect(ctx.sendTo).toHaveBeenLastCalledWith("a", "sell-error", { text: expect.stringContaining("exercice clôturé") });
    expect(ctx.broadcast).not.toHaveBeenCalledWith("sold", expect.anything());
    expect((data.get("state-v2") as { coins: number } | undefined)?.coins ?? 10).toBe(10);
  });

  it("garde les gloubi coins à la Grande Vidange", () => {
    const s = loadState({ gloubis: 5_000, total: 2_000_000, coins: 42 }, 0);
    vidange(s, 0);
    expect(s.coins).toBe(42);
    expect(s.gloubis).toBe(0);
  });
});

describe("idle (écriture de vente)", () => {
  it("est équilibrée : 512 au débit, 701 + 44571 au crédit", () => {
    const { saisie, ht, tva } = saisieVente(50, 500, "Zorg", "2026-12-09");
    expect(ht).toBe(1_000); // 50 GC (5 000 gloubis) à 500 gloubis/€ = 10 € HT
    expect(tva).toBe(200);
    const d = saisie.lignes.reduce((t, l) => t + l.debit, 0);
    const c = saisie.lignes.reduce((t, l) => t + l.credit, 0);
    expect(d).toBe(c);
    expect(saisie.lignes.map((l) => l.compte)).toEqual(["512", "701", "44571"]);
  });
});

describe("idle (Île du Gloubi)", () => {
  it("toutes les machines tiennent sur l'île, hors du couloir de la passerelle", async () => {
    const { ANNEAUX, ENTREE, ILE, MARMITE, slot, distXZ } = await import("./lieu.js");
    for (const [key, ring] of Object.entries(ANNEAUX)) {
      for (let i = 0; i < ring.max; i++) {
        const s = slot(key, i);
        expect(distXZ(s, ILE)).toBeLessThan(ILE.r - 1.5);
        if (key === "trou-noir") continue;
        const d = Math.abs(((s.a - ENTREE + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        expect(d).toBeGreaterThan(0.4); // le couloir reste libre
        expect(distXZ(s, MARMITE)).toBeGreaterThan(4.5); // et la zone pour touiller aussi
      }
    }
  });

  it("on ne touille pas loin de la marmite", () => {
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const ctx = {
      name: "idle", on: vi.fn(), emit: vi.fn(), log: vi.fn(), broadcast: vi.fn(), sendTo: vi.fn(),
      component: () => ({ get: () => ({ name: "Loin", x: 0, y: 0, z: 0 }), entries: () => [].values() }),
      store: { get: () => undefined, set: () => {} },
      onMessage: (type: string, _s: unknown, fn: (from: string, p: unknown) => void) => void (handlers[type] = fn),
    };
    setup(ctx as never);
    handlers.click!("a", {});
    expect(ctx.broadcast).not.toHaveBeenCalled();
  });
});
