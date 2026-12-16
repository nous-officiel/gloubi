import { describe, expect, it } from "vitest";
import { ILES } from "../archipel/lieux.js";
import { BANQUIER, BATIMENT, bd, COFFRE, fusionner, GUICHET, lireCompte, ORIGINE, prixDollars, prixRepas, SNACKS } from "./regles.js";

describe("bueno-bank", () => {
  it("les prix de la vraie Bueno Bank", () => {
    const prix = Object.fromEntries(SNACKS.map((s) => [s.cle, s.prix]));
    expect(prix.bueno).toBe(100);
    expect(prix.kitkat).toBe(60);
    expect(prix.wasabi).toBe(290);
    expect(new Set(SNACKS.map((s) => s.cle)).size).toBe(SNACKS.length);
    expect(bd(270)).toBe("2,70 B$");
  });

  it("1 B$ = 1 € de gloubis, au cours du moment", () => {
    expect(prixDollars(1, 500)).toBe(500);
    expect(prixDollars(10, 487)).toBe(4870);
    expect(prixRepas(500)).toBe(2500);
  });

  it("relit un compte abîmé sans planter, et fusionne deux comptes", () => {
    expect(lireCompte(null).centimes).toBe(0);
    const c = lireCompte({ centimes: 250.7, sac: { bueno: 2, inconnu: 3, twix: -1 }, cheques: [{ n: 1, montant: 1000 }, { n: 2 }], manges: "x" });
    expect(c).toEqual({ centimes: 250, sac: { bueno: 2 }, cheques: [{ n: 1, montant: 1000 }], repasA: 0, manges: 0 });
    const f = fusionner(c, lireCompte({ centimes: 100, sac: { bueno: 1 }, manges: 3 }));
    expect(f.centimes).toBe(350);
    expect(f.sac.bueno).toBe(3);
    expect(f.manges).toBe(3);
  });

  it("la banque tient sur l'île du sud, guichet et coffre à l'intérieur", () => {
    const ile = ILES.banque;
    const { L, P, portique } = BATIMENT;
    for (const [dx, dz] of [[-L / 2, -P / 2], [L / 2, -P / 2], [-L / 2, P / 2 + portique], [L / 2, P / 2 + portique]] as const) {
      expect(Math.hypot(ORIGINE.x + dx - ile.x, ORIGINE.z + dz - ile.z)).toBeLessThan(ile.r);
    }
    for (const p of [GUICHET, BANQUIER, COFFRE]) {
      expect(Math.abs(p.x - ORIGINE.x)).toBeLessThan(L / 2 - 0.5);
      expect(Math.abs(p.z - ORIGINE.z)).toBeLessThan(P / 2 - 0.5);
    }
  });
});
