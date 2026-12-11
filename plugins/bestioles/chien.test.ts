import { describe, expect, it } from "vitest";
import { composer, OS_CAMINIGUN, OS_CANIGUN } from "./chien.js";
import { REPOS, type Etat } from "./squelette.js";

/** Chaque état, seul puis mélangé aux autres, à plusieurs instants. */
function etats(): Etat[] {
  const liste: Etat[] = [];
  for (let k = 0; k <= 20; k++) {
    const u = k / 20;
    const t = { t: k * 0.41, pas: k * 0.9, canons: k };
    liste.push({ ...REPOS, ...t });
    liste.push({ ...REPOS, ...t, marche: u });
    liste.push({ ...REPOS, ...t, garde: u, recul: 1 - u, lacet: 3 * (u - 0.5), tangage: u - 0.5 });
    liste.push({ ...REPOS, ...t, aguets: u });
    liste.push({ ...REPOS, ...t, sonne: u });
    liste.push({ ...REPOS, ...t, dort: u });
    liste.push({ ...REPOS, ...t, bulle: u });
    liste.push({ ...REPOS, ...t, marche: u, garde: u, sonne: u, dort: u, aguets: u, bulle: u, recul: u });
  }
  return liste;
}

describe("les chiens (Canigun, Caminigun)", () => {
  for (const [nom, os, lourd] of [
    ["Canigun", OS_CANIGUN, false],
    ["Caminigun", OS_CAMINIGUN, true],
  ] as const) {
    it(`${nom} : des angles et des hauteurs possibles, même quand tout se mélange`, () => {
      for (const e of etats()) {
        const p = composer(e, lourd);
        for (const [o, a] of Object.entries(p.os)) {
          if (o === "canons") continue; // les canons tournent sans fin
          for (const v of a!) expect(Math.abs(v), o).toBeLessThan(2.6);
        }
        expect(p.bassin).toBeGreaterThan(-0.75);
        expect(p.bassin).toBeLessThan(0.2);
      }
    });
  }

  it("le Canigun n'a pas d'os de canons, le Caminigun pas de cou : chacun nomme les siens", () => {
    expect(OS_CANIGUN.canons).toBeUndefined();
    expect(OS_CAMINIGUN.cou).toBeUndefined();
    expect(OS_CAMINIGUN.canons).toBe("Bone_092");
  });

  it("en garde, il baisse l'avant ; couché, il est au ras du sol ; assis, entre les deux", () => {
    const debout = composer({ ...REPOS, t: 0 }).bassin;
    const garde = composer({ ...REPOS, t: 0, garde: 1 }).bassin;
    const assis = composer({ ...REPOS, t: 0, aguets: 1 }).bassin;
    const couche = composer({ ...REPOS, t: 0, dort: 1 }).bassin;
    expect(garde).toBeLessThan(debout);
    expect(assis).toBeLessThan(garde);
    expect(couche).toBeLessThan(assis);
  });
});
