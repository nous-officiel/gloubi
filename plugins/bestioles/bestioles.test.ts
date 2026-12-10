import { describe, expect, it } from "vitest";
import { foret, hauteur, LIEUX } from "../ile-sauvage/terrain.js";
import { chanceDeCapture, depuisTexte, DORT, ESPECES, ESSOUFFLEE, estNuit, FLANE, FUIT, PAR_CLE, relireCollection, versTexte } from "./especes.js";
import { PIECES } from "./modeles.js";

describe("bestioles", () => {
  it("chaque espèce a une allure, une teinte valide et une clé unique", () => {
    expect(new Set(ESPECES.map((e) => e.cle)).size).toBe(ESPECES.length);
    for (const e of ESPECES) {
      expect(PIECES[e.cle]?.length, e.cle).toBeGreaterThan(2);
      expect(e.couleur).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("chaque espèce trouve où vivre sur l'île (la nuit pour la lucioline)", () => {
    const places = new Map<string, number>();
    for (let x = -290; x <= 290; x += 10) {
      for (let z = -290; z <= 290; z += 10) {
        if (Math.hypot(x, z) > 290) continue;
        let lieu = Infinity;
        for (const l of LIEUX) lieu = Math.min(lieu, Math.hypot(l.x - x, l.z - z) - l.r);
        const endroit = { h: hauteur(x, z), foret: foret(x, z), lieu, nuit: true };
        for (const e of ESPECES) if (e.vit(endroit)) places.set(e.cle, (places.get(e.cle) ?? 0) + 1);
      }
    }
    for (const e of ESPECES) expect(places.get(e.cle) ?? 0, e.cle).toBeGreaterThan(e.population * 3);
  });

  it("essoufflée ou endormie, la capture est sûre ; en fuite, c'est la chance de l'espèce", () => {
    const b = PAR_CLE.get("bondouille")!;
    expect(chanceDeCapture(b, FLANE, 0)).toBe(1);
    expect(chanceDeCapture(b, ESSOUFFLEE, 0)).toBe(1);
    expect(chanceDeCapture(b, DORT, 0)).toBe(1);
    expect(chanceDeCapture(b, FUIT, 0)).toBe(b.chance);
  });

  it("le Ronflaon se soulève à deux", () => {
    const r = PAR_CLE.get("ronflaon")!;
    expect(chanceDeCapture(r, DORT, 0)).toBeLessThan(0.5);
    expect(chanceDeCapture(r, DORT, 1)).toBe(1);
  });

  it("une collection passe en texte et revient, sans espèce inconnue", () => {
    const c = { bondouille: 3, pelotin: 1 };
    expect(depuisTexte(versTexte(c))).toEqual(c);
    expect(depuisTexte("bondouille:2,dragon:5,pelotin:-1")).toEqual({ bondouille: 2 });
    expect(relireCollection({ galetou: 2, dragon: 1, flaquette: "x" })).toEqual({ galetou: 2 });
    expect(relireCollection(null)).toEqual({});
  });

  it("les nuits sont courtes (environ un cinquième des 20 minutes), comme dans le ciel", () => {
    let nuits = 0;
    for (let m = 0; m < 20 * 60; m += 10) if (estNuit(m * 1000)) nuits++;
    const part = nuits / (20 * 6);
    expect(part).toBeGreaterThan(0.1);
    expect(part).toBeLessThan(0.3);
  });
});
