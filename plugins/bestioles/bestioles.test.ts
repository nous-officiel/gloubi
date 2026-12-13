import { describe, expect, it } from "vitest";
import { foret, hauteur, LIEUX } from "../ile-sauvage/terrain.js";
import {
  depuisTexte,
  DORT,
  ENBULLE,
  ESPECES,
  ESSOUFFLEE,
  estNuit,
  FAMILLES,
  FLANE,
  forceDe,
  formeDe,
  FUIT,
  GRONDE,
  lignee,
  liensVersTexte,
  niveauLien,
  PAR_CLE,
  peutEvoluer,
  progresLien,
  rechargeDe,
  relireCollection,
  relireLiens,
  SAUVAGES,
  SONNEE,
  versTexte,
} from "./especes.js";
import { chanceDeCapture, dureeVol, ecartAuCorps, juger, secousses, surArc, vitesseDepart } from "./lancer.js";
import { disperser, dureeSalve, rayonSphere, salveDe, SAUVAGE } from "./salves.js";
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
        const camp = LIEUX.find((l) => l.sorte === "camp")!;
        const endroit = { h: hauteur(x, z), foret: foret(x, z), lieu, camp: Math.hypot(camp.x - x, camp.z - z), nuit: true };
        for (const e of ESPECES) if (e.vit(endroit)) places.set(e.cle, (places.get(e.cle) ?? 0) + 1);
      }
    }
    for (const e of SAUVAGES) expect(places.get(e.cle) ?? 0, e.cle).toBeGreaterThan(e.population * 3);
    // Les formes évoluées ne vivent pas à l'état sauvage.
    for (const e of ESPECES.filter((x) => x.de)) expect(places.get(e.cle) ?? 0, e.cle).toBe(0);
  });

  it("chaque espèce a une famille, un passif et un bonus ★★★ ; les évolutions vont et viennent par paires", () => {
    for (const e of ESPECES) {
      expect(FAMILLES[e.famille], e.cle).toBeDefined();
      expect(e.passif.nom.length, e.cle).toBeGreaterThan(2);
      expect(e.etoile3.length, e.cle).toBeGreaterThan(5);
      if (e.evolution) expect(PAR_CLE.get(e.evolution)?.de, e.cle).toBe(e.cle);
      if (e.de) {
        expect(PAR_CLE.get(e.de)?.evolution, e.cle).toBe(e.cle);
        expect(e.population).toBe(0);
      }
    }
    // Chaque famille a au moins une espèce sauvage, et les pouvoirs ont des noms uniques.
    for (const f of Object.keys(FAMILLES)) expect(SAUVAGES.some((e) => e.famille === f), f).toBe(true);
    expect(new Set(ESPECES.map((e) => e.pouvoir.nom)).size).toBe(ESPECES.length);
    expect(SAUVAGES.length).toBe(10);
    expect(lignee("caminigun")).toBe("canigun");
    expect(lignee("pelotin")).toBe("pelotin");
  });

  it("le lien : une étoile à la capture, deux à 20 points, trois à 50 ; ★★ recharge plus vite, ★★★ plus fort", () => {
    expect(niveauLien(500, false)).toBe(0);
    expect(niveauLien(0, true)).toBe(1);
    expect(niveauLien(19, true)).toBe(1);
    expect(niveauLien(20, true)).toBe(2);
    expect(niveauLien(50, true)).toBe(3);
    expect(progresLien(35)).toEqual({ k: 0.5, prochain: 50 });
    expect(progresLien(80).prochain).toBeUndefined();
    const c = PAR_CLE.get("canigun")!;
    expect(rechargeDe(c, 1, false)).toBe(c.pouvoir.recharge);
    expect(rechargeDe(c, 2, false)).toBeCloseTo(c.pouvoir.recharge * 0.8);
    expect(rechargeDe(c, 3, true)).toBeCloseTo(c.pouvoir.recharge * 0.64);
    expect(forceDe(2)).toBe(1);
    expect(forceDe(3)).toBeGreaterThan(1);
    expect(relireLiens({ canigun: 12, caminigun: 4, dragon: 3, pelotin: -1 })).toEqual({ canigun: 12 });
    expect(depuisTexte(liensVersTexte({ canigun: 34, bondouille: 2 }))).toEqual({ bondouille: 2, canigun: 34 });
  });

  it("l'évolution : à ★★★ seulement, s'il reste un Canigun ; la roue montre la forme la plus évoluée", () => {
    const c = PAR_CLE.get("canigun")!;
    expect(peutEvoluer(c, 2, 3)).toBe(false);
    expect(peutEvoluer(c, 3, 0)).toBe(false);
    expect(peutEvoluer(c, 3, 1)).toBe(true);
    expect(peutEvoluer(PAR_CLE.get("pelotin")!, 3, 4)).toBe(false);
    expect(formeDe(c, { canigun: 2 })?.cle).toBe("canigun");
    expect(formeDe(c, { canigun: 1, caminigun: 1 })?.cle).toBe("caminigun");
    expect(formeDe(c, { caminigun: 1 })?.cle).toBe("caminigun");
    expect(formeDe(c, {})).toBeUndefined();
  });

  it("le Canigun se prend en rechargeant ou sonné, presque jamais en garde ; trempée, c'est plus facile", () => {
    const c = PAR_CLE.get("canigun")!;
    expect(chanceDeCapture(c, ESSOUFFLEE, "touche", 0.9)).toBeGreaterThan(0.75);
    expect(chanceDeCapture(c, SONNEE, "touche", 0.9)).toBeGreaterThan(0.75);
    expect(chanceDeCapture(c, GRONDE, "touche", 0.9)).toBeLessThan(0.25);
    const b = PAR_CLE.get("bondouille")!;
    expect(chanceDeCapture(b, FUIT, "touche", 0.9, true)).toBeGreaterThan(chanceDeCapture(b, FUIT, "touche", 0.9));
    expect(chanceDeCapture(b, DORT, "parfait", 1, true)).toBe(1);
  });

  it("les balles : écartées d'au plus leur dispersion, et elles touchent une sphère sur leur route", () => {
    const d = { x: 0, y: 0, z: 1 };
    for (let i = 0; i < 50; i++) {
      const b = disperser(d, 0.05, Math.random(), Math.random());
      expect(Math.hypot(b.x, b.y, b.z)).toBeCloseTo(1, 6);
      expect(Math.acos(Math.min(1, b.z))).toBeLessThanOrEqual(0.0501);
    }
    expect(rayonSphere({ x: 0, y: 0, z: 0 }, d, { x: 0, y: 0, z: 10 }, 1)).toBeCloseTo(9);
    expect(rayonSphere({ x: 0, y: 0, z: 0 }, d, { x: 3, y: 0, z: 10 }, 1)).toBeUndefined();
    expect(rayonSphere({ x: 0, y: 0, z: 0 }, d, { x: 0, y: 0, z: -10 }, 1)).toBeUndefined();
    // Le Barrage dure 3 s (4,2 à ★★★), canons lancés en plus ; la Rafale, moins d'une seconde.
    expect(dureeSalve(salveDe("caminigun")!)).toBeCloseTo(3.6, 1);
    expect(salveDe("caminigun", 1.4)!.balles * salveDe("caminigun")!.cadence).toBeCloseTo(4.2, 1);
    expect(dureeSalve(salveDe("canigun")!)).toBeLessThan(1);
    expect(salveDe("pelotin")).toBeUndefined();
    // Le Canigun sauvage prévient plus qu'il ne tue : une rafale, moins de 20 pv.
    expect(SAUVAGE.balles * SAUVAGE.degats).toBeLessThan(20);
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
