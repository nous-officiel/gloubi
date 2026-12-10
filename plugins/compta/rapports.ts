/**
 * États comptables calculés à partir du livre (aucune écriture ici, sauf les
 * modèles qui PROPOSENT une saisie). Utilisés par l'interface et par les tests.
 */
import { tableauImmobilisations } from "./immobilisations.js";
import { exercicePour, formatMontant, type Ecriture, type Livre, type Saisie, soldesDe, verifier } from "./livre.js";

export interface Periode {
  /** Exercice (id). Sans exercice : toutes les écritures. */
  exercice?: string;
  du?: string;
  au?: string;
  journal?: string;
}

export function ecrituresDe(livre: Livre, p: Periode = {}): Ecriture[] {
  return livre.ecritures.filter(
    (e) =>
      (!p.exercice || e.exercice === p.exercice) &&
      (!p.du || e.date >= p.du) &&
      (!p.au || e.date <= p.au) &&
      (!p.journal || e.journal === p.journal),
  );
}

/** Somme des soldes (débit - crédit) des comptes commençant par l'un des préfixes. */
function somme(soldes: Map<string, number>, ...prefixes: string[]): number {
  let t = 0;
  for (const [c, s] of soldes) if (prefixes.some((p) => c.startsWith(p))) t += s;
  return t;
}

// ---------------------------------------------------------------- balance

export interface LigneBalance {
  compte: string;
  libelle: string;
  debit: number;
  credit: number;
  /** débit - crédit */
  solde: number;
}

export function balance(livre: Livre, p: Periode = {}): { lignes: LigneBalance[]; debit: number; credit: number } {
  const m = new Map<string, { debit: number; credit: number }>();
  for (const e of ecrituresDe(livre, p)) {
    for (const l of e.lignes) {
      const x = m.get(l.compte) ?? { debit: 0, credit: 0 };
      x.debit += l.debit;
      x.credit += l.credit;
      m.set(l.compte, x);
    }
  }
  const lignes = [...m]
    .map(([compte, x]) => ({ compte, libelle: livre.comptes[compte] ?? "?", ...x, solde: x.debit - x.credit }))
    .sort((a, b) => a.compte.localeCompare(b.compte));
  return { lignes, debit: lignes.reduce((t, l) => t + l.debit, 0), credit: lignes.reduce((t, l) => t + l.credit, 0) };
}

// ---------------------------------------------------------------- grand livre

export interface LigneGrandLivre {
  ecriture: Ecriture;
  index: number;
  compte: string;
  libelle: string;
  debit: number;
  credit: number;
  lettre?: string;
  /** Solde cumulé (débit - crédit) après cette ligne. */
  cumul: number;
}

/** Lignes des comptes qui commencent par `prefixe`, triées par date, avec solde progressif. */
export function grandLivre(livre: Livre, prefixe: string, p: Periode = {}): LigneGrandLivre[] {
  const out: LigneGrandLivre[] = [];
  const ecritures = ecrituresDe(livre, p).sort((a, b) => a.date.localeCompare(b.date) || a.valideeLe - b.valideeLe);
  let cumul = 0;
  for (const e of ecritures) {
    e.lignes.forEach((l, index) => {
      if (!l.compte.startsWith(prefixe)) return;
      cumul += l.debit - l.credit;
      out.push({ ecriture: e, index, compte: l.compte, libelle: l.libelle ?? e.libelle, debit: l.debit, credit: l.credit, lettre: l.lettre, cumul });
    });
  }
  return out;
}

// ---------------------------------------------------------------- compte de résultat et SIG

type Poste =
  | "achatsMarchandises" | "consommations" | "impots" | "personnel" | "dotations" | "autresCharges" | "chargesFinancieres" | "chargesExceptionnelles" | "impotSocietes"
  | "ventesMarchandises" | "production" | "subventions" | "reprises" | "autresProduits" | "produitsFinanciers" | "produitsExceptionnels";

/** Préfixe → poste. Le préfixe le plus long l'emporte. */
const POSTES: Record<string, Poste> = {
  "60": "consommations", "607": "achatsMarchandises", "6037": "achatsMarchandises", "6087": "achatsMarchandises", "6097": "achatsMarchandises",
  "61": "consommations", "62": "consommations", "63": "impots", "64": "personnel", "65": "autresCharges",
  "66": "chargesFinancieres", "67": "chargesExceptionnelles", "68": "dotations", "686": "chargesFinancieres", "687": "chargesExceptionnelles", "69": "impotSocietes",
  "70": "production", "707": "ventesMarchandises", "7097": "ventesMarchandises", "71": "production", "72": "production", "73": "production",
  "74": "subventions", "75": "autresProduits", "76": "produitsFinanciers", "77": "produitsExceptionnels",
  "78": "reprises", "786": "produitsFinanciers", "787": "produitsExceptionnels", "79": "reprises", "796": "produitsFinanciers", "797": "produitsExceptionnels",
};

const LIBELLES_POSTES: Record<Poste, string> = {
  achatsMarchandises: "Achats de marchandises (et variation de stock)",
  consommations: "Autres achats et charges externes",
  impots: "Impôts, taxes et versements assimilés",
  personnel: "Salaires et charges sociales",
  dotations: "Dotations aux amortissements et provisions",
  autresCharges: "Autres charges de gestion",
  chargesFinancieres: "Charges financières",
  chargesExceptionnelles: "Charges exceptionnelles",
  impotSocietes: "Impôt sur les bénéfices",
  ventesMarchandises: "Ventes de marchandises",
  production: "Production vendue, stockée et immobilisée",
  subventions: "Subventions d'exploitation",
  reprises: "Reprises et transferts de charges",
  autresProduits: "Autres produits de gestion",
  produitsFinanciers: "Produits financiers",
  produitsExceptionnels: "Produits exceptionnels",
};

function posteDe(compte: string): Poste | undefined {
  for (let n = Math.min(compte.length, 4); n >= 2; n--) {
    const p = POSTES[compte.slice(0, n)];
    if (p) return p;
  }
  return compte.startsWith("6") ? "autresCharges" : compte.startsWith("7") ? "autresProduits" : undefined;
}

export interface CompteDeResultat {
  charges: Array<{ poste: string; montant: number }>;
  produits: Array<{ poste: string; montant: number }>;
  totalCharges: number;
  totalProduits: number;
  resultat: number;
  sig: Array<{ solde: string; montant: number }>;
}

/** Compte de résultat (hors écriture de clôture, pour rester lisible après clôture) et soldes intermédiaires de gestion. */
export function compteDeResultat(livre: Livre, p: Periode = {}): CompteDeResultat {
  const soldes = soldesDe(ecrituresDe(livre, p).filter((e) => e.journal !== "CL"));
  const v = Object.fromEntries(Object.keys(LIBELLES_POSTES).map((k) => [k, 0])) as Record<Poste, number>;
  for (const [compte, s] of soldes) {
    const poste = posteDe(compte);
    if (poste) v[poste] += compte.startsWith("6") ? s : 0 - s; // charges au débit, produits au crédit
  }
  const charges: Poste[] = ["achatsMarchandises", "consommations", "impots", "personnel", "dotations", "autresCharges", "chargesFinancieres", "chargesExceptionnelles", "impotSocietes"];
  const produits: Poste[] = ["ventesMarchandises", "production", "subventions", "reprises", "autresProduits", "produitsFinanciers", "produitsExceptionnels"];
  const totalCharges = charges.reduce((t, k) => t + v[k], 0);
  const totalProduits = produits.reduce((t, k) => t + v[k], 0);

  const marge = v.ventesMarchandises - v.achatsMarchandises;
  const va = marge + v.production - v.consommations;
  const ebe = va + v.subventions - v.impots - v.personnel;
  const exploitation = ebe + v.reprises + v.autresProduits - v.dotations - v.autresCharges;
  const courant = exploitation + v.produitsFinanciers - v.chargesFinancieres;
  const exceptionnel = v.produitsExceptionnels - v.chargesExceptionnelles;
  return {
    charges: charges.map((k) => ({ poste: LIBELLES_POSTES[k], montant: v[k] })),
    produits: produits.map((k) => ({ poste: LIBELLES_POSTES[k], montant: v[k] })),
    totalCharges,
    totalProduits,
    resultat: totalProduits - totalCharges,
    sig: [
      { solde: "Marge commerciale", montant: marge },
      { solde: "Production de l'exercice", montant: v.production },
      { solde: "Valeur ajoutée", montant: va },
      { solde: "Excédent brut d'exploitation (EBE)", montant: ebe },
      { solde: "Résultat d'exploitation", montant: exploitation },
      { solde: "Résultat courant avant impôt", montant: courant },
      { solde: "Résultat exceptionnel", montant: exceptionnel },
      { solde: "Résultat net", montant: courant + exceptionnel - v.impotSocietes },
    ],
  };
}

// ---------------------------------------------------------------- bilan

type Cote = "actif" | "passif";

/** Rubrique de bilan d'un compte selon son numéro et le sens de son solde. */
function rubrique(compte: string, solde: number): { cote: Cote; rubrique: string } {
  const c = compte;
  const debiteur = solde >= 0;
  const commence = (...p: string[]) => p.some((x) => c.startsWith(x));
  if (c.startsWith("1")) {
    if (commence("101", "104", "108")) return { cote: "passif", rubrique: "Capital" };
    if (commence("106")) return { cote: "passif", rubrique: "Réserves" };
    if (commence("11")) return { cote: "passif", rubrique: "Report à nouveau" };
    if (commence("12")) return { cote: "passif", rubrique: "Résultat de l'exercice" };
    if (commence("13")) return { cote: "passif", rubrique: "Subventions d'investissement" };
    if (commence("14", "15")) return { cote: "passif", rubrique: "Provisions" };
    return { cote: "passif", rubrique: "Emprunts et dettes financières" };
  }
  if (c.startsWith("2")) {
    if (commence("20", "280", "290")) return { cote: "actif", rubrique: "Immobilisations incorporelles" };
    if (commence("21", "22", "23", "281", "282", "291")) return { cote: "actif", rubrique: "Immobilisations corporelles" };
    return { cote: "actif", rubrique: "Immobilisations financières" };
  }
  if (c.startsWith("3")) return { cote: "actif", rubrique: "Stocks" };
  if (c.startsWith("4")) {
    if (commence("49")) return { cote: "actif", rubrique: "Clients et comptes rattachés" };
    if (commence("486")) return { cote: "actif", rubrique: "Charges constatées d'avance" };
    if (commence("487")) return { cote: "passif", rubrique: "Produits constatés d'avance" };
    if (commence("455")) return debiteur ? { cote: "actif", rubrique: "Autres créances" } : { cote: "passif", rubrique: "Emprunts et dettes financières" };
    if (debiteur) return { cote: "actif", rubrique: commence("41") ? "Clients et comptes rattachés" : "Autres créances" };
    if (commence("40")) return { cote: "passif", rubrique: "Fournisseurs et comptes rattachés" };
    if (commence("42", "43", "44")) return { cote: "passif", rubrique: "Dettes fiscales et sociales" };
    return { cote: "passif", rubrique: "Autres dettes" };
  }
  // classe 5
  if (commence("50", "59")) return { cote: "actif", rubrique: "Valeurs mobilières de placement" };
  return debiteur ? { cote: "actif", rubrique: "Disponibilités" } : { cote: "passif", rubrique: "Emprunts et dettes financières" };
}

const ORDRE_ACTIF = [
  "Immobilisations incorporelles", "Immobilisations corporelles", "Immobilisations financières", "Stocks",
  "Clients et comptes rattachés", "Autres créances", "Valeurs mobilières de placement", "Disponibilités", "Charges constatées d'avance",
];
const ORDRE_PASSIF = [
  "Capital", "Réserves", "Report à nouveau", "Résultat de l'exercice", "Subventions d'investissement", "Provisions",
  "Emprunts et dettes financières", "Fournisseurs et comptes rattachés", "Dettes fiscales et sociales", "Autres dettes", "Produits constatés d'avance",
];

export interface Bilan {
  actif: Array<{ rubrique: string; montant: number }>;
  passif: Array<{ rubrique: string; montant: number }>;
  totalActif: number;
  totalPassif: number;
}

/** Bilan à la fin de la période (ou de l'exercice). Le résultat non encore clôturé apparaît au passif. */
export function bilan(livre: Livre, p: Periode = {}): Bilan {
  const soldes = soldesDe(ecrituresDe(livre, p));
  const actif = new Map<string, number>(ORDRE_ACTIF.map((r) => [r, 0]));
  const passif = new Map<string, number>(ORDRE_PASSIF.map((r) => [r, 0]));
  let resultat = 0;
  for (const [compte, s] of soldes) {
    if (/^[67]/.test(compte)) {
      resultat -= s;
      continue;
    }
    if (!/^[1-5]/.test(compte) || s === 0) continue;
    const r = rubrique(compte, s);
    if (r.cote === "actif") actif.set(r.rubrique, (actif.get(r.rubrique) ?? 0) + s);
    else passif.set(r.rubrique, (passif.get(r.rubrique) ?? 0) - s);
  }
  passif.set("Résultat de l'exercice", passif.get("Résultat de l'exercice")! + resultat);
  const liste = (m: Map<string, number>) => [...m].map(([rubrique, montant]) => ({ rubrique, montant }));
  const total = (m: Map<string, number>) => [...m.values()].reduce((t, x) => t + x, 0);
  return { actif: liste(actif), passif: liste(passif), totalActif: total(actif), totalPassif: total(passif) };
}

// ---------------------------------------------------------------- TVA

export interface DeclarationTva {
  au: string;
  collectee: number;
  deductibleImmobilisations: number;
  deductibleAutres: number;
  creditAnterieur: number;
  /** > 0 : TVA à payer ; < 0 : crédit de TVA. */
  net: number;
}

/** Déclaration de TVA d'après les soldes des comptes de TVA au `au` (inclus). */
/**
 * Soldes cumulés à une date, sans les à-nouveaux : ceux-ci reprennent ce que les écritures des
 * exercices précédents comptent déjà (même convention que `compta:soldes`).
 */
export const soldesCumules = (livre: Livre, au: string) => soldesDe(ecrituresDe(livre, { au }).filter((e) => e.journal !== "AN"));

export function declarationTva(livre: Livre, au: string): DeclarationTva {
  const s = soldesCumules(livre, au);
  const collectee = 0 - somme(s, "4457");
  const deductibleImmobilisations = somme(s, "44562");
  const deductibleAutres = somme(s, "44566");
  const creditAnterieur = somme(s, "44567");
  return { au, collectee, deductibleImmobilisations, deductibleAutres, creditAnterieur, net: collectee - deductibleImmobilisations - deductibleAutres - creditAnterieur };
}

/** Écriture qui solde les comptes de TVA du mois vers 44551 (à payer) ou 44567 (crédit). `null` s'il n'y a rien à liquider. */
export function saisieLiquidationTva(d: DeclarationTva): Saisie | null {
  const lignes: Saisie["lignes"] = [];
  const solder = (compte: string, montant: number, auDebit: boolean) => {
    if (montant === 0) return;
    const debit = auDebit === montant > 0;
    lignes.push({ compte, debit: debit ? Math.abs(montant) : 0, credit: debit ? 0 : Math.abs(montant) });
  };
  solder("44571", d.collectee, true);
  solder("44562", d.deductibleImmobilisations, false);
  solder("44566", d.deductibleAutres, false);
  solder("44567", d.creditAnterieur, false);
  if (lignes.length === 0) return null;
  if (d.net !== 0) lignes.push({ compte: d.net > 0 ? "44551" : "44567", debit: d.net < 0 ? -d.net : 0, credit: d.net > 0 ? d.net : 0 });
  return { journal: "OD", date: d.au, libelle: `Liquidation de la TVA au ${d.au}`, lignes };
}

// ---------------------------------------------------------------- tableau de bord

export interface Tableau {
  tresorerie: number;
  chiffreAffaires: number;
  resultat: number;
  creancesClients: number;
  dettesFournisseurs: number;
  tva: number;
  nbEcritures: number;
}

export function tableauDeBord(livre: Livre, exercice: string): Tableau {
  const ecr = ecrituresDe(livre, { exercice });
  const s = soldesDe(ecr);
  const cr = compteDeResultat(livre, { exercice });
  const tva = 0 - somme(s, "4457", "44551") - somme(s, "44562", "44566", "44567");
  return {
    tresorerie: somme(s, "51", "53"),
    chiffreAffaires: 0 - somme(s, "70"),
    resultat: cr.resultat,
    creancesClients: somme(s, "41"),
    dettesFournisseurs: 0 - somme(s, "40"),
    tva,
    nbEcritures: ecr.length,
  };
}

// ---------------------------------------------------------------- saisie assistée

export interface Facture {
  sens: "vente" | "achat";
  date: string;
  piece?: string;
  libelle: string;
  /** Compte du tiers (411… ou 401…). */
  tiers: string;
  /** Compte de produit (7…) ou de charge / immobilisation (6…, 2…). */
  compte: string;
  /** Montant HT en centimes. */
  ht: number;
  /** Taux de TVA en centièmes de pourcent (2000 = 20 %). */
  taux: number;
}

export const TAUX_TVA = [2000, 1000, 550, 210, 0];

export function tvaDe(ht: number, taux: number): number {
  return Math.round((ht * taux) / 10000);
}

/** Facture → écriture (HT au 6/7, TVA, TTC au tiers). */
export function saisieFacture(f: Facture): Saisie {
  const tva = tvaDe(f.ht, f.taux);
  const ttc = f.ht + tva;
  const vente = f.sens === "vente";
  const lignes: Saisie["lignes"] = [{ compte: f.tiers, debit: vente ? ttc : 0, credit: vente ? 0 : ttc }];
  lignes.push({ compte: f.compte, debit: vente ? 0 : f.ht, credit: vente ? f.ht : 0 });
  if (tva > 0) {
    const compteTva = vente ? "44571" : f.compte.startsWith("2") ? "44562" : "44566";
    lignes.push({ compte: compteTva, debit: vente ? 0 : tva, credit: vente ? tva : 0 });
  }
  return { journal: vente ? "VE" : "AC", date: f.date, piece: f.piece, libelle: f.libelle, lignes };
}

export interface Reglement {
  sens: "encaissement" | "decaissement";
  date: string;
  piece?: string;
  libelle: string;
  tiers: string;
  /** 512 (banque) ou 530 (caisse). */
  tresorerie: string;
  montant: number;
}

export function saisieReglement(r: Reglement): Saisie {
  const enc = r.sens === "encaissement";
  return {
    journal: r.tresorerie.startsWith("53") ? "CA" : "BQ",
    date: r.date,
    piece: r.piece,
    libelle: r.libelle,
    lignes: [
      { compte: r.tresorerie, debit: enc ? r.montant : 0, credit: enc ? 0 : r.montant },
      { compte: r.tiers, debit: enc ? 0 : r.montant, credit: enc ? r.montant : 0 },
    ],
  };
}

// ---------------------------------------------------------------- export FEC

/**
 * Fichier des Écritures Comptables (article A47 A-1 du LPF) : un fichier texte,
 * séparateur tabulation, 18 colonnes, montants avec virgule décimale.
 * Les comptes de tiers (411xxx, 401xxx) sont aussi renseignés en compte auxiliaire.
 */
export function fec(livre: Livre, exercice: string): string {
  const entete = [
    "JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum", "CompteLib", "CompAuxNum", "CompAuxLib",
    "PieceRef", "PieceDate", "EcritureLib", "Debit", "Credit", "EcritureLet", "DateLet", "ValidDate", "Montantdevise", "Idevise",
  ];
  const propre = (t: string) => t.replace(/[\t\r\n]/g, " ");
  const date = (d: string) => d.replaceAll("-", "");
  const montant = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const lignes = [entete.join("\t")];
  const ecritures = ecrituresDe(livre, { exercice }).sort((a, b) => a.date.localeCompare(b.date) || a.journal.localeCompare(b.journal) || a.numero - b.numero);
  for (const e of ecritures) {
    const valid = new Date(e.valideeLe).toISOString().slice(0, 10);
    for (const l of e.lignes) {
      const tiers = /^4[01]\d[A-Z]/.test(l.compte);
      lignes.push(
        [
          e.journal, livre.journaux[e.journal] ?? e.journal, `${e.journal}${String(e.numero).padStart(6, "0")}`, date(e.date),
          tiers ? l.compte.slice(0, 3) : l.compte, tiers ? (livre.comptes[l.compte.slice(0, 3)] ?? "") : (livre.comptes[l.compte] ?? ""),
          tiers ? l.compte : "", tiers ? (livre.comptes[l.compte] ?? "") : "",
          e.piece, date(e.date), l.libelle ?? e.libelle, montant(l.debit), montant(l.credit),
          l.lettre ?? "", l.lettre ? date(e.date) : "", date(valid), "", "",
        ].map((x) => propre(String(x))).join("\t"),
      );
    }
  }
  return lignes.join("\r\n") + "\r\n";
}

/** Nom réglementaire du FEC : <SIREN>FEC<AAAAMMJJ de clôture>.txt (SIREN fictif ici). */
export function nomFec(livre: Livre, exercice: string): string {
  const ex = livre.exercices.find((e) => e.id === exercice);
  return `000000000FEC${(ex?.fin ?? "").replaceAll("-", "")}.txt`;
}

/** Résumé d'une ligne pour l'écran 3D. */
export function resumeEcran(livre: Livre, aujourdhui: string): { societe: string; exercice: string; tresorerie: string; resultat: string; derniere: string } {
  const ex = exercicePour(livre, aujourdhui) ?? livre.exercices.at(-1)!;
  const t = tableauDeBord(livre, ex.id);
  const d = livre.ecritures.at(-1);
  return {
    societe: livre.societe,
    exercice: ex.id,
    tresorerie: `${formatMontant(t.tresorerie)} €`,
    resultat: `${formatMontant(t.resultat)} €`,
    derniere: d ? `${d.journal}-${d.numero} ${d.libelle}` : "aucune écriture",
  };
}

// ---------------------------------------------------------------- audit

export interface Constat {
  /** vide | integrite | attente | tva | decouvert | cloture | dotations | impaye */
  code: string;
  message: string;
  /** Montant en jeu, en centimes (selon le constat). */
  montant?: number;
}

/** Veille du premier jour du mois de `date`. */
export function finMoisPrecedent(date: string): string {
  const t = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  t.setUTCDate(0);
  return t.toISOString().slice(0, 10);
}

/** Ce qu'un contrôleur un peu pointilleux reprocherait au livre, à la date `aujourdhui`. */
export function auditer(livre: Livre, aujourdhui: string): Constat[] {
  const c: Constat[] = [];
  if (livre.ecritures.length === 0) c.push({ code: "vide", message: "Aucune écriture : activité occulte ?" });
  const anomalies = verifier(livre);
  if (anomalies.length > 0) c.push({ code: "integrite", message: `Livre incohérent : ${anomalies[0]}${anomalies.length > 1 ? ` (+${anomalies.length - 1})` : ""}` });

  const s = soldesCumules(livre, aujourdhui);
  const attente = somme(s, "471");
  if (attente !== 0) c.push({ code: "attente", message: `Compte d'attente 471 non soldé (${formatMontant(Math.abs(attente))} €)`, montant: Math.abs(attente) });

  const mois = finMoisPrecedent(aujourdhui);
  const tva = declarationTva(livre, mois);
  if (tva.collectee !== 0 || tva.deductibleAutres !== 0 || tva.deductibleImmobilisations !== 0) {
    c.push({ code: "tva", message: `TVA non liquidée au ${mois.split("-").reverse().join("/")} (${formatMontant(Math.max(0, tva.net))} € dus)`, montant: Math.max(0, tva.net) });
  }

  const banque = somme(s, "512");
  if (banque < 0) c.push({ code: "decouvert", message: `Banque à découvert (${formatMontant(-banque)} €)`, montant: -banque });

  for (const ex of livre.exercices) {
    if (ex.cloture || ex.fin >= aujourdhui) continue;
    c.push({ code: "cloture", message: `Exercice ${ex.id} terminé mais pas clôturé` });
    const oubli = tableauImmobilisations(livre, ex.id).reduce((t, l) => t + l.aPasser, 0);
    if (oubli > 0) c.push({ code: "dotations", message: `Amortissements ${ex.id} non dotés (${formatMontant(oubli)} €)`, montant: oubli });
  }

  const amendes = 0 - somme(s, "447");
  if (amendes > 0) c.push({ code: "impaye", message: `Amendes impayées au compte 447 (${formatMontant(amendes)} €)`, montant: amendes });
  return c;
}
