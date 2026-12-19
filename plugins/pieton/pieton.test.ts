import { describe, expect, it } from "vitest";
import { OS, pose, REPOS } from "./gestes.js";
import { doitMarcher, REMONTE, SOL_PROCHE, SOUS_LES_ILES, TOUT_EN_BAS } from "./regles.js";

describe("quand est-on piéton", () => {
  it("sur les îles flottantes, jamais, même posé sur le sol", () => {
    expect(doitMarcher(false, 0, 0.5)).toBe(false);
    expect(doitMarcher(false, 28, 0.5)).toBe(false); // l'Île Céleste
    expect(doitMarcher(false, SOUS_LES_ILES + 1, 0.5)).toBe(false);
  });

  it("en tombant, seulement quand le sol approche", () => {
    expect(doitMarcher(false, -80, Infinity)).toBe(false);
    expect(doitMarcher(false, -80, SOL_PROCHE + 1)).toBe(false);
    expect(doitMarcher(false, -80, SOL_PROCHE - 1)).toBe(true);
    // Le sommet du massif (vers -57) est sous SOUS_LES_ILES : on s'y change aussi.
    expect(doitMarcher(false, -58, 3)).toBe(true);
  });

  it("tout en bas, même sans sol dessous (au-dessus de la mer, hors du relief)", () => {
    expect(doitMarcher(false, TOUT_EN_BAS - 1, Infinity)).toBe(true);
  });

  it("au sol on reste piéton, où qu'on grimpe, jusqu'à être remonté sur les îles", () => {
    expect(doitMarcher(true, -57, 0.5)).toBe(true);
    expect(doitMarcher(true, REMONTE - 1, Infinity)).toBe(true);
    expect(doitMarcher(true, REMONTE + 1, 0.5)).toBe(false);
    expect(doitMarcher(true, 3, 2)).toBe(false); // le Rayon du phare repose sur la Place
  });

  it("dans une salle hors du monde (le boss), on reste ou on redevient un peep", () => {
    expect(doitMarcher(false, -100, 0.5, false)).toBe(false);
    expect(doitMarcher(true, -100, 0.5, false)).toBe(false);
  });

  it("entre les deux seuils, on ne change pas d'avis (pas de clignotement)", () => {
    const entre = (SOUS_LES_ILES + REMONTE) / 2;
    expect(doitMarcher(false, entre, 1)).toBe(false);
    expect(doitMarcher(true, entre, 1)).toBe(true);
  });
});

describe("gestes du piéton", () => {
  const noms = new Set(Object.keys(OS));

  it("ne pose que des os qui existent, avec des angles finis, dans tous les états", () => {
    for (const etat of [
      REPOS,
      { ...REPOS, t: 3.3, marche: 1, pas: 1.2, course: 1, virage: 4 },
      { ...REPOS, t: 1, air: 1, monte: 1 },
      { ...REPOS, t: 2, assis: 1, penche: -1, marche: 1, air: 1 },
      { ...REPOS, t: 1, air: 1, monte: -1 },
      { ...REPOS, t: 2, choc: 1 },
      { ...REPOS, t: 2, air: 1, voile: 1 },
      { ...REPOS, t: 7, marche: 0.4, pas: 9, course: 0.3, air: 0.5, monte: 0.2, choc: 0.6, voile: 0.3, virage: -2 },
    ]) {
      const p = pose(etat);
      for (const [nom, a] of Object.entries(p.os)) {
        expect(noms.has(nom), nom).toBe(true);
        for (const v of a!) expect(Number.isFinite(v)).toBe(true);
      }
      expect(Number.isFinite(p.bassin) && Number.isFinite(p.etire)).toBe(true);
      // Le corps ne s'écrase ni ne s'étire jamais de plus d'un tiers.
      expect(Math.abs(p.etire)).toBeLessThan(0.34);
    }
  });

  it("les deux jambes marchent en opposition", () => {
    const p = pose({ ...REPOS, marche: 1, pas: Math.PI / 2, course: 1 });
    expect(p.os.cuisseA![0] * p.os.cuisseB![0]).toBeLessThan(0);
    // Et le bras part à l'opposé de la jambe du même côté.
    expect(p.os.cuisseA![0] * p.os.brasA![0]).toBeLessThan(0);
  });

  it("en sautant il lève les bras, en atterrissant il s'écrase", () => {
    const saut = pose({ ...REPOS, air: 1, monte: 1 });
    expect(saut.os.brasA![2]).toBeGreaterThan(1.5);
    expect(saut.os.brasB![2]).toBeLessThan(-1.5);
    expect(saut.etire).toBeGreaterThan(0);
    expect(pose({ ...REPOS, choc: 1 }).etire).toBeLessThan(-0.1);
  });
});
