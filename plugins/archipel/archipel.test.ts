import { describe, expect, it } from "vitest";
import { CHAMPIGNONS, GRAVITY, ILES, REBOND, SOMMET, TOUR, ballistic, flight, sweep } from "./lieux.js";

describe("archipel", () => {
  it("le tremplin atterrit là où on vise", () => {
    const from = { x: 0, y: SOMMET + 0.5, z: 51.8 };
    const to = { x: 1, y: 0.5, z: -2 };
    const v = ballistic(from, to, 3.2);
    const p = flight(from, v, 3.2);
    expect(p.x).toBeCloseTo(to.x);
    expect(p.y).toBeCloseTo(to.y);
    expect(p.z).toBeCloseTo(to.z);
  });

  it("chaque champignon de la route mène au suivant (vitesse de marche 5)", () => {
    const route = [...CHAMPIGNONS.slice(0, 6), { x: ILES.celeste.x, top: ILES.celeste.y, z: ILES.celeste.z, d: ILES.celeste.r * 2 }];
    for (let i = 0; i + 1 < route.length; i++) {
      const [a, b] = [route[i]!, route[i + 1]!];
      const apex = a.top + (REBOND * REBOND) / (2 * GRAVITY);
      expect(apex, `champignon ${i}`).toBeGreaterThan(b.top + 1);
      const air = REBOND / GRAVITY + Math.sqrt((2 * (apex - b.top)) / GRAVITY);
      const gap = Math.hypot(b.x - a.x, b.z - a.z) - b.d / 2;
      expect(gap, `champignon ${i} -> ${i + 1}`).toBeLessThan(5 * air * 0.7);
    }
  });

  it("l'escalier de la tour se monte en sautant, sans se cogner au tour d'au-dessus", () => {
    expect(TOUR.montee).toBeLessThan(1.5); // un saut monte d'environ 1,8
    const parTour = (2 * Math.PI) / TOUR.angle;
    expect(parTour * TOUR.montee).toBeGreaterThan(3); // de la place pour passer sous la spirale
  });

  it("un bras tournant pousse ce qui est devant lui, pas ce qui est derrière", () => {
    const pivot = { x: 0, y: 0.7, z: 0 };
    // Bras le long de x (angle 0), tournant à +1 rad/s : le bout en x>0 avance vers -z.
    expect(sweep({ x: 2, y: 0.5, z: -0.6 }, pivot, 0, 2.6, 1)).not.toBeNull();
    expect(sweep({ x: 2, y: 0.5, z: 0.6 }, pivot, 0, 2.6, 1)).toBeNull();
    const d = sweep({ x: 2, y: 0.5, z: -0.6 }, pivot, 0, 2.6, 1)!;
    expect(d.z).toBeLessThan(0);
    // Par-dessus le bras (saut) : rien.
    expect(sweep({ x: 2, y: 2, z: -0.6 }, pivot, 0, 2.6, 1)).toBeNull();
  });
});
