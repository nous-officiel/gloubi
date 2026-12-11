import { describe, expect, it } from "vitest";
import { distanceSuivi, echelleCompagnon, tourner, vitesseSuivi } from "./compagnon.js";
import { part, pousser, suivante } from "./roue.js";

describe("roue des bestioles", () => {
  it("une part par direction : 0 en haut, puis dans le sens des aiguilles d'une montre", () => {
    expect(part(0, -100, 8)).toBe(0);
    expect(part(100, -100, 8)).toBe(1);
    expect(part(100, 0, 8)).toBe(2);
    expect(part(0, 100, 8)).toBe(4);
    expect(part(-100, 0, 8)).toBe(6);
    expect(part(-100, -100, 8)).toBe(7);
    expect(part(-5, -100, 8)).toBe(0);
  });

  it("près du centre, rien n'est désigné", () => {
    expect(part(3, 4, 8)).toBeUndefined();
  });

  it("le manche virtuel reste dans son cercle", () => {
    const m = pousser({ x: 0, y: 0 }, 500, 0);
    expect(m).toEqual({ x: 90, y: 0 });
    pousser(m, -60, 0);
    expect(m.x).toBe(30);
  });

  it("la molette saute les espèces pas encore capturées", () => {
    const dispo = [true, false, false, true, false, false, false, true];
    expect(suivante(undefined, 1, dispo)).toBe(0);
    expect(suivante(0, 1, dispo)).toBe(3);
    expect(suivante(7, 1, dispo)).toBe(0);
    expect(suivante(0, -1, dispo)).toBe(7);
    expect(suivante(0, 1, dispo.map(() => false))).toBeUndefined();
  });
});

describe("compagnon", () => {
  it("attend près de son dresseur, court plus vite que lui quand il traîne", () => {
    expect(vitesseSuivi(-1)).toBe(0);
    expect(vitesseSuivi(0.5)).toBeGreaterThan(0);
    expect(vitesseSuivi(3)).toBeGreaterThan(5);
    expect(vitesseSuivi(100)).toBe(9);
  });

  it("les grosses se tiennent plus loin, et restent d'une taille raisonnable", () => {
    expect(distanceSuivi(2.4)).toBeGreaterThan(distanceSuivi(0.6));
    expect(2.4 * echelleCompagnon(2.4)).toBeLessThan(1.4);
    expect(echelleCompagnon(0.6)).toBeLessThanOrEqual(0.85);
  });

  it("tourne par le plus court, sans dépasser", () => {
    expect(tourner(3, -3, 10)).toBeCloseTo(-3 + 2 * Math.PI, 5);
    expect(tourner(0, 1, 0.2)).toBeCloseTo(0.2);
  });
});
