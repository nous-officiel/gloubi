import { describe, expect, it } from "vitest";
import { FENETRE, Goulot, NIVEAUX, Regulateur } from "./niveaux.js";

/** Fait passer `n` fenêtres à `ips` images par seconde, à partir de l'instant `t` (s). */
function fenetres(r: Regulateur, ips: number, n: number, t: { s: number }) {
  for (let i = 0; i < n; i++) r.mesure(ips, (t.s += FENETRE));
  return r.niveau;
}

describe("qualite : régulateur", () => {
  it("reste en haute qualité quand tout va bien", () => {
    const r = new Regulateur();
    expect(fenetres(r, 60, 30, { s: 0 })).toBe(0);
  });

  it("baisse d'un cran après deux fenêtres lentes, pas après une seule", () => {
    const r = new Regulateur();
    const t = { s: 0 };
    fenetres(r, 60, 3, t);
    expect(fenetres(r, 30, 1, t)).toBe(0);
    expect(fenetres(r, 30, 1, t)).toBe(1);
  });

  it("remonte quand la machine a de la marge, après 10 s", () => {
    const r = new Regulateur();
    const t = { s: 0 };
    fenetres(r, 60, 2, t);
    fenetres(r, 30, 2, t);
    expect(r.niveau).toBe(1);
    expect(fenetres(r, 60, 4, t)).toBe(1);
    expect(fenetres(r, 60, 1, t)).toBe(0);
  });

  it("ne refait pas le yo-yo : un cran qui rame dès qu'on y remonte est évité deux minutes", () => {
    const r = new Regulateur();
    const t = { s: 0 };
    fenetres(r, 60, 2, t);
    fenetres(r, 30, 2, t); // haute -> moyenne
    fenetres(r, 60, 5, t); // moyenne -> haute
    expect(r.niveau).toBe(0);
    fenetres(r, 30, 2, t); // rame tout de suite : haute est interdite un moment
    expect(r.niveau).toBe(1);
    expect(fenetres(r, 60, 20, t)).toBe(1); // 40 s plus tard, toujours pas
    expect(fenetres(r, 60, 50, t)).toBe(0); // passé deux minutes, on réessaie
  });

  it("revient en haute qualité si tout baisser n'a rien changé (la machine bloque ailleurs)", () => {
    const r = new Regulateur();
    const t = { s: 0 };
    fenetres(r, 30, 2 * NIVEAUX.length, t);
    expect(r.niveau).toBe(0);
    // Et n'y touche plus pendant deux minutes.
    expect(fenetres(r, 30, 20, t)).toBe(0);
  });

  it("garde la qualité minimale si elle a vraiment aidé", () => {
    const r = new Regulateur();
    const t = { s: 0 };
    fenetres(r, 20, 2 * (NIVEAUX.length - 1), t);
    expect(r.niveau).toBe(NIVEAUX.length - 1);
    expect(fenetres(r, 38, 6, t)).toBe(NIVEAUX.length - 1);
  });
});

describe("qualite : goulot", () => {
  it("garde la pleine résolution quand le processeur bride (cas de la trace : 35 ms à 24 i/s)", () => {
    const g = new Goulot();
    expect(g.mesure(35, 24)).toBe(false);
    expect(g.resolution(NIVEAUX[3]!)).toBe(1);
  });

  it("baisse la résolution quand l'image attend la carte graphique", () => {
    const g = new Goulot();
    expect(g.mesure(8, 30)).toBe(true);
    expect(g.resolution(NIVEAUX[3]!)).toBe(NIVEAUX[3]!.resolution);
  });

  it("ne change pas d'avis entre les deux seuils", () => {
    const g = new Goulot();
    g.mesure(8, 30);
    expect(g.mesure(20, 30)).toBe(true); // 60 % de l'image
    expect(g.mesure(30, 30)).toBe(false); // 90 %
    expect(g.mesure(20, 30)).toBe(false);
  });

  it("sans mesure, pleine résolution", () => {
    const g = new Goulot();
    expect(g.mesure(0, 0)).toBe(false);
    expect(g.resolution(NIVEAUX[2]!)).toBe(1);
  });
});
