import { describe, expect, it } from "vitest";
import {
  amortissementTheorique,
  amortissable,
  compteAmortissement,
  planAmortissement,
  preparerCession,
  preparerDotations,
  preparerImmobilisation,
  preparerSuppressionImmo,
  tableauImmobilisations,
} from "./immobilisations.js";
import { appliquer, type Livre, normaliser, nouveauLivre, preparerCloture, preparerCompte, preparerEcriture, preparerExtourne, verifier } from "./livre.js";
import { balance, bilan, compteDeResultat } from "./rapports.js";

const T = 1_700_000_000_000;

/** Un livre 2026 avec un ordinateur à 12 000 € HT, mis en service le 1er avril, amorti en 5 ans linéaire. */
function avecOrdinateur(): Livre {
  const l = nouveauLivre("2026-01-01");
  const achat = preparerEcriture(l, {
    journal: "AC",
    date: "2026-04-01",
    libelle: "Serveur de jeu",
    lignes: [{ compte: "2183", debit: 1_200_000, credit: 0 }, { compte: "44562", debit: 240_000, credit: 0 }, { compte: "404", debit: 0, credit: 1_440_000 }],
  }, "Z", T);
  appliquer(l, { type: "ecriture", ecriture: achat });
  appliquer(l, preparerImmobilisation(l, { libelle: "Serveur de jeu", compte: "2183", miseEnService: "2026-04-01", valeur: 1_200_000, duree: 5, mode: "lineaire" }));
  return l;
}

describe("plans d'amortissement", () => {
  it("linéaire avec prorata temporis (30/360)", () => {
    const plan = planAmortissement({ valeur: 1_200_000, duree: 5, mode: "lineaire", miseEnService: "2026-04-01" }, "2026-01-01");
    expect(plan.map((p) => p.dotation)).toEqual([180_000, 240_000, 240_000, 240_000, 240_000, 60_000]);
    expect(plan.at(-1)).toMatchObject({ fin: "2031-12-31", cumul: 1_200_000, vnc: 0 });
  });

  it("linéaire sur une année pleine, exercices décalés", () => {
    const plan = planAmortissement({ valeur: 300_000, duree: 3, mode: "lineaire", miseEnService: "2026-07-01" }, "2025-07-01");
    expect(plan.map((p) => [p.debut, p.dotation])).toEqual([["2026-07-01", 100_000], ["2027-07-01", 100_000], ["2028-07-01", 100_000]]);
  });

  it("dégressif : coefficient 1,75 sur 5 ans, prorata en mois, bascule en linéaire", () => {
    const plan = planAmortissement({ valeur: 1_000_000, duree: 5, mode: "degressif", miseEnService: "2026-04-15" }, "2026-01-01");
    expect(plan.map((p) => p.dotation)).toEqual([262_500, 258_125, 167_781, 155_797, 155_797]);
    expect(plan.at(-1)!.vnc).toBe(0);
  });

  it("amortissement théorique en cours d'exercice", () => {
    const l = avecOrdinateur();
    const im = l.immobilisations[0]!;
    expect(amortissementTheorique(im, "2026-01-01", "2026-03-31")).toBe(0);
    expect(amortissementTheorique(im, "2026-01-01", "2026-12-31")).toBe(180_000);
    expect(amortissementTheorique(im, "2026-01-01", "2027-06-30")).toBe(300_000);
    expect(amortissementTheorique(im, "2026-01-01", "2040-01-01")).toBe(1_200_000);
  });

  it("comptes amortissables et comptes d'amortissement", () => {
    expect(["2183", "205", "2154", "2181"].every(amortissable)).toBe(true);
    expect(["207", "211", "231", "261", "512"].some(amortissable)).toBe(false);
    expect(["2183", "205", "2154"].map(compteAmortissement)).toEqual(["28183", "2805", "28154"]);
  });
});

describe("registre", () => {
  it("contrôle les biens saisis et crée le compte d'amortissement manquant", () => {
    const l = nouveauLivre("2026-01-01");
    const base = { libelle: "Robot", compte: "2154", miseEnService: "2026-02-01", valeur: 500_000, duree: 4, mode: "lineaire" as const };
    expect(() => preparerImmobilisation(l, base)).toThrow(/n'existe pas/);
    appliquer(l, preparerCompte(l, "2154", "Matériel industriel"));
    const op = preparerImmobilisation(l, base);
    appliquer(l, op);
    expect(l.comptes["28154"]).toMatch(/Amortissements/);
    expect(l.immobilisations[0]).toMatchObject({ id: "I1", compteAmort: "28154" });
    expect(() => preparerImmobilisation(l, { ...base, compte: "211" })).toThrow(/ne s'amortit pas/);
    expect(() => preparerImmobilisation(l, { ...base, mode: "degressif", duree: 2 })).toThrow(/3 ans/);
    expect(() => preparerImmobilisation(l, { ...base, anterieur: 600_000 })).toThrow(/antérieurs/);
    expect(() => preparerImmobilisation(l, { ...base, miseEnService: "2026-13-01" })).toThrow(/date/);
    expect(() => preparerImmobilisation(l, { ...base, valeur: 0 })).toThrow(/valeur/);
    appliquer(l, preparerSuppressionImmo(l, "I1"));
    expect(l.immobilisations).toEqual([]);
  });

  it("met à niveau un livre d'avant les immobilisations", () => {
    const vieux = nouveauLivre("2026-01-01") as Partial<Livre>;
    delete vieux.immobilisations;
    delete vieux.comptes!["462"];
    const l = normaliser(vieux as Livre);
    expect(l.immobilisations).toEqual([]);
    expect(l.comptes["462"]).toBeDefined();
  });
});

describe("dotations", () => {
  it("passe la dotation de l'exercice une seule fois, et l'extourne la libère", () => {
    const l = avecOrdinateur();
    const op = preparerDotations(l, "2026", "Z", T);
    appliquer(l, op);
    const e = l.ecritures.at(-1)!;
    expect(e).toMatchObject({ journal: "OD", date: "2026-12-31" });
    expect(e.lignes.map((x) => [x.compte, x.debit, x.credit])).toEqual([["6811", 180_000, 0], ["28183", 0, 180_000]]);
    expect(l.immobilisations[0]!.dotations).toEqual([{ exercice: "2026", montant: 180_000, ecriture: e.id }]);
    expect(() => preparerDotations(l, "2026", "Z", T)).toThrow(/aucune dotation/);
    expect(() => preparerSuppressionImmo(l, "I1")).toThrow(/extourne/);
    expect(tableauImmobilisations(l, "2026")[0]).toMatchObject({ debut: 0, dotationPassee: 180_000, aPasser: 0, fin: 180_000, vnc: 1_020_000, etat: "en service" });

    appliquer(l, { type: "ecriture", ecriture: preparerExtourne(l, e.id, "2026-12-31", "Z", T) });
    expect(l.immobilisations[0]!.dotations).toEqual([]);
    expect(tableauImmobilisations(l, "2026")[0]!.aPasser).toBe(180_000);
    expect(verifier(l)).toEqual([]);
  });

  it("rattrape les amortissements antérieurs insuffisants", () => {
    const l = nouveauLivre("2026-01-01");
    // Acquis en 2023, 2,5 ans déjà amortis sur 5 alors que 3 ans sont écoulés au 1er janvier 2026.
    appliquer(l, preparerImmobilisation(l, { libelle: "Camion", compte: "2182", miseEnService: "2023-01-01", valeur: 1_200_000, duree: 5, mode: "lineaire", anterieur: 600_000 }));
    appliquer(l, preparerDotations(l, "2026", "Z", T));
    expect(l.immobilisations[0]!.dotations[0]!.montant).toBe(360_000); // 4 ans × 240 000 − 600 000
  });

  it("figure au bilan en net et au compte de résultat en dotations", () => {
    const l = avecOrdinateur();
    appliquer(l, preparerDotations(l, "2026", "Z", T));
    const b = bilan(l, { exercice: "2026" });
    expect(b.actif.find((r) => r.rubrique === "Immobilisations corporelles")!.montant).toBe(1_020_000);
    expect(b.totalActif).toBe(b.totalPassif);
    expect(compteDeResultat(l, { exercice: "2026" }).charges.find((c) => c.poste.startsWith("Dotations"))!.montant).toBe(180_000);
  });
});

describe("cession", () => {
  it("dotation complémentaire, sortie de l'actif, prix de cession, puis comptes soldés", () => {
    const l = avecOrdinateur();
    appliquer(l, preparerDotations(l, "2026", "Z", T));
    appliquer(l, preparerCloture(l, "2026", "Z", T));
    const op = preparerCession(l, "I1", "2027-06-30", 900_000, "Z", T);
    appliquer(l, op);
    const e = l.ecritures.at(-1)!;
    expect(e.lignes.map((x) => [x.compte, x.debit, x.credit])).toEqual([
      ["6811", 120_000, 0], ["28183", 0, 120_000],
      ["28183", 300_000, 0], ["675", 900_000, 0], ["2183", 0, 1_200_000],
      ["462", 900_000, 0], ["775", 0, 900_000],
    ]);
    const soldes = new Map(balance(l, { exercice: "2027" }).lignes.map((x) => [x.compte, x.solde]));
    expect(soldes.get("2183")).toBe(0);
    expect(soldes.get("28183")).toBe(0);
    expect(l.immobilisations[0]!.cession).toMatchObject({ date: "2027-06-30", prix: 900_000 });
    expect(tableauImmobilisations(l, "2027")[0]).toMatchObject({ etat: "cédé", aPasser: 0 });
    expect(tableauImmobilisations(l, "2028")).toEqual([]);
    expect(() => preparerCession(l, "I1", "2027-07-01", 0, "Z", T)).toThrow(/déjà sorti/);
    expect(() => preparerDotations(l, "2027", "Z", T)).toThrow(/aucune dotation/);
    expect(verifier(l)).toEqual([]);

    // Extourner la cession remet le bien en service.
    appliquer(l, { type: "ecriture", ecriture: preparerExtourne(l, e.id, "2027-06-30", "Z", T) });
    expect(l.immobilisations[0]!.cession).toBeUndefined();
    expect(l.immobilisations[0]!.dotations.map((d) => d.montant)).toEqual([180_000]);
  });

  it("mise au rebut le jour même de la mise en service", () => {
    const l = avecOrdinateur();
    appliquer(l, preparerCession(l, "I1", "2026-04-01", 0, "Z", T));
    const e = l.ecritures.at(-1)!;
    // Un jour d'amortissement (le jour de mise en service compte) : 1 200 000 / 1 800 jours.
    expect(e.lignes.map((x) => [x.compte, x.debit, x.credit])).toEqual([
      ["6811", 667, 0], ["28183", 0, 667], ["28183", 667, 0], ["675", 1_199_333, 0], ["2183", 0, 1_200_000],
    ]);
    expect(() => preparerCession(l, "I1", "2026-05-01", 0, "Z", T)).toThrow(/déjà sorti/);
  });

  it("refuse les cessions impossibles", () => {
    const l = avecOrdinateur();
    expect(() => preparerCession(l, "I9", "2026-06-01", 0, "Z", T)).toThrow(/introuvable/);
    expect(() => preparerCession(l, "I1", "2026-01-01", 0, "Z", T)).toThrow(/précéder/);
    expect(() => preparerCession(l, "I1", "2031-01-01", 0, "Z", T)).toThrow(/aucun exercice/);
  });
});
