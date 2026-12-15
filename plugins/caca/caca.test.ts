import { describe, expect, it } from "vitest";
import { GUIDE } from "../guide/sujets.js";
import { BOARD, DESK } from "../standard-telephonique/server.js";
import { CACA, ETAGES, HAUTEUR, POINTE, RAYON, contagion, touche } from "./forme.js";
import { pieces } from "./server.js";

describe("caca", () => {
  it("est gros, et posé sur le sol de la Place", () => {
    expect(HAUTEUR).toBeGreaterThan(4);
    expect(RAYON).toBeGreaterThan(2);
    expect(ETAGES[0]!.y - ETAGES[0]!.e / 2).toBeCloseTo(0);
    // Chaque étage plus petit que celui du dessous, et posé dessus.
    for (let i = 1; i < ETAGES.length; i++) {
      expect(ETAGES[i]!.d).toBeLessThan(ETAGES[i - 1]!.d);
      expect(ETAGES[i]!.y).toBeGreaterThan(ETAGES[i - 1]!.y);
    }
    expect(POINTE.y).toBeGreaterThan(ETAGES.at(-1)!.y);
  });

  it("est près du spawn sans qu'on apparaisse dedans, et laisse de la place à Gloubinette", () => {
    // On apparaît dans le carré [-3, 3] × [-3, 3] (plugins/avatars), avec une sphère de 0,5 m de rayon.
    const coin = Math.hypot(Math.max(0, Math.abs(CACA.x) - 3), Math.max(0, Math.abs(CACA.z) - 3));
    expect(coin).toBeGreaterThan(RAYON + 0.5);
    expect(Math.hypot(CACA.x, CACA.z)).toBeLessThan(12);
    expect(Math.hypot(CACA.x - GUIDE.x, CACA.z - GUIDE.z)).toBeGreaterThan(RAYON + 3);
    for (const [x, z] of [[-3, -3], [3, 3], [3, -3], [0, 0]] as const) expect(touche(x, 3, z)).toBe(false);
    // Ni sur le standard téléphonique (bureau et tableau), ni sur le chemin de la Fosse (x = 0, vers -z).
    for (const [x, z] of [[DESK.x, DESK.z], [BOARD.x, BOARD.z]]) expect(Math.hypot(CACA.x - x!, CACA.z - z!)).toBeGreaterThan(RAYON + 3);
    expect(Math.abs(CACA.x)).toBeGreaterThan(RAYON + 0.8);
  });

  it("sent qui marche dedans : de côté, par-dessus, pas de loin", () => {
    expect(touche(CACA.x + RAYON + 0.4, 0.5, CACA.z)).toBe(true); // collé au flanc
    expect(touche(CACA.x, HAUTEUR + 0.5, CACA.z)).toBe(true); // assis sur la pointe
    expect(touche(CACA.x + RAYON + 1.2, 0.5, CACA.z)).toBe(false);
    expect(touche(CACA.x, HAUTEUR + 2, CACA.z)).toBe(false);
  });

  it("la puanteur se refile en s'affaiblissant, puis plus du tout", () => {
    expect(contagion(30, 0)).toBe(15);
    expect(contagion(30, 20)).toBe(20); // on garde la plus forte
    expect(contagion(1.5, 0)).toBe(0); // trop faible pour se refiler
    // Elle ne peut pas rebondir indéfiniment entre deux joueurs.
    let a = 30;
    let b = 0;
    for (let i = 0; i < 20; i++) {
      b = contagion(a, b);
      a = contagion(b, a);
    }
    expect(a).toBe(30);
    expect(b).toBe(15);
  });

  it("a une tête d'émoji et des corps pour grimper dessus", () => {
    const p = pieces();
    expect(p.filter((x) => x.corps).length).toBe(ETAGES.length + 1);
    expect(p.filter((x) => x.forme.color === "#ffffff").length).toBeGreaterThanOrEqual(2);
    // Les marches (dessus d'un étage → dessus du suivant) se franchissent d'un saut.
    for (let i = 1; i < ETAGES.length; i++) expect(ETAGES[i]!.y + ETAGES[i]!.e / 2 - (ETAGES[i - 1]!.y + ETAGES[i - 1]!.e / 2)).toBeLessThan(1.6);
  });
});
