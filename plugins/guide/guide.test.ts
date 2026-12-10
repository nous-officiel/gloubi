import { describe, expect, it } from "vitest";
import { CABINET, PORTEE as PORTEE_CABINET } from "../comptable/regles.js";
import { CONTROLE, PORTEE_CONTROLE } from "../fusee/lieu.js";
import { MARMITE, STIR_RADIUS } from "../idle/lieu.js";
import { CENTRE, PORTEE_TABLE } from "../syndicat/regles.js";
import { PNJS, PORTEE } from "./pnjs.js";
import { pieces, solDe } from "./server.js";

/** Ce qui s'ouvre déjà avec E : [x, z, portée]. Un PNJ trop près, et E ouvrirait les deux. */
const E_AILLEURS: Array<[string, number, number, number]> = [
  ["écran compta", -4, 9, 2.8],
  ["écran compta", 0, 9, 2.8],
  ["écran compta", 4, 9, 2.8],
  ["guichet du banquier", 8.5, 10.4, 3],
  ["cabinet comptable", CABINET.x, CABINET.z, PORTEE_CABINET],
  ["table du syndicat", CENTRE.x, CENTRE.z, PORTEE_TABLE],
  ["tremplin des santiags", 16, 8, 7],
  ["marmite", MARMITE.x, MARMITE.z, STIR_RADIUS],
  ["pupitre de la fusée", CONTROLE.x, CONTROLE.z, PORTEE_CONTROLE],
];

describe("guide", () => {
  it("chaque PNJ a une clé unique, un salut et des questions", () => {
    expect(new Set(PNJS.map((p) => p.cle)).size).toBe(PNJS.length);
    for (const p of PNJS) {
      expect(p.salut.length, p.cle).toBeGreaterThan(10);
      expect(p.questions.length, p.cle).toBeGreaterThan(0);
      for (const { q, r } of p.questions) expect(q && r, p.cle).toBeTruthy();
    }
  });

  it("aucun PNJ ne se tient là où E ouvre déjà autre chose", () => {
    for (const p of PNJS) {
      for (const [quoi, x, z, r] of E_AILLEURS) {
        expect(Math.hypot(p.x - x, p.z - z), `${p.cle} trop près : ${quoi}`).toBeGreaterThan(r + PORTEE);
      }
    }
  });

  it("deux PNJ ne se marchent pas dessus", () => {
    for (const a of PNJS) for (const b of PNJS) if (a !== b) expect(Math.hypot(a.x - b.x, (a.y ?? -150) - (b.y ?? -150), a.z - b.z)).toBeGreaterThan(2 * PORTEE);
  });

  it("les PNJ de l'Île Sauvage ont les pieds sur terre (au-dessus de la mer)", () => {
    for (const p of PNJS.filter((p) => p.y === undefined)) expect(solDe(p), p.cle).toBeGreaterThan(-150);
    expect(pieces(PNJS[0]!)[0]!.forme.kind).toBe("cylinder");
  });
});
