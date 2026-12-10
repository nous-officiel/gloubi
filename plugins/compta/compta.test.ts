import { describe, expect, it, vi } from "vitest";
import {
  appliquer,
  codeLettrage,
  ErreurCompta,
  formatMontant,
  type Livre,
  nouveauLivre,
  type Operation,
  parseMontant,
  preparerCloture,
  preparerCompte,
  preparerDelettrage,
  preparerEcriture,
  preparerExerciceSuivant,
  preparerExtourne,
  preparerLettrage,
  preparerReouverture,
  type Saisie,
  verifier,
} from "./livre.js";
import { auditer, balance, bilan, compteDeResultat, declarationTva, fec, grandLivre, saisieFacture, saisieLiquidationTva, saisieReglement, tableauDeBord } from "./rapports.js";
import { etapes, REGULARISABLES } from "./regularisation.js";
import setup from "./server.js";

const T = 1_700_000_000_000;

function passer(livre: Livre, s: Saisie) {
  const e = preparerEcriture(livre, s, "Zorg", T);
  appliquer(livre, { type: "ecriture", ecriture: e });
  return e;
}

/** Une petite année d'activité : capital, achat de marchandises, vente, encaissement, frais bancaires. */
function annee(): Livre {
  const l = nouveauLivre("2026-03-15");
  passer(l, { journal: "BQ", date: "2026-01-02", libelle: "Apport en capital", lignes: [{ compte: "512", debit: 1_000_000, credit: 0 }, { compte: "101", debit: 0, credit: 1_000_000 }] });
  passer(l, saisieFacture({ sens: "achat", date: "2026-02-01", libelle: "Caisses en bois", tiers: "401", compte: "607", ht: 200_000, taux: 2000 }));
  passer(l, saisieFacture({ sens: "vente", date: "2026-03-01", libelle: "Vente de caisses", tiers: "411", compte: "707", ht: 500_000, taux: 2000 }));
  passer(l, saisieReglement({ sens: "encaissement", date: "2026-03-20", libelle: "Règlement client", tiers: "411", tresorerie: "512", montant: 600_000 }));
  passer(l, { journal: "BQ", date: "2026-03-31", libelle: "Frais bancaires", lignes: [{ compte: "627", debit: 1_500, credit: 0 }, { compte: "512", debit: 0, credit: 1_500 }] });
  return l;
}

describe("montants", () => {
  it("lit et écrit des montants en centimes", () => {
    expect(parseMontant("1 234,56")).toBe(123_456);
    expect(parseMontant("12.5")).toBe(1_250);
    expect(parseMontant("7")).toBe(700);
    expect(parseMontant("")).toBe(0);
    expect(parseMontant("1,234")).toBeNaN();
    expect(parseMontant("-3")).toBeNaN();
    expect(parseMontant("abc")).toBeNaN();
    expect(formatMontant(123_456).replace(/\s/g, " ")).toBe("1 234,56");
  });

  it("fabrique des codes de lettrage", () => {
    expect([0, 1, 25, 26, 675, 676].map(codeLettrage)).toEqual(["AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
});

describe("saisie", () => {
  it("numérote par journal et refuse les écritures incorrectes", () => {
    const l = annee();
    expect(l.ecritures.map((e) => `${e.journal}-${e.numero}`)).toEqual(["BQ-1", "AC-1", "VE-1", "BQ-2", "BQ-3"]);
    const ok: Saisie = { journal: "OD", date: "2026-05-01", libelle: "x", lignes: [{ compte: "471", debit: 100, credit: 0 }, { compte: "512", debit: 0, credit: 100 }] };
    const ko = (s: Partial<Saisie>, msg: RegExp) => expect(() => preparerEcriture(l, { ...ok, ...s }, "Z", T)).toThrow(msg);
    ko({ lignes: [ok.lignes[0]!, { ...ok.lignes[1]!, credit: 99 }] }, /déséquilibrée/);
    ko({ journal: "AN" }, /réservé/);
    ko({ journal: "ZZ" }, /journal inconnu/);
    ko({ date: "2026-02-30" }, /date invalide/);
    ko({ date: "2031-01-01" }, /aucun exercice/);
    ko({ libelle: "  " }, /libellé/);
    ko({ lignes: [ok.lignes[0]!] }, /deux lignes/);
    ko({ lignes: [{ compte: "999", debit: 100, credit: 0 }, ok.lignes[1]!] }, /n'existe pas/);
    ko({ lignes: [{ compte: "471", debit: 100, credit: 100 }, ok.lignes[1]!] }, /débit OU au crédit/);
    ko({ lignes: [{ compte: "471", debit: 1.5, credit: 0 }, ok.lignes[1]!] }, /montant invalide/);
    expect(() => preparerEcriture(l, { ...ok, journal: "AN" }, "Z", T)).toThrow(ErreurCompta);
    expect(verifier(l)).toEqual([]);
  });

  it("extourne une écriture une seule fois", () => {
    const l = annee();
    const vente = l.ecritures.find((e) => e.journal === "VE")!;
    const ext = preparerExtourne(l, vente.id, "2026-03-05", "Z", T);
    appliquer(l, { type: "ecriture", ecriture: ext });
    expect(ext.lignes.map((x) => [x.debit, x.credit])).toEqual(vente.lignes.map((x) => [x.credit, x.debit]));
    expect(vente.extourneePar).toBe(ext.id);
    expect(() => preparerExtourne(l, vente.id, "2026-03-05", "Z", T)).toThrow(/déjà extournée/);
    expect(() => preparerExtourne(l, ext.id, "2026-03-05", "Z", T)).toThrow(/extourne/);
    expect(compteDeResultat(l, { exercice: "2026" }).resultat).toBe(-200_000 - 1_500);
  });

  it("crée des comptes de tiers et refuse les numéros farfelus", () => {
    const l = nouveauLivre("2026-01-01");
    appliquer(l, preparerCompte(l, "411dupont", "Client Dupont"));
    expect(l.comptes["411DUPONT"]).toBe("Client Dupont");
    expect(() => preparerCompte(l, "8000", "Hors bilan")).toThrow(ErreurCompta);
    expect(() => preparerCompte(l, "41", "Trop court")).toThrow(ErreurCompta);
    expect(() => preparerCompte(l, "411DUPONT", "Client Dupont")).toThrow(/existe déjà/);
  });
});

describe("états", () => {
  it("balance équilibrée, grand livre avec solde progressif", () => {
    const l = annee();
    const b = balance(l, { exercice: "2026" });
    expect(b.debit).toBe(b.credit);
    expect(b.lignes.find((x) => x.compte === "512")!.solde).toBe(1_000_000 + 600_000 - 1_500);
    const gl = grandLivre(l, "411");
    expect(gl.map((x) => x.cumul)).toEqual([600_000, 0]);
  });

  it("compte de résultat, SIG et tableau de bord concordent", () => {
    const l = annee();
    const cr = compteDeResultat(l, { exercice: "2026" });
    expect(cr.totalProduits).toBe(500_000);
    expect(cr.totalCharges).toBe(201_500);
    expect(cr.resultat).toBe(298_500);
    expect(cr.sig.find((s) => s.solde === "Marge commerciale")!.montant).toBe(300_000);
    expect(cr.sig.at(-1)!.montant).toBe(cr.resultat);
    const t = tableauDeBord(l, "2026");
    expect(t).toMatchObject({ tresorerie: 1_598_500, chiffreAffaires: 500_000, resultat: 298_500, creancesClients: 0, dettesFournisseurs: 240_000, tva: 60_000 });
  });

  it("bilan équilibré", () => {
    const l = annee();
    const b = bilan(l, { exercice: "2026" });
    expect(b.totalActif).toBe(b.totalPassif);
    expect(b.passif.find((r) => r.rubrique === "Résultat de l'exercice")!.montant).toBe(298_500);
    expect(b.actif.find((r) => r.rubrique === "Disponibilités")!.montant).toBe(1_598_500);
  });

  it("déclare et liquide la TVA", () => {
    const l = annee();
    const d = declarationTva(l, "2026-03-31");
    expect(d).toMatchObject({ collectee: 100_000, deductibleAutres: 40_000, net: 60_000 });
    passer(l, saisieLiquidationTva(d)!);
    const apres = declarationTva(l, "2026-03-31");
    expect(apres).toMatchObject({ collectee: 0, deductibleAutres: 0, net: 0 });
    expect(balance(l).lignes.find((x) => x.compte === "44551")!.solde).toBe(-60_000);
    expect(saisieLiquidationTva(apres)).toBeNull();
  });

  it("exporte un FEC de 18 colonnes, une ligne par ligne d'écriture", () => {
    const l = annee();
    appliquer(l, preparerCompte(l, "411DUPONT", "Dupont"));
    passer(l, saisieFacture({ sens: "vente", date: "2026-04-01", libelle: "Vente\tbizarre", tiers: "411DUPONT", compte: "706", ht: 1_000, taux: 0 }));
    const lignes = fec(l, "2026").replace(/\r\n$/, "").split("\r\n");
    expect(lignes).toHaveLength(1 + l.ecritures.reduce((t, e) => t + e.lignes.length, 0));
    for (const x of lignes) expect(x.split("\t")).toHaveLength(18);
    const dupont = lignes.find((x) => x.includes("411DUPONT"))!.split("\t");
    expect(dupont.slice(4, 8)).toEqual(["411", "Clients", "411DUPONT", "Dupont"]);
    expect(dupont[11]).toBe("10,00");
  });
});

describe("lettrage", () => {
  it("lettre des lignes équilibrées d'un même compte, puis délettre", () => {
    const l = annee();
    const lignes411 = grandLivre(l, "411").map((x) => ({ ecriture: x.ecriture.id, ligne: x.index }));
    const op = preparerLettrage(l, lignes411);
    appliquer(l, op);
    expect(grandLivre(l, "411").map((x) => x.lettre)).toEqual(["AA", "AA"]);
    expect(() => preparerLettrage(l, lignes411)).toThrow(/déjà lettrée/);
    appliquer(l, preparerDelettrage(l, "411", "AA"));
    expect(grandLivre(l, "411").every((x) => !x.lettre)).toBe(true);
    const lignes401 = grandLivre(l, "401").map((x) => ({ ecriture: x.ecriture.id, ligne: x.index }));
    expect(() => preparerLettrage(l, [...lignes401, lignes411[0]!])).toThrow(/même compte/);
    expect(() => preparerLettrage(l, [lignes411[0]!, lignes411[0]!])).toThrow(/deux fois/);
    expect(verifier(l)).toEqual([]);
  });
});

describe("exercices", () => {
  it("clôture : résultat en 120, comptes de gestion soldés, à-nouveaux reportés", () => {
    const l = annee();
    const op = preparerCloture(l, "2026", "Z", T);
    appliquer(l, op);
    expect(l.exercices.map((e) => [e.id, e.cloture])).toEqual([["2026", true], ["2027", false]]);
    const fin = balance(l, { exercice: "2026" });
    for (const x of fin.lignes) if (/^[67]/.test(x.compte)) expect(x.solde).toBe(0);
    expect(fin.lignes.find((x) => x.compte === "120")!.solde).toBe(-298_500);
    // Le résultat reste lisible après clôture.
    expect(compteDeResultat(l, { exercice: "2026" }).resultat).toBe(298_500);
    // 2027 démarre avec les soldes de bilan.
    const an = balance(l, { exercice: "2027" });
    expect(an.lignes.find((x) => x.compte === "512")!.solde).toBe(1_598_500);
    expect(an.lignes.find((x) => x.compte === "120")!.solde).toBe(-298_500);
    expect(bilan(l, { exercice: "2027" }).totalActif).toBe(bilan(l, { exercice: "2026" }).totalActif);
    expect(() => preparerEcriture(l, { journal: "OD", date: "2026-06-01", libelle: "trop tard", lignes: [{ compte: "471", debit: 1, credit: 0 }, { compte: "512", debit: 0, credit: 1 }] }, "Z", T)).toThrow(/clôturé/);
    expect(verifier(l)).toEqual([]);
  });

  it("perte en 129, exercice suivant ouvert à l'avance, clôtures dans l'ordre", () => {
    const l = nouveauLivre("2026-01-01");
    passer(l, { journal: "BQ", date: "2026-06-01", libelle: "Loyer", lignes: [{ compte: "6132", debit: 50_000, credit: 0 }, { compte: "512", debit: 0, credit: 50_000 }] });
    appliquer(l, preparerExerciceSuivant(l));
    expect(() => preparerExerciceSuivant(l)).toThrow(/déjà ouverts/);
    passer(l, { journal: "BQ", date: "2027-01-10", libelle: "Loyer", lignes: [{ compte: "6132", debit: 50_000, credit: 0 }, { compte: "512", debit: 0, credit: 50_000 }] });
    expect(() => preparerCloture(l, "2027", "Z", T)).toThrow(/précédents/);
    appliquer(l, preparerCloture(l, "2026", "Z", T));
    expect(l.exercices).toHaveLength(2);
    const b27 = balance(l, { exercice: "2027" });
    expect(b27.lignes.find((x) => x.compte === "129")!.solde).toBe(50_000);
    expect(b27.lignes.find((x) => x.compte === "512")!.solde).toBe(-100_000);
    expect(bilan(l, { exercice: "2027" }).totalActif).toBe(bilan(l, { exercice: "2027" }).totalPassif);
  });

  it("les clients qui rejouent les opérations retombent sur le livre du serveur", () => {
    const serveur = nouveauLivre("2026-01-01");
    const client: Livre = structuredClone(serveur);
    const ops: Operation[] = [];
    const exec = (op: Operation) => {
      appliquer(serveur, op);
      ops.push(op);
    };
    exec({ type: "ecriture", ecriture: preparerEcriture(serveur, saisieFacture({ sens: "vente", date: "2026-02-01", libelle: "v", tiers: "411", compte: "706", ht: 1000, taux: 2000 }), "Z", T) });
    exec(preparerCompte(serveur, "411BOB", "Bob"));
    exec(preparerCloture(serveur, "2026", "Z", T));
    for (const op of structuredClone(ops)) appliquer(client, op);
    expect(client).toEqual(serveur);
  });
});

function fakeCtx(livreInitial?: Livre) {
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  const listeners: Record<string, (d: unknown) => void> = {};
  const data = new Map<string, unknown>();
  if (livreInitial) data.set("livre", livreInitial);
  const ordinateurs = new Map<string, { logiciel: string }>();
  const ctx = {
    name: "compta",
    on: (ev: string, fn: (d: unknown) => void) => void (listeners[ev] = fn),
    emit: vi.fn(),
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    defineComponent: () => ({ add: (id: string, v: { logiciel: string }) => void ordinateurs.set(id, v), entries: () => ordinateurs.entries() }),
    component: () => ({ get: () => ({ name: "Zorg" }) }),
    store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v) },
    onMessage: (type: string, schema: { safeParse(v: unknown): { success: boolean; data?: unknown } }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => {
        const r = schema.safeParse(p);
        if (r.success) fn(from, r.data);
      };
    },
  };
  setup(ctx as never);
  return { ctx, handlers, listeners, data, ordinateurs };
}
fakeCtx.avec = (livre: Livre) => fakeCtx(livre);
describe("serveur", () => {
  const saisie = (montant: number) => ({
    journal: "OD",
    date: `${new Date().getUTCFullYear()}-01-15`,
    libelle: "test",
    lignes: [{ compte: "471", debit: montant, credit: 0 }, { compte: "512", debit: 0, credit: 100 }],
  });

  it("valide, sauvegarde, diffuse et répond", () => {
    const { ctx, handlers, data } = fakeCtx();
    handlers.ecrire!("a", { ...saisie(100), demande: 7 });
    expect(ctx.broadcast).toHaveBeenCalledWith("op", expect.objectContaining({ rev: 1 }));
    expect(ctx.sendTo).toHaveBeenCalledWith("a", "reponse", expect.objectContaining({ ok: true, demande: 7 }));
    expect((data.get("livre") as Livre).ecritures[0]!.auteur).toBe("Zorg");
    expect(ctx.emit).toHaveBeenCalledWith("compta:ecriture", expect.anything());
  });

  it("repart d'un livre neuf à la relance de prestige, et signale la trésorerie", () => {
    const { ctx, handlers, listeners, data } = fakeCtx();
    handlers.ecrire!("a", saisie(100));
    expect(ctx.emit).toHaveBeenCalledWith("progression:avance", { id: "compta:tresorerie", valeur: -1 });
    listeners["progression:relance"]!({ prestige: 1, par: "Zorg" });
    const livre = data.get("livre") as Livre;
    expect(livre.ecritures).toEqual([]);
    expect(livre.rev).toBe(2);
    expect(ctx.broadcast).toHaveBeenLastCalledWith("livre", livre);
    expect(ctx.emit).toHaveBeenLastCalledWith("progression:avance", { id: "compta:tresorerie", valeur: 0 });
  });

  it("explique les refus sans planter, et ignore les messages absurdes", () => {
    const { ctx, handlers } = fakeCtx();
    handlers.ecrire!("a", saisie(99));
    expect(ctx.sendTo).toHaveBeenCalledWith("a", "reponse", expect.objectContaining({ ok: false, message: expect.stringMatching(/déséquilibrée/) }));
    for (const p of [null, 3, "x", { lignes: "x" }, { id: 1 }, { exercice: 2026 }]) for (const h of Object.values(handlers)) h("a", p);
    expect(ctx.broadcast).toHaveBeenCalledTimes(0);
  });

  it("enregistre les écritures des autres plugins", () => {
    const { listeners } = fakeCtx();
    const ok = { saisie: { ...saisie(100), journal: "VE" } } as { saisie: Saisie; resultat?: unknown };
    listeners["compta:enregistrer"]!(ok);
    expect(ok.resultat).toMatchObject({ ok: true });
    const ko = { saisie: saisie(5) } as { saisie: Saisie; resultat?: unknown };
    listeners["compta:enregistrer"]!(ko);
    expect(ko.resultat).toMatchObject({ ok: false });
  });
});

describe("audit", () => {
  const codes = (l: Livre, d: string) => auditer(l, d).map((c) => c.code);

  it("un livre vide est suspect, un livre propre ne l'est pas", () => {
    expect(codes(nouveauLivre("2026-01-01"), "2026-02-10")).toEqual(["vide"]);
    const l = nouveauLivre("2026-01-01");
    passer(l, { journal: "BQ", date: "2026-01-02", libelle: "Capital", lignes: [{ compte: "512", debit: 100_000, credit: 0 }, { compte: "101", debit: 0, credit: 100_000 }] });
    expect(codes(l, "2026-02-10")).toEqual([]);
  });

  it("repère TVA non liquidée, compte d'attente, découvert, exercice non clôturé et amendes impayées", () => {
    const l = annee(); // TVA de février-mars non liquidée
    passer(l, { journal: "OD", date: "2026-04-02", libelle: "?", lignes: [{ compte: "471", debit: 5_000, credit: 0 }, { compte: "512", debit: 0, credit: 5_000 }] });
    passer(l, { journal: "BQ", date: "2026-04-03", libelle: "Gros chèque", lignes: [{ compte: "627", debit: 3_000_000, credit: 0 }, { compte: "512", debit: 0, credit: 3_000_000 }] });
    passer(l, { journal: "OD", date: "2026-04-04", libelle: "Amende", lignes: [{ compte: "6712", debit: 10_000, credit: 0 }, { compte: "447", debit: 0, credit: 10_000 }] });
    const c = auditer(l, "2027-01-15");
    expect(c.map((x) => x.code)).toEqual(["attente", "tva", "decouvert", "cloture", "impaye"]);
    expect(c.find((x) => x.code === "tva")!.montant).toBe(60_000);
    expect(c.find((x) => x.code === "impaye")!.montant).toBe(10_000);
    // La TVA du mois en cours n'est pas encore due : en avril, seule celle de mars compte, et elle est liquidée ici.
    passer(l, saisieLiquidationTva(declarationTva(l, "2026-03-31"))!);
    expect(codes(l, "2026-04-20")).not.toContain("tva");
  });

  it("le serveur répond à compta:audit", () => {
    const { listeners } = fakeCtx();
    const d = { constats: [] as Array<{ code: string }> };
    listeners["compta:audit"]!(d);
    expect(d.constats.map((x) => x.code)).toContain("vide");
  });
});

describe("compta:enregistrer", () => {
  it("crée les comptes demandés avec l'écriture, et rien si l'écriture est refusée", () => {
    const { listeners, data } = fakeCtx();
    const date = `${new Date().getUTCFullYear()}-01-15`;
    const ko = { saisie: { journal: "VE", date, libelle: "x", lignes: [{ compte: "411DURAND", debit: 100, credit: 0 }, { compte: "706", debit: 0, credit: 99 }] }, comptes: { "411DURAND": "Client Durand" } } as never as { resultat?: unknown };
    listeners["compta:enregistrer"]!(ko);
    expect(ko.resultat).toMatchObject({ ok: false });
    expect(data.get("livre")).toBeUndefined();
    const ok = { saisie: { journal: "VE", date, libelle: "x", lignes: [{ compte: "411DURAND", debit: 100, credit: 0 }, { compte: "706", debit: 0, credit: 100 }] }, comptes: { "411DURAND": "Client Durand" } } as never as { resultat?: unknown };
    listeners["compta:enregistrer"]!(ok);
    expect(ok.resultat).toMatchObject({ ok: true });
    expect((data.get("livre") as Livre).comptes["411DURAND"]).toBe("Client Durand");
  });
});

describe("compta:soldes", () => {
  it("donne le solde des comptes demandés (0 si jamais mouvementés)", () => {
    const { listeners } = fakeCtx();
    const date = `${new Date().getUTCFullYear()}-01-15`;
    const paie = { saisie: { journal: "OD", date, libelle: "paie", lignes: [{ compte: "641", debit: 500, credit: 0 }, { compte: "421ZORG", debit: 0, credit: 500 }] }, comptes: { "421ZORG": "Salaire dû à Zorg" } };
    listeners["compta:enregistrer"]!(paie);
    const verse = { saisie: { journal: "BQ", date, libelle: "virement", lignes: [{ compte: "421ZORG", debit: 200, credit: 0 }, { compte: "512", debit: 0, credit: 200 }] } };
    listeners["compta:enregistrer"]!(verse);
    const d = { comptes: ["421ZORG", "421PERSONNE"], soldes: {} as Record<string, number> };
    listeners["compta:soldes"]!(d);
    expect(d.soldes).toEqual({ "421ZORG": -300, "421PERSONNE": 0 });
  });
});

describe("ordinateurs saisis", () => {
  it("refuse les commandes des joueurs quand tous les ordinateurs sont saisis, pas les écritures automatiques", () => {
    const { ctx, handlers, listeners, ordinateurs } = fakeCtx();
    ordinateurs.set("pc1", { logiciel: "saisi" });
    ordinateurs.set("pc2", { logiciel: "saisi" });
    handlers["compte"]!("p1", { numero: "411DUPONT", libelle: "Client Dupont", demande: 1 });
    expect(ctx.sendTo).toHaveBeenLastCalledWith("p1", "reponse", expect.objectContaining({ ok: false, message: expect.stringContaining("saisis") }));
    const date = `${new Date().getUTCFullYear()}-01-15`;
    const d = { saisie: { journal: "BQ", date, libelle: "frais", lignes: [{ compte: "622", debit: 100, credit: 0 }, { compte: "512", debit: 0, credit: 100 }] } } as { resultat?: unknown };
    listeners["compta:enregistrer"]!(d);
    expect(d.resultat).toMatchObject({ ok: true });
    ordinateurs.set("pc2", { logiciel: "compta" });
    handlers["compte"]!("p1", { numero: "411DUPONT", libelle: "Client Dupont", demande: 2 });
    expect(ctx.sendTo).toHaveBeenLastCalledWith("p1", "reponse", expect.objectContaining({ ok: true }));
  });
});

describe("régularisations (le comptable)", () => {
  const regulariser = (l: Livre, code: string, jour: string) => {
    const faits: string[] = [];
    for (const etape of etapes(code, jour, "Cabinet", T)) {
      const r = etape(l);
      if (!r) continue;
      appliquer(l, r.op);
      faits.push(r.texte);
    }
    return faits;
  };

  it("après le passage du comptable, l'audit ne reproche plus que le découvert", () => {
    const l = annee();
    passer(l, { journal: "OD", date: "2026-04-02", libelle: "?", lignes: [{ compte: "471", debit: 5_000, credit: 0 }, { compte: "512", debit: 0, credit: 5_000 }] });
    passer(l, { journal: "BQ", date: "2026-04-03", libelle: "Gros chèque", lignes: [{ compte: "627", debit: 3_000_000, credit: 0 }, { compte: "512", debit: 0, credit: 3_000_000 }] });
    passer(l, { journal: "OD", date: "2026-04-04", libelle: "Amende", lignes: [{ compte: "6712", debit: 10_000, credit: 0 }, { compte: "447", debit: 0, credit: 10_000 }] });
    const jour = "2027-01-15";
    const faits = REGULARISABLES.flatMap((code) => regulariser(l, code, jour));
    expect(faits.join(" | ")).toMatch(/TVA liquidée.*TVA payée.*attente.*Amendes payées.*clôturé/);
    expect(verifier(l)).toEqual([]);
    expect(auditer(l, jour).map((c) => c.code)).toEqual(["decouvert"]);
    // Une seconde fois : plus rien à faire.
    expect(REGULARISABLES.flatMap((code) => regulariser(l, code, jour))).toEqual([]);
  });

  it("solde un compte d'attente créditeur en produits divers, et ignore ce qu'il ne sait pas faire", () => {
    const l = annee();
    passer(l, { journal: "OD", date: "2026-03-25", libelle: "?", lignes: [{ compte: "512", debit: 700, credit: 0 }, { compte: "471", debit: 0, credit: 700 }] });
    expect(regulariser(l, "attente", "2026-03-28")).toHaveLength(1);
    expect(l.ecritures.at(-1)!.lignes).toContainEqual({ compte: "758", debit: 0, credit: 700 });
    expect(regulariser(l, "decouvert", "2026-03-28")).toEqual([]);
  });

  it("l'audit ne compte pas deux fois un solde reporté en à-nouveaux", () => {
    const l = annee();
    passer(l, { journal: "OD", date: "2026-04-04", libelle: "Amende", lignes: [{ compte: "6712", debit: 10_000, credit: 0 }, { compte: "447", debit: 0, credit: 10_000 }] });
    appliquer(l, preparerCloture(l, l.exercices[0]!.id, "Zorg", T));
    expect(auditer(l, "2027-01-15").find((c) => c.code === "impaye")!.montant).toBe(10_000);
  });

  it("le serveur répond à compta:regulariser", () => {
    const { listeners } = fakeCtx();
    const d = { code: "impaye" } as { code: string; resultat?: { ok: boolean; faits: string[] } };
    listeners["compta:regulariser"]!(d);
    expect(d.resultat).toEqual({ ok: true, faits: [] });
  });
});

describe("clôture trop tôt", () => {
  const annee = new Date().getUTCFullYear();
  const livreClos = () => {
    const l = nouveauLivre(`${annee}-01-10`);
    passer(l, { journal: "BQ", date: `${annee}-01-10`, libelle: "Capital", lignes: [{ compte: "512", debit: 100_000, credit: 0 }, { compte: "101", debit: 0, credit: 100_000 }] });
    passer(l, { journal: "BQ", date: `${annee}-01-11`, libelle: "Frais", lignes: [{ compte: "627", debit: 1_000, credit: 0 }, { compte: "512", debit: 0, credit: 1_000 }] });
    appliquer(l, preparerCloture(l, String(annee), "Zorg", T));
    return l;
  };

  it("on peut annuler une clôture : écritures CL et AN retirées, exercice déverrouillé", () => {
    const l = livreClos();
    const avant = l.ecritures.length;
    const op = preparerReouverture(l, String(annee));
    appliquer(l, op);
    expect(l.ecritures).toHaveLength(avant - 2);
    expect(l.ecritures.every((e) => e.journal === "BQ")).toBe(true);
    expect(l.exercices[0]!.cloture).toBe(false);
    expect(verifier(l)).toEqual([]);
    expect(() => preparerReouverture(l, String(annee))).toThrow(ErreurCompta);
  });

  it("au démarrage, le serveur rouvre un exercice clôturé avant sa fin, et refuse de le reclôturer", () => {
    const { handlers, data, ctx } = fakeCtx.avec(livreClos());
    const l = data.get("livre") as Livre;
    expect(l.exercices[0]!.cloture).toBe(false);
    handlers["cloturer"]!("p", { exercice: String(annee) });
    expect(ctx.sendTo).toHaveBeenLastCalledWith("p", "reponse", expect.objectContaining({ ok: false, message: expect.stringContaining("pas terminé") }));
    // On peut de nouveau saisir à la date du jour.
    handlers["ecrire"]!("p", { journal: "BQ", date: new Date().toISOString().slice(0, 10), libelle: "Vente", lignes: [{ compte: "512", debit: 500, credit: 0 }, { compte: "706", debit: 0, credit: 500 }] });
    expect(ctx.sendTo).toHaveBeenLastCalledWith("p", "reponse", expect.objectContaining({ ok: true }));
  });
});
