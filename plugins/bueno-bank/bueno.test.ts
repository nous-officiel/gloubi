import { describe, expect, it } from "vitest";
import { ILES } from "../archipel/lieux.js";
import {
  BANQUIER, BATIMENT, bd, COFFRE, depuisTexte, fusionner, GUICHET, joursVide, lireCompte, MANIF, ORIGINE, prixDollars, prixReassort, prixRepas,
  PUPITRE, QUETE, REGLES, SNACKS, stockTotal,
} from "./regles.js";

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
    expect(c).toEqual({ centimes: 250, sac: { bueno: 2 }, cheques: [{ n: 1, dollars: 50 }], repasA: 0, manges: 0, perdus: {}, rendus: 0 });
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
  async function guichet(solde512: number, donnees: Record<string, unknown> = {}) {
    const { default: setup } = await import("./server.js");
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const data = new Map<string, unknown>(Object.entries({ videAuDepart: true, ...donnees }));
    const ou = { x: GUICHET.x, z: GUICHET.z, compte: "c1" };
    const diffusions: Array<{ type: string; p: unknown }> = [];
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
      compte: () => ou.compte,
      component: () => ({ get: () => ({ name: "Zorg", x: ou.x, y: ORIGINE.y, z: ou.z }), add: () => {} }),
      defineComponent: () => ({ get: () => undefined, add: () => {} }),
      store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v), delete: (k: string) => data.delete(k) },
      onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
        handlers[type] = (from, p) => fn(from, schema.parse(p));
      },
      sendTo: (_id: string, type: string, p: { ok: boolean; texte: string }) => void (type === "reponse" && reponses.push(p)),
      broadcast: (type: string, p: unknown) => void diffusions.push({ type, p }),
      world: { create: () => "e", query: () => [], destroy: () => {} },
    };
    setup(ctx as never);
    const compte = () => lireCompte(data.get("compte:c1"));
    return { handlers, ecritures, reponses, compte, banque: () => banque, data, ou, diffusions };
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

  it("coffre vidé en jeu : le Grand Jeûne commence, compté en jours, jusqu'au réassort payé en euros", async () => {
    // Un coffre où il ne reste qu'un Bueno.
    const presqueVide = Object.fromEntries(SNACKS.map((s) => [s.cle, s.cle === "bueno" ? 1 : 0]));
    const g = await guichet(100_000, { stock: presqueVide });
    expect(g.data.get("videDepuis")).toBeUndefined();
    g.handlers.pret!("a", { dollars: 10 });
    g.ou.x = COFFRE.x;
    g.ou.z = COFFRE.z;
    g.handlers.snack!("a", { cle: "bueno" }); // le dernier
    const depuis = g.data.get("videDepuis") as number;
    expect(depuis).toBeGreaterThan(0);
    expect(g.diffusions.some((d) => d.type === "annonce")).toBe(true);
    g.handlers.snack!("a", { cle: "kitkat" });
    expect(g.reponses.at(-1)!.ok).toBe(false);
    // Le réassort : chaque snack manquant à son prix, payé en euros (607 / 512).
    const vide = Object.fromEntries(SNACKS.map((s) => [s.cle, 0]));
    const prix = prixReassort(vide);
    expect(prix).toBe(SNACKS.reduce((t, s) => t + s.prix, 0) * REGLES.stockMax);
    g.handlers.reassort!("a", {});
    expect(g.reponses.at(-1)!.ok).toBe(true);
    expect(g.ecritures.at(-1)!.lignes.map((l) => l.compte)).toEqual(["607", "512"]);
    expect(g.banque()).toBe(100_000 - prix);
    expect(g.data.get("videDepuis")).toBeUndefined();
    expect(stockTotal(g.data.get("stock") as Record<string, number>)).toBe(SNACKS.length * REGLES.stockMax);
    g.handlers.reassort!("a", {}); // déjà plein
    expect(g.reponses.at(-1)!.ok).toBe(false);
  });

  it("au premier démarrage, le coffre part vide et le jeûne commence (une seule fois)", async () => {
    const g = await guichet(0, { videAuDepart: false });
    expect(stockTotal(g.data.get("stock") as Record<string, number>)).toBe(0);
    expect(g.data.get("videDepuis")).toBeGreaterThan(0);
    expect(g.data.get("videAuDepart")).toBe(true);
    const h = await guichet(0); // déjà fait : le coffre (plein par défaut) reste plein
    expect(h.data.get("videDepuis")).toBeUndefined();
  });

  it("le réassort est refusé si la banque de l'entreprise n'a pas de quoi", async () => {
    const vide = Object.fromEntries(SNACKS.map((s) => [s.cle, 0]));
    const g = await guichet(1_000, { stock: vide });
    expect(g.data.get("videDepuis")).toBeGreaterThan(0); // déjà vide au démarrage
    g.handlers.reassort!("a", {});
    expect(g.reponses.at(-1)!.ok).toBe(false);
    expect(g.data.get("videDepuis")).toBeGreaterThan(0);
  });

  it("la quête : les snacks perdus rendus au banquier remplissent le coffre à l'objectif", async () => {
    const vide = Object.fromEntries(SNACKS.map((s) => [s.cle, 0]));
    const g = await guichet(0, { stock: vide, "compte:c1": { perdus: { bueno: QUETE.objectif - 2, twix: 1 } } });
    g.handlers.rendre!("a", {});
    expect(g.reponses.at(-1)!.ok).toBe(true);
    expect((g.data.get("quete") as { n: number }).n).toBe(QUETE.objectif - 1);
    expect(g.compte().perdus).toEqual({});
    expect(g.data.get("videDepuis")).toBeGreaterThan(0); // pas encore assez
    g.handlers.rendre!("a", {}); // poches vides
    expect(g.reponses.at(-1)!.ok).toBe(false);
    const c = g.compte();
    g.data.set("compte:c1", { ...c, perdus: { kitkat: 2 } });
    g.handlers.rendre!("a", {});
    expect(g.data.get("videDepuis")).toBeUndefined();
    expect(stockTotal(g.data.get("stock") as Record<string, number>)).toBe(SNACKS.length * REGLES.stockMax);
    expect((g.data.get("quete") as { n: number }).n).toBe(0);
    expect(g.compte().rendus).toBe(QUETE.objectif + 1);
    expect(g.ecritures).toHaveLength(0); // ça ne coûte pas d'euros
  });

  it("la pétition : une signature par compte, au pupitre", async () => {
    const g = await guichet(0);
    g.handlers.signer!("a", { mot: "Rendez les Bueno" });
    expect(g.reponses.at(-1)!.ok).toBe(false); // trop loin
    g.ou.x = PUPITRE.x;
    g.ou.z = PUPITRE.z;
    g.handlers.signer!("a", { mot: "  Rendez\nles   Bueno " });
    g.handlers.signer!("a", { mot: "J'ai faim" });
    const petition = () => g.data.get("petition") as Array<{ compte: string; mot: string }>;
    expect(petition()).toHaveLength(1);
    expect(petition()[0]!.mot).toBe("J'ai faim");
    g.ou.compte = "c2";
    g.handlers.signer!("b", { mot: "" });
    expect(petition()).toHaveLength(2);
    g.handlers.retirer!("b", {});
    expect(petition().map((s) => s.compte)).toEqual(["c1"]);
  });
});

describe("bueno-bank (le Grand Jeûne)", () => {
  it("compte les jours pleins depuis que le coffre s'est vidé", () => {
    const j = 86_400_000;
    expect(joursVide(1000, 1000 + j - 1)).toBe(0);
    expect(joursVide(1000, 1000 + 3 * j)).toBe(3);
    expect(depuisTexte(0)).toBe("DEPUIS AUJOURD'HUI");
    expect(depuisTexte(1)).toBe("DEPUIS 1 JOUR");
    expect(depuisTexte(30)).toBe("DEPUIS 30 JOURS");
  });

  it("le cortège et le pupitre tiennent sur l'île, devant la banque", () => {
    const ile = ILES.banque;
    const { centre, rx, rz } = MANIF;
    for (let a = 0; a < 2 * Math.PI; a += 0.1) {
      expect(Math.hypot(centre.x + rx * Math.cos(a) - ile.x, centre.z + rz * Math.sin(a) - ile.z)).toBeLessThan(ile.r - 0.5);
    }
    // Devant les marches : le cortège ne marche pas dans le portique.
    expect(centre.z - rz).toBeGreaterThan(ORIGINE.z + BATIMENT.P / 2 + BATIMENT.portique + 0.9);
    // Le pupitre sous le portique, entre la façade et les colonnes.
    expect(PUPITRE.z - ORIGINE.z).toBeGreaterThan(BATIMENT.P / 2 + 0.5);
    expect(PUPITRE.z - ORIGINE.z).toBeLessThan(BATIMENT.P / 2 + BATIMENT.portique);
  });
});
