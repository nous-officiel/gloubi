import { describe, expect, it } from "vitest";
import { composer, OS, REPOS, type Etat } from "./galetou.js";

/** Chaque état, seul puis mélangé aux autres, à plusieurs instants. */
function etats(): Etat[] {
  const liste: Etat[] = [];
  for (let k = 0; k <= 20; k++) {
    const u = k / 20;
    const t = { t: k * 0.37, pas: k * 0.9 };
    liste.push({ ...REPOS, ...t });
    liste.push({ ...REPOS, ...t, marche: u });
    liste.push({ ...REPOS, ...t, boule: u });
    liste.push({ ...REPOS, ...t, aguets: u, boule: 1 - u });
    liste.push({ ...REPOS, ...t, dort: u });
    liste.push({ ...REPOS, ...t, bulle: u });
    liste.push({ ...REPOS, ...t, marche: u, boule: u, dort: u, aguets: u, bulle: u });
  }
  return liste;
}

describe("le Galetou", () => {
  it("ne nomme que des os du modèle", () => {
    for (const e of etats()) for (const nom of Object.keys(composer(e).os)) expect(OS).toHaveProperty(nom);
  });

  it("reste dans des angles et des hauteurs possibles, même quand tout se mélange", () => {
    for (const e of etats()) {
      const p = composer(e);
      for (const a of Object.values(p.os)) for (const v of a!) expect(Math.abs(v)).toBeLessThan(2.2);
      expect(p.bassin).toBeGreaterThan(-0.45);
      expect(p.bassin).toBeLessThan(0.35);
      expect(p.membres).toBeGreaterThan(0);
      expect(p.membres).toBeLessThanOrEqual(1);
    }
  });

  it("rentre bras et jambes quand il se roule en boule, les sort sinon", () => {
    expect(composer({ ...REPOS, boule: 1 }).membres).toBeLessThan(0.05);
    expect(composer({ ...REPOS, bulle: 1 }).membres).toBeLessThan(0.05);
    expect(composer({ ...REPOS, dort: 1 }).membres).toBe(1);
  });
});
