import { describe, expect, it } from "vitest";
import { CABINET, PORTEE as PORTEE_CABINET } from "../comptable/regles.js";
import { CENTRE, PORTEE_TABLE } from "../syndicat/regles.js";
import { pieces } from "./server.js";
import { chercher, GUIDE, PORTEE, SUJETS } from "./sujets.js";

/** Ce qui s'ouvre déjà avec E sur la Place : [quoi, x, z, portée]. Trop près, E ouvrirait les deux. */
const E_AILLEURS: Array<[string, number, number, number]> = [
  ["écran compta", -4, 9, 2.8],
  ["écran compta", 0, 9, 2.8],
  ["écran compta", 4, 9, 2.8],
  ["guichet du banquier", 8.5, 10.4, 3],
  ["cabinet comptable", CABINET.x, CABINET.z, PORTEE_CABINET],
  ["table du syndicat", CENTRE.x, CENTRE.z, PORTEE_TABLE],
  ["tremplin des santiags", 16, 8, 7],
];

describe("guide", () => {
  it("chaque sujet a une clé unique, des mots-clés et des questions", () => {
    expect(new Set(SUJETS.map((s) => s.cle)).size).toBe(SUJETS.length);
    for (const s of SUJETS) {
      expect(s.motsCles.length, s.cle).toBeGreaterThan(5);
      expect(s.questions.length, s.cle).toBeGreaterThan(0);
      for (const { q, r } of s.questions) expect(q && r, s.cle).toBeTruthy();
    }
  });

  it("le guide ne se tient pas là où E ouvre déjà autre chose", () => {
    for (const [quoi, x, z, r] of E_AILLEURS) expect(Math.hypot(GUIDE.x - x, GUIDE.z - z), quoi).toBeGreaterThan(r + PORTEE);
    expect(pieces()[0]!.forme.kind).toBe("cylinder");
  });

  it("trouve la bonne réponse à des questions tapées comme on parle", () => {
    const premier = (q: string) => chercher(q)[0]?.sujet.cle;
    expect(premier("comment on lance une fusée ?")).toBe("fusee");
    expect(premier("c'est quoi le cours du gloubi")).toBe("gloubis");
    expect(premier("comment je touille la marmite")).toBe("gloubis");
    expect(premier("comment ouvrir la compta")).toBe("compta");
    expect(premier("le banquier veut quoi")).toBe("banquier");
    expect(premier("pourquoi je suis en grève")).toBe("salaires");
    expect(premier("comment remonter de l'ile sauvage")).toBe("sauvage");
    expect(premier("comment battre le maestro")).toBe("boss");
    expect(premier("SANTIAG")).toBe("santiag");
    expect(chercher("comment quoi ?")).toEqual([]);
  });
});
