import { describe, expect, it } from "vitest";
import { decalage, estNuit, heureDuJour, instant, JOURNEE_MS } from "../ciel/heure.js";
import { PLANETE, haut } from "../physics/planete.js";
import { directionLune, jusquAuMatin, MATIN, TOLERANCE, vise } from "./regles.js";

const MINUIT = 0.9 * JOURNEE_MS; // phase 0.9 : en pleine nuit

describe("lune", () => {
  it("la lune est haute à minuit et couchée à midi, partout sur la planète", () => {
    const p = PLANETE!;
    for (const [ax, az] of [[0, 0], [0.7, 0], [0, -0.7], [-0.5, 0.5]]) {
      const u = { x: ax!, y: Math.sqrt(1 - ax! ** 2 - az! ** 2), z: az! };
      const x = p.x + u.x * p.rayon, y = p.y + u.y * p.rayon, z = p.z + u.z * p.rayon;
      expect(estNuit(MINUIT)).toBe(true);
      expect(directionLune(x, y, z, MINUIT).hauteur).toBeGreaterThan(0.3);
      expect(directionLune(x, y, z, 0.4 * JOURNEE_MS).hauteur).toBeLessThan(0);
      // La hauteur se lit bien le long du haut local.
      const l = directionLune(x, y, z, MINUIT);
      const h = haut(x, y, z, { x: 0, y: 0, z: 0 });
      expect(l.dir.x * h.x + l.dir.y * h.y + l.dir.z * h.z).toBeCloseTo(l.hauteur, 5);
    }
  });

  it("un tir vers la lune la touche, un tir à côté non", () => {
    const de = { x: 30, y: -148, z: -60 };
    const l = directionLune(de.x, de.y, de.z, MINUIT);
    expect(vise(de, l.dir, MINUIT)).toBe(true);
    const a = TOLERANCE * 2;
    const cote = { x: l.dir.x * Math.cos(a) + Math.sin(a), y: l.dir.y * Math.cos(a), z: l.dir.z * Math.cos(a) };
    const n = Math.hypot(cote.x, cote.y, cote.z);
    expect(vise(de, { x: cote.x / n, y: cote.y / n, z: cote.z / n }, MINUIT)).toBe(false);
    // Le jour, elle est couchée : rien à toucher.
    const midi = 0.4 * JOURNEE_MS;
    expect(vise(de, directionLune(de.x, de.y, de.z, midi).dir, midi)).toBe(false);
  });

  it("abattue, elle ramène le matin : l'horloge avance jusqu'à l'heure MATIN, en douceur", () => {
    const now = 1_000_000_000_000;
    const t = now - (now % JOURNEE_MS) + MINUIT;
    const ms = jusquAuMatin(t);
    expect(ms).toBeGreaterThan(0);
    expect(heureDuJour(t + ms)).toBeCloseTo(MATIN, 5);
    expect(estNuit(t + ms)).toBe(false);
    const h = { decalage: 0, ajout: ms, debut: t, duree: 9 };
    expect(decalage(h, t)).toBe(0);
    expect(decalage(h, t + 4500)).toBeCloseTo(ms / 2, 0);
    expect(instant(h, t + 9000)).toBe(t + 9000 + ms);
  });
});
