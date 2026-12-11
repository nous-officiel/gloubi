import { describe, expect, it } from "vitest";
import { foret, hauteur, LIEUX } from "../ile-sauvage/terrain.js";
import { depuisTexte, DORT, ENBULLE, ESPECES, ESSOUFFLEE, estNuit, FLANE, FUIT, PAR_CLE, relireCollection, versTexte } from "./especes.js";
import { chanceDeCapture, dureeVol, ecartAuCorps, juger, secousses, surArc, vitesseDepart } from "./lancer.js";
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

  it("la bulle arrive exactement sur le point visé, au bout de son temps de vol", () => {
    const up = { x: 0, y: 1, z: 0 };
    const de = { x: 0, y: 1.5, z: 0 };
    const a = { x: 6, y: 0.2, z: -9 };
    const t = dureeVol(Math.hypot(a.x, a.y, a.z));
    const fin = surArc(de, vitesseDepart(de, a, up, t), up, t);
    expect(fin.x).toBeCloseTo(a.x, 6);
    expect(fin.y).toBeCloseTo(a.y, 6);
    expect(fin.z).toBeCloseTo(a.z, 6);
    // Plus c'est loin, plus elle met longtemps (il faut anticiper), dans des bornes raisonnables.
    expect(dureeVol(18)).toBeGreaterThan(dureeVol(4));
    expect(dureeVol(0)).toBeGreaterThanOrEqual(0.3);
    expect(dureeVol(100)).toBeLessThanOrEqual(0.95);
  });

  it("la précision se juge à l'écart au corps : au cœur, au bord, frôlé, raté", () => {
    const b = PAR_CLE.get("bondouille")!;
    const up = { x: 0, y: 1, z: 0 };
    const pied = { x: 10, y: 0, z: 10 };
    // Au cœur, et aux pieds (on peut viser le sol sous elle) : parfait.
    expect(juger(ecartAuCorps({ x: 10, y: 0.3, z: 10 }, pied, up, b), b).precision).toBe("parfait");
    expect(juger(ecartAuCorps({ x: 10, y: 0, z: 10 }, pied, up, b), b).precision).toBe("parfait");
    const bord = juger(ecartAuCorps({ x: 10.45, y: 0.3, z: 10 }, pied, up, b), b);
    expect(bord.precision).toBe("touche");
    expect(bord.qualite).toBeLessThan(1);
    expect(juger(ecartAuCorps({ x: 12, y: 0.3, z: 10 }, pied, up, b), b).precision).toBe("frole");
    expect(juger(ecartAuCorps({ x: 16, y: 0.3, z: 10 }, pied, up, b), b).precision).toBe("rate");
  });

  it("la chance dépend de l'état et de la précision", () => {
    const b = PAR_CLE.get("bondouille")!;
    // Endormie et visée au cœur : à coup sûr. Au bord : moins.
    expect(chanceDeCapture(b, DORT, "parfait", 1)).toBe(1);
    expect(chanceDeCapture(b, DORT, "touche", 0.6)).toBeLessThan(0.7);
    // Essoufflée > tranquille > en fuite.
    expect(chanceDeCapture(b, ESSOUFFLEE, "touche", 0.9)).toBeGreaterThan(chanceDeCapture(b, FLANE, "touche", 0.9));
    expect(chanceDeCapture(b, FLANE, "touche", 0.9)).toBeGreaterThan(chanceDeCapture(b, FUIT, "touche", 0.9));
    // En fuite, un lancer parfait ajoute 15 points à la chance de l'espèce.
    expect(chanceDeCapture(b, FUIT, "parfait", 1)).toBeCloseTo(b.chance + 0.15);
    // À côté, ou déjà dans une bulle : rien.
    expect(chanceDeCapture(b, DORT, "frole", 0)).toBe(0);
    expect(chanceDeCapture(b, ENBULLE, "parfait", 1)).toBe(0);
  });

  it("la bulle se secoue trois fois quand elle tient, moins quand c'était loin du compte", () => {
    expect(secousses(0.5, 0.2)).toEqual({ reussi: true, n: 3 });
    expect(secousses(0.5, 0.55)).toEqual({ reussi: false, n: 3 });
    expect(secousses(0.5, 0.99).n).toBe(1);
    expect(secousses(1, 0.999).reussi).toBe(true);
  });

  it("le Ronflaon, seul, ne se laisse presque jamais prendre", () => {
    const r = PAR_CLE.get("ronflaon")!;
    expect(chanceDeCapture(r, DORT, "parfait", 1)).toBeLessThan(0.2);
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
