import { describe, expect, it } from "vitest";
import { composer, OS, REPOS, type Etat } from "./gestes.js";

/** Tous les gestes, seuls puis mélangés, à plusieurs instants. */
function etats(): Etat[] {
  const liste: Etat[] = [];
  for (let k = 0; k <= 20; k++) {
    const u = k / 20;
    const t = { mesure: k * 0.37, pas: k * 0.9 };
    liste.push({ ...REPOS, ...t });
    liste.push({ ...REPOS, ...t, marche: 1, course: u });
    liste.push({ ...REPOS, ...t, armer: u });
    liste.push({ ...REPOS, ...t, charge: 1, marche: 1, course: 1 });
    liste.push({ ...REPOS, ...t, lancer: u });
    liste.push({ ...REPOS, ...t, reverence: u });
    liste.push({ ...REPOS, ...t, tonalite: u, touche: 1 - u });
    liste.push({ ...REPOS, ...t, vaincu: u });
    liste.push({ ...REPOS, ...t, marche: u, armer: u, charge: u, lancer: u, tonalite: u, touche: u, reverence: u, vaincu: u });
  }
  return liste;
}

describe("gestes du Maestro", () => {
  it("ne nomme que des os du modèle", () => {
    for (const e of etats()) for (const nom of Object.keys(composer(e).os)) expect(OS).toHaveProperty(nom);
  });

  it("reste dans des angles possibles, même quand tout se mélange", () => {
    for (const e of etats()) {
      const p = composer(e);
      expect(Number.isFinite(p.bassin)).toBe(true);
      expect(Math.abs(p.bassin)).toBeLessThan(0.2);
      for (const a of Object.values(p.os)) for (const v of a!) expect(Math.abs(v)).toBeLessThan(2 * Math.PI);
    }
  });

  it("bat la mesure : le bras de la baguette bouge d'un temps à l'autre", () => {
    const surLeTemps = composer({ ...REPOS, mesure: 0 }).os.brasD!;
    const entreDeux = composer({ ...REPOS, mesure: 0.5 }).os.brasD!;
    expect(Math.abs(surLeTemps[0] - entreDeux[0])).toBeGreaterThan(0.5);
  });

  it("garde la baguette loin du corps quand il dirige (bras écarté vers sa droite)", () => {
    for (let k = 0; k < 16; k++) expect(composer({ ...REPOS, mesure: k / 4 }).os.brasD![2]).toBeLessThan(-0.2);
  });
});
