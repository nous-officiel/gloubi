import { afterEach, describe, expect, it, vi } from "vitest";
import { cle, DELAI_MS, nettoyer, verifier } from "./regles.js";
import setup from "./server.js";

describe("pseudo (règles)", () => {
  it("nettoie ce qui est tapé", () => {
    expect(nettoyer("  Zorg   le\u0000  Grand\n ")).toBe("Zorg le Grand");
    expect(nettoyer("​​")).toBe("");
  });

  it("compare sans accents, casse ni ponctuation", () => {
    expect(cle("Zoé")).toBe(cle("z.o.e"));
    expect(cle("Zorg 2")).not.toBe(cle("Zorg"));
  });

  it("refuse le vide, le trop court, le trop long, le déjà pris", () => {
    expect(verifier("", "A", [])).toMatch(/vide/);
    expect(verifier("x", "A", [])).toMatch(/au moins 2/);
    expect(verifier("x".repeat(25), "A", [])).toMatch(/24/);
    expect(verifier("!!!", "A", [])).toMatch(/lettre ou un chiffre/);
    expect(verifier("Patate", "Patate", [])).toMatch(/déjà ton pseudo/);
    expect(verifier("zoe", "A", ["Zoé"])).toMatch(/« Zoé » est déjà là/);
  });

  it("accepte un pseudo libre, et changer seulement de majuscules", () => {
    expect(verifier("Gloubi Boulga", "A", ["Zorg"])).toBeNull();
    expect(verifier("ZORG", "Zorg", ["Patate"])).toBeNull();
    expect(verifier("🐸 Grenouille", "A", [])).toBeNull();
  });
});

function monde() {
  const joueurs = new Map<string, { name: string }>([
    ["a", { name: "Patate" }],
    ["b", { name: "Zorg" }],
  ]);
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  const ecouteurs: Record<string, ((d: never) => void)[]> = {};
  const ctx = {
    name: "pseudo",
    log: vi.fn(),
    sendTo: vi.fn(),
    on: (nom: string, fn: (d: never) => void) => void (ecouteurs[nom] ??= []).push(fn),
    emit: vi.fn((nom: string, d: never) => ecouteurs[nom]?.forEach((fn) => fn(d))),
    component: () => ({ get: (id: string) => joueurs.get(id), entries: () => joueurs.entries() }),
    onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => fn(from, schema.parse(p));
    },
  };
  setup(ctx as never);
  const changer = (from: string, nom: string) => handlers.changer!(from, { nom });
  const derniereReponse = () => ctx.sendTo.mock.calls.at(-1)![2] as { ok: boolean; message: string; nom?: string };
  return { ctx, joueurs, changer, derniereReponse, ecouteurs };
}

describe("pseudo (serveur)", () => {
  afterEach(() => void vi.useRealTimers());

  it("change le pseudo, prévient les plugins et le chat, répond au joueur", () => {
    const m = monde();
    m.changer("a", "  Gloubi  ");
    expect(m.joueurs.get("a")!.name).toBe("Gloubi");
    expect(m.ctx.emit).toHaveBeenCalledWith("pseudo:change", { id: "a", avant: "Patate", apres: "Gloubi" });
    expect(m.ctx.emit).toHaveBeenCalledWith("chat:annonce", { texte: "📛 Patate s'appelle maintenant Gloubi" });
    expect(m.derniereReponse()).toEqual({ ok: true, message: "Tu t'appelles maintenant Gloubi.", nom: "Gloubi" });
  });

  it("refuse le pseudo d'un joueur connecté", () => {
    const m = monde();
    m.changer("a", "zorg");
    expect(m.joueurs.get("a")!.name).toBe("Patate");
    expect(m.derniereReponse().ok).toBe(false);
    expect(m.ctx.emit).not.toHaveBeenCalledWith("pseudo:change", expect.anything());
  });

  it("laisse un autre plugin refuser (pseudo:demande)", () => {
    const m = monde();
    m.ctx.on("pseudo:demande", ((d: { apres: string; refus?: string }) => {
      if (d.apres === "Absent") d.refus = "C'est celui de quelqu'un d'autre.";
    }) as never);
    m.changer("a", "Absent");
    expect(m.joueurs.get("a")!.name).toBe("Patate");
    expect(m.derniereReponse()).toEqual({ ok: false, message: "C'est celui de quelqu'un d'autre." });
  });

  it("impose un délai entre deux changements", () => {
    vi.useFakeTimers();
    const m = monde();
    m.changer("a", "Un");
    m.changer("a", "Deux");
    expect(m.joueurs.get("a")!.name).toBe("Un");
    expect(m.derniereReponse().message).toMatch(/Doucement/);
    vi.advanceTimersByTime(DELAI_MS);
    m.changer("a", "Deux");
    expect(m.joueurs.get("a")!.name).toBe("Deux");
  });

  it("ignore les messages mal formés", () => {
    const m = monde();
    expect(() => m.changer("a", 42 as never)).toThrow();
    expect(m.joueurs.get("a")!.name).toBe("Patate");
  });
});
