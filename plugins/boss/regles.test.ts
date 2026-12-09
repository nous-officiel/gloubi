import { describe, expect, it } from "vitest";
import { valeur } from "../combat/armes.js";
import { affiche, BUDGET, butin, multiplicateur } from "./regles.js";

/** Un hasard rejouable. */
const graine = (s: number) => () => {
  // mulberry32
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const somme = (l: string[]) => l.reduce((t, s) => t + valeur(s), 0);

describe("boss : règles", () => {
  it("le multiplicateur vaut ×1 à 3 joueurs et grandit moins vite que le nombre de joueurs", () => {
    expect(multiplicateur(3)).toBe(1);
    expect(multiplicateur(1)).toBe(0.45);
    expect(multiplicateur(0)).toBe(0.45);
    expect(multiplicateur(5)).toBe(1.55);
    expect(multiplicateur(10)).toBe(2.91);
    for (let n = 1; n < 12; n++) expect(multiplicateur(n + 1)).toBeGreaterThan(multiplicateur(n));
    expect(affiche(1.55)).toBe("×1,55");
  });

  it("le butin dépense le budget, proportionnel au multiplicateur, sans unique", () => {
    for (const mult of [0.45, 1, 1.55, 2.91]) {
      for (let s = 1; s < 40; s++) {
        const l = butin(mult, [], graine(s));
        // Tout le budget, sauf si le tas atteint 24 objets (le plafond).
        if (l.length < 24) expect(somme(l)).toBe(Math.max(2, Math.round(BUDGET * mult)));
        else expect(somme(l)).toBeLessThanOrEqual(Math.round(BUDGET * mult));
        expect(l.every((x) => ["soin", "munitions", "pistolet", "mitraillette", "arbalete"].includes(x))).toBe(true);
      }
    }
  });

  it("un unique tombe parfois, plus souvent quand le boss est fort, et il compte dans le budget", () => {
    const uniques = ["baguette", "violon"];
    const taux = (mult: number) => {
      let n = 0;
      for (let s = 1; s <= 400; s++) {
        const l = butin(mult, uniques, graine(s));
        if (l.some((x) => uniques.includes(x))) {
          n++;
          expect(uniques).toContain(l[0]);
          expect(somme(l)).toBeLessThanOrEqual(Math.max(valeur(l[0]!), Math.round(BUDGET * mult)));
        }
      }
      return n / 400;
    };
    const faible = taux(0.45);
    const fort = taux(2.91);
    expect(faible).toBeGreaterThan(0.05);
    expect(faible).toBeLessThan(0.3);
    expect(fort).toBeGreaterThan(0.7);
  });
});
