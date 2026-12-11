import { describe, expect, it } from "vitest";
import { composer, OS } from "./renard.js";
import { REPOS, type Etat } from "./squelette.js";

/** Chaque état, seul puis mélangé aux autres, à plusieurs instants. */
function etats(): Etat[] {
  const liste: Etat[] = [];
  for (let k = 0; k <= 20; k++) {
    const u = k / 20;
    const t = { t: k * 0.41, pas: k * 0.8 };
    liste.push({ ...REPOS, ...t });
    liste.push({ ...REPOS, ...t, marche: u });
    liste.push({ ...REPOS, ...t, marche: 1, fuite: u });
    liste.push({ ...REPOS, ...t, aguets: u, fuite: 1 - u });
    liste.push({ ...REPOS, ...t, dort: u });
    liste.push({ ...REPOS, ...t, bulle: u });
    liste.push({ ...REPOS, ...t, marche: u, fuite: u, dort: u, aguets: u, bulle: u });
  }
  return liste;
}

describe("la Clignotte", () => {
  it("ne nomme que des os du modèle", () => {
    for (const e of etats()) for (const nom of Object.keys(composer(e).os)) expect(OS).toHaveProperty(nom);
  });

  it("reste dans des angles et des hauteurs possibles, même quand tout se mélange", () => {
    for (const e of etats()) {
      const p = composer(e);
      for (const a of Object.values(p.os)) for (const v of a!) expect(Math.abs(v)).toBeLessThan(2.6);
      expect(p.bassin).toBeGreaterThan(-0.5);
      expect(p.bassin).toBeLessThan(0.2);
    }
  });

  it("se couche pour dormir, et s'assoit quand elle est essoufflée", () => {
    expect(composer({ ...REPOS, dort: 1 }).bassin).toBeLessThan(-0.3);
    expect(composer({ ...REPOS, aguets: 1 }).bassin).toBeLessThan(-0.2);
    expect(Math.abs(composer({ ...REPOS }).bassin)).toBeLessThan(0.02);
  });
});
