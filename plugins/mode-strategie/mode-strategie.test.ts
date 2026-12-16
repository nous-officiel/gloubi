import { describe, expect, it } from "vitest";
import { BLEUS, BALLE, DUREE, GRIS, bilan, dansLeChamp, ennemi, horloge, ORIGINE, repartir, tranchee } from "./regles.js";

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
  });

  it("reconnaît le champ, et pas ce qui est autour ni en l'air", () => {
    expect(dansLeChamp(ORIGINE.x, ORIGINE.y, ORIGINE.z)).toBe(true);
    expect(dansLeChamp(ORIGINE.x + 30, ORIGINE.y + 2, ORIGINE.z - 50)).toBe(true);
    expect(dansLeChamp(ORIGINE.x + 100, ORIGINE.y, ORIGINE.z)).toBe(false);
    expect(dansLeChamp(ORIGINE.x, ORIGINE.y + 60, ORIGINE.z)).toBe(false);
    expect(dansLeChamp(0, 3, 0)).toBe(false); // la Place, très loin du champ
  });

  it("déclare le vainqueur d'après les pertes", () => {
    expect(bilan({ bleus: 3, gris: 7 })).toBe("bleus");
    expect(bilan({ bleus: 9, gris: 2 })).toBe("gris");
    expect(bilan({ bleus: 4, gris: 4 })).toBe("");
    expect(ennemi(BLEUS)).toBe(GRIS);
    expect(ennemi(GRIS)).toBe(BLEUS);
  });

  it("affiche le chrono en m:ss et une balle de fusil blesse sans tuer d'un coup", () => {
    expect(horloge(DUREE)).toBe("3:00");
    expect(horloge(4.2)).toBe("0:05");
    expect(horloge(-3)).toBe("0:00");
    const [bas, haut] = BALLE;
    expect(bas!).toBeGreaterThan(0);
    expect(haut!).toBeLessThan(60);
  });
});
