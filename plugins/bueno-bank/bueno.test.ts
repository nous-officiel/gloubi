import { describe, expect, it } from "vitest";
import { ILES } from "../archipel/lieux.js";
import { BANQUIER, BATIMENT, bd, COFFRE, fusionner, GUICHET, lireCompte, ORIGINE, prixDollars, prixRepas, SNACKS } from "./regles.js";

describe("bueno-bank", () => {
  it("les prix de la vraie Bueno Bank", () => {
    const prix = Object.fromEntries(SNACKS.map((s) => [s.cle, s.prix]));
    expect(prix.bueno).toBe(100);
    expect(prix.kitkat).toBe(60);
    expect(prix.wasabi).toBe(290);
    expect(new Set(SNACKS.map((s) => s.cle)).size).toBe(SNACKS.length);
    expect(bd(270)).toBe("2,70 B$");
  });

  it("1 B$ = 1 €, payé en euros", () => {
    expect(prixDollars(1)).toBe(100);
    expect(prixDollars(10)).toBe(1000);
    expect(prixRepas()).toBe(500);
  });

  it("relit un compte abîmé sans planter, et fusionne deux comptes", () => {
    expect(lireCompte(null).centimes).toBe(0);
    const c = lireCompte({ centimes: 250.7, sac: { bueno: 2, inconnu: 3, twix: -1 }, cheques: [{ n: 1, dollars: 50 }, { n: 2 }], manges: "x" });
    expect(c).toEqual({ centimes: 250, sac: { bueno: 2 }, cheques: [{ n: 1, dollars: 50 }], repasA: 0, manges: 0 });
    // Les vieux chèques en gloubis deviennent des chèques en B$ (au cours moyen de 550 gloubis pour 1 €).
    expect(lireCompte({ cheques: [{ n: 3, montant: 100_000 }, { n: 4, montant: 1_000 }] }).cheques).toEqual([{ n: 3, dollars: 182 }, { n: 4, dollars: 2 }]);
    const f = fusionner(c, lireCompte({ centimes: 100, sac: { bueno: 1 }, manges: 3 }));
    expect(f.centimes).toBe(350);
    expect(f.sac.bueno).toBe(3);
    expect(f.manges).toBe(3);
  });

  it("la banque tient sur l'île du sud, guichet et coffre à l'intérieur", () => {
    const ile = ILES.banque;
    const { L, P, portique } = BATIMENT;
    for (const [dx, dz] of [[-L / 2, -P / 2], [L / 2, -P / 2], [-L / 2, P / 2 + portique], [L / 2, P / 2 + portique]] as const) {
      expect(Math.hypot(ORIGINE.x + dx - ile.x, ORIGINE.z + dz - ile.z)).toBeLessThan(ile.r);
    }
    for (const p of [GUICHET, BANQUIER, COFFRE]) {
      expect(Math.abs(p.x - ORIGINE.x)).toBeLessThan(L / 2 - 0.5);
      expect(Math.abs(p.z - ORIGINE.z)).toBeLessThan(P / 2 - 0.5);
    }
  });
});

describe("bueno-bank (le guichet)", () => {
  async function guichet(solde512: number) {
    const { default: setup } = await import("./server.js");
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const data = new Map<string, unknown>();
    const ecritures: Array<{ lignes: Array<{ compte: string; debit: number; credit: number }> }> = [];
    const reponses: Array<{ ok: boolean; texte: string }> = [];
    let banque = solde512;
    const ctx = {
      on: () => {},
      emit: (ev: string, d: Record<string, unknown>) => {
        if (ev === "compta:soldes") (d.soldes as Record<string, number>)["512"] = banque;
        if (ev === "compta:enregistrer") {
          const s = d.saisie as (typeof ecritures)[number];
          ecritures.push(s);
          banque -= s.lignes.find((l) => l.compte === "512")!.credit;
          d.resultat = { ok: true, id: "OD-1" };
        }
      },
      compte: () => "c1",
      component: () => ({ get: () => ({ name: "Zorg", x: GUICHET.x, y: ORIGINE.y, z: GUICHET.z }), add: () => {} }),
      store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v), delete: (k: string) => data.delete(k) },
      onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
        handlers[type] = (from, p) => fn(from, schema.parse(p));
      },
      sendTo: (_id: string, type: string, p: { ok: boolean; texte: string }) => void (type === "reponse" && reponses.push(p)),
      broadcast: () => {},
      world: { create: () => "e", query: () => [] },
    };
    setup(ctx as never);
    const compte = () => lireCompte(data.get("compte:c1"));
    return { handlers, ecritures, reponses, compte, banque: () => banque };
  }

  it("vend des B$ contre des euros de la banque (512), et refuse sans provision", async () => {
    const g = await guichet(700);
    g.handlers.dollars!("a", { n: 5 });
    expect(g.compte().centimes).toBe(500);
    expect(g.banque()).toBe(200);
    expect(g.ecritures[0]!.lignes.map((l) => l.compte)).toEqual(["6257", "512"]);
    g.handlers.dollars!("a", { n: 5 }); // plus que 2 € à la banque
    expect(g.reponses.at(-1)!.ok).toBe(false);
    expect(g.compte().centimes).toBe(500);
    expect(g.ecritures).toHaveLength(1);
  });

  it("un prêt donne X B$ et un chèque de -X B$, que l'on encaisse avec ses B$", async () => {
    const g = await guichet(0);
    g.handlers.pret!("a", { dollars: 50 });
    expect(g.compte().centimes).toBe(5_000);
    expect(g.compte().cheques).toEqual([{ n: 1, dollars: 50 }]);
    expect(g.ecritures).toHaveLength(0); // ni euros ni gloubis
    g.handlers.pret!("a", { dollars: 100 });
    g.handlers.encaisser!("a", { n: 2 }); // 150 B$ : de quoi rembourser 100
    expect(g.compte().centimes).toBe(5_000);
    expect(g.compte().cheques).toEqual([{ n: 1, dollars: 50 }]);
    g.handlers.encaisser!("a", { n: 1 });
    expect(g.compte().centimes).toBe(0);
    expect(g.compte().cheques).toEqual([]);
    g.handlers.pret!("a", { dollars: 10 });
    g.handlers.snack!("a", { cle: "bueno" });
    g.handlers.encaisser!("a", { n: 3 }); // 9 B$ pour un chèque de 10 : sans provision
    expect(g.reponses.at(-1)!.ok).toBe(false);
    expect(g.compte().cheques).toHaveLength(1);
  });
});
