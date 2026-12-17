import { describe, expect, it } from "vitest";
import { DUREE, MAX, Pile, separerIcone } from "./pile.js";

describe("pile des notifications", () => {
  it("garde les plus récentes en haut, MAX au plus", () => {
    const p = new Pile();
    for (let i = 0; i < MAX + 2; i++) p.ajouter({ texte: `n${i}` }, i);
    expect(p.cartes.map((c) => c.n.texte)).toEqual(["n4", "n3", "n2"].slice(0, MAX));
  });

  it("une notification de même clé remplace l'ancienne au lieu de s'empiler", () => {
    const p = new Pile();
    p.ajouter({ texte: "a", cle: "x" }, 0);
    p.ajouter({ texte: "b" }, 1);
    const sortent = p.ajouter({ texte: "a2", cle: "x" }, 2);
    expect(sortent.map((c) => c.n.texte)).toEqual(["a"]);
    expect(p.cartes.map((c) => c.n.texte)).toEqual(["a2", "b"]);
  });

  it("s'efface après sa durée (6 s par défaut)", () => {
    const p = new Pile();
    p.ajouter({ texte: "court", duree: 2 }, 0);
    p.ajouter({ texte: "normal" }, 0);
    expect(p.expirer(2500).map((c) => c.n.texte)).toEqual(["court"]);
    expect(p.expirer(DUREE * 1000).map((c) => c.n.texte)).toEqual(["normal"]);
    expect(p.cartes).toEqual([]);
  });

  it("prend l'emoji de tête comme icône", () => {
    expect(separerIcone({ texte: "🏦 Prêt accordé" })).toEqual({ icone: "🏦", texte: "Prêt accordé" });
    expect(separerIcone({ texte: "✌️ Salut" })).toEqual({ icone: "✌️", texte: "Salut" });
    expect(separerIcone({ texte: "Pas d'emoji" })).toEqual({ texte: "Pas d'emoji" });
    expect(separerIcone({ texte: "🍫" })).toEqual({ texte: "🍫" });
    expect(separerIcone({ texte: "🏦 x", icone: "💶" })).toEqual({ icone: "💶", texte: "🏦 x" });
  });
});
