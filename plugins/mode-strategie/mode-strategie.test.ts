import { describe, expect, it } from "vitest";
import { ARMES } from "../combat/armes.js";
import { BLEUS, BOMBE, CICATRICES, DUREE, GRIS, MITR_MAX, ORIGINE, TRIBUNE, VAGUE_N, ARSENAL, dansLeChamp, ennemi, estArrive, horloge, repartir, tranchee, tribune } from "./regles.js";

describe("mode-strategie (règles)", () => {
  it("répartit les joueurs en deux camps équilibrés, chacun son camp", () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const ids = Array.from({ length: n }, (_, i) => `j${i}`);
      const repartition = repartir(ids);
      expect(repartition).toHaveLength(n);
      expect(new Set(repartition.map(([id]) => id))).toEqual(new Set(ids));
      const bleus = repartition.filter(([, c]) => c.nom === BLEUS.nom).length;
      const gris = repartition.filter(([, c]) => c.nom === GRIS.nom).length;
      expect(Math.abs(bleus - gris)).toBeLessThanOrEqual(1);
    }
  });

  it("place les tranchées de chaque camp face à face, dans le champ", () => {
    for (const camp of [BLEUS, GRIS]) {
      const p = tranchee(camp, 0, 5);
      expect(Math.abs(p.z - camp.z)).toBeLessThan(3);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(22);
      expect(dansLeChamp(ORIGINE.x + p.x, ORIGINE.y + p.y, ORIGINE.z + p.z)).toBe(true);
    }
    expect(BLEUS.z).toBeLessThan(0);
    expect(GRIS.z).toBeGreaterThan(0);
    expect(ennemi(BLEUS)).toBe(GRIS);
    expect(ennemi(GRIS)).toBe(BLEUS);
  });

  it("reconnaît le champ, et pas ce qui est autour ni en l'air", () => {
    expect(dansLeChamp(ORIGINE.x, ORIGINE.y, ORIGINE.z)).toBe(true);
    expect(dansLeChamp(ORIGINE.x + 30, ORIGINE.y + 2, ORIGINE.z - 50)).toBe(true);
    expect(dansLeChamp(ORIGINE.x + 100, ORIGINE.y, ORIGINE.z)).toBe(false);
    expect(dansLeChamp(ORIGINE.x, ORIGINE.y + 60, ORIGINE.z)).toBe(false);
    expect(dansLeChamp(0, 3, 0)).toBe(false); // la Place, très loin du champ
  });

  it("un coureur est arrivé quand il touche le fond de la tranchée d'en face", () => {
    // Un Bleu qui atteint la tranchée grise.
    expect(estArrive(ORIGINE.x, ORIGINE.y + 1.5, ORIGINE.z + GRIS.z, BLEUS)).toBe(true);
    expect(estArrive(ORIGINE.x - 30, ORIGINE.y + 1.5, ORIGINE.z + GRIS.z + 1, BLEUS)).toBe(true);
    // Pas encore : au milieu, dans sa propre tranchée, ou trop haut (en tribune).
    expect(estArrive(ORIGINE.x, ORIGINE.y + 1.5, ORIGINE.z, BLEUS)).toBe(false);
    expect(estArrive(ORIGINE.x, ORIGINE.y + 1.5, ORIGINE.z + BLEUS.z, BLEUS)).toBe(false);
    expect(estArrive(ORIGINE.x, ORIGINE.y + 30, ORIGINE.z + GRIS.z, BLEUS)).toBe(false);
    // Un Gris, lui, vise la tranchée bleue.
    expect(estArrive(ORIGINE.x, ORIGINE.y + 1.5, ORIGINE.z + BLEUS.z, GRIS)).toBe(true);
    expect(estArrive(ORIGINE.x, ORIGINE.y + 1.5, ORIGINE.z + GRIS.z, GRIS)).toBe(false);
  });

  it("la tribune est hors du champ (les balles n'y entrent pas) mais domine la zone", () => {
    expect(TRIBUNE.y).toBeGreaterThan(20);
    expect(Math.abs(TRIBUNE.x)).toBeGreaterThan(36);
    expect(dansLeChamp(ORIGINE.x + TRIBUNE.x, ORIGINE.y + TRIBUNE.y, ORIGINE.z + TRIBUNE.z)).toBe(false);
    const p = tribune();
    expect(Math.abs(p.x - TRIBUNE.x)).toBeLessThanOrEqual(2);
  });

  it("outils du meneur et chrono : des chiffres jouables", () => {
    expect(horloge(DUREE)).toBe("3:00");
    expect(horloge(-3)).toBe("0:00");
    expect(BOMBE.rayon).toBeGreaterThan(2);
    expect(BOMBE.delai).toBeGreaterThan(1); // le temps de voir le cercle rouge et de fuir
    expect(VAGUE_N).toBeGreaterThan(0);
    expect(MITR_MAX).toBeGreaterThan(0);
    expect(CICATRICES).toBeGreaterThan(5); // le champ garde la trace des bombardements
  });

  it("l'arsenal des tranchées ne contient que des objets qui existent, avec des fusils", () => {
    expect(ARSENAL.filter((s) => s === "fusil").length).toBeGreaterThanOrEqual(2);
    expect(ARSENAL.filter((s) => s === "munitions").length).toBeGreaterThanOrEqual(2);
    for (const sorte of ARSENAL) {
      expect(sorte === "munitions" || sorte === "soin" || ARMES[sorte]).toBeTruthy();
    }
    // Le Lebel : un vrai fusil à verrou, lent mais qui porte loin et frappe fort.
    expect(ARMES.fusil!.cadence).toBeGreaterThan(0.6);
    expect(ARMES.fusil!.degats).toBeGreaterThan(ARMES.pistolet!.degats);
    expect(ARMES.fusil!.portee).toBeGreaterThan(120);
    expect(ARMES.fusil!.chargeur).toBeLessThanOrEqual(10);
  });
});
