/**
 * Moteur de GloubiCompta : comptabilité en partie double, sans dépendance.
 * Le même code tourne sur le serveur (qui décide) et chez chaque client (qui
 * rejoue les opérations reçues et calcule les états).
 *
 * Principes :
 *  - montants en CENTIMES entiers (jamais de flottants pour de l'argent) ;
 *  - une écriture validée est inaltérable : on la corrige par une extourne ;
 *  - toute modification du livre est une `Operation` : le serveur la fabrique
 *    (`preparer…`), l'applique (`appliquer`), la sauvegarde et la diffuse ;
 *    les clients appliquent les mêmes opérations dans le même ordre.
 */
import { JOURNAUX, JOURNAUX_RESERVES, PCG } from "./pcg.js";

export interface Ligne {
  compte: string;
  /** En centimes. Une ligne est au débit OU au crédit. */
  debit: number;
  credit: number;
  libelle?: string;
  /** Code de lettrage (ex. "AB") quand la ligne est rapprochée d'autres lignes. */
  lettre?: string;
}

export interface Ecriture {
  id: string;
  exercice: string;
  journal: string;
  /** Numéro continu, par journal et par exercice. */
  numero: number;
  /** AAAA-MM-JJ */
  date: string;
  piece: string;
  libelle: string;
  lignes: Ligne[];
  auteur: string;
  /** Horodatage de validation (ms). */
  valideeLe: number;
  /** Écriture dont celle-ci est l'extourne. */
  extourneDe?: string;
  /** Écriture qui annule celle-ci. */
  extourneePar?: string;
}

export interface Exercice {
  id: string;
  debut: string;
  fin: string;
  cloture: boolean;
}

/** Une immobilisation amortissable (matériel, véhicule, logiciel…). Voir immobilisations.ts. */
export interface Immobilisation {
  id: string;
  libelle: string;
  /** Compte d'immobilisation (2…) et compte d'amortissement associé (28…). */
  compte: string;
  compteAmort: string;
  /** AAAA-MM-JJ : point de départ de l'amortissement. */
  miseEnService: string;
  /** Valeur d'origine HT, en centimes. */
  valeur: number;
  /** Durée d'utilisation, en années. */
  duree: number;
  mode: "lineaire" | "degressif";
  /** Amortissements pratiqués avant l'entrée du bien dans le logiciel (centimes). */
  anterieur: number;
  /** Dotations passées par le logiciel (une par exercice, plus celle d'une cession). */
  dotations: Array<{ exercice: string; montant: number; ecriture: string }>;
  cession?: { date: string; prix: number; ecriture: string };
}

export interface Livre {
  version: 1;
  /** Numéro de la dernière opération appliquée : les clients détectent un trou. */
  rev: number;
  societe: string;
  comptes: Record<string, string>;
  journaux: Record<string, string>;
  exercices: Exercice[];
  ecritures: Ecriture[];
  immobilisations: Immobilisation[];
  /** Compteurs pour fabriquer les ids d'écriture et les codes de lettrage. */
  seq: number;
  lettrages: number;
}

/** Ce que l'utilisateur saisit pour une écriture. */
export interface Saisie {
  journal: string;
  date: string;
  piece?: string;
  libelle: string;
  lignes: Array<{ compte: string; debit: number; credit: number; libelle?: string }>;
}

export interface RefLigne {
  ecriture: string;
  ligne: number;
}

export type Operation =
  | { type: "ecriture"; ecriture: Ecriture }
  | { type: "compte"; numero: string; libelle: string }
  | { type: "journal"; code: string; libelle: string }
  | { type: "societe"; nom: string }
  | { type: "exercice"; exercice: Exercice }
  | { type: "lettrage"; lignes: RefLigne[]; lettre: string | null }
  | { type: "cloture"; exercice: string; ecritures: Ecriture[]; suivant?: Exercice }
  | { type: "reouverture"; exercice: string; retirees: string[] }
  | { type: "immo"; immo: Immobilisation; comptes: Record<string, string> }
  | { type: "immo-suppr"; id: string }
  | { type: "dotations"; exercice: string; ecritures: Ecriture[]; lignes: Array<{ immo: string; montant: number; ecriture: string }> }
  | { type: "cession"; immo: string; date: string; prix: number; ecriture: Ecriture; exercice: string; dotation: number };

/** Erreur « métier » : expliquée à l'utilisateur, ne fait pas planter le plugin. */
export class ErreurCompta extends Error {
  override name = "ErreurCompta";
}

const refuse = (message: string): never => {
  throw new ErreurCompta(message);
};

export const MAX_LIGNES = 30;
export const MAX_MONTANT = 1e13; // 100 milliards d'euros, en centimes
export const NUMERO_COMPTE = /^[1-7][0-9]{2,7}[A-Z0-9]{0,12}$/;
export const CODE_JOURNAL = /^[A-Z]{2,4}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- dates

export function dateValide(d: string): boolean {
  if (!DATE.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

function decaler(d: string, { jours = 0, ans = 0 }: { jours?: number; ans?: number }): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCFullYear(t.getUTCFullYear() + ans);
  t.setUTCDate(t.getUTCDate() + jours);
  return t.toISOString().slice(0, 10);
}

/** Exercice de 12 mois commençant à `debut`. */
export function exerciceDe(debut: string): Exercice {
  const fin = decaler(decaler(debut, { ans: 1 }), { jours: -1 });
  return { id: debut.slice(0, 4) === fin.slice(0, 4) ? debut.slice(0, 4) : `${debut.slice(0, 4)}-${fin.slice(2, 4)}`, debut, fin, cloture: false };
}

// ---------------------------------------------------------------- montants

/** "1 234,56" / "1234.5" / "12" → centimes. NaN si illisible. */
export function parseMontant(texte: string): number {
  const t = texte.replace(/[\s  €]/g, "").replace(",", ".");
  if (t === "") return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return Number.NaN;
  const [ent, dec = ""] = t.split(".");
  return Number(ent) * 100 + Number(dec.padEnd(2, "0"));
}

const FORMAT = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Centimes → "1 234,56". */
export function formatMontant(centimes: number): string {
  return FORMAT.format((centimes || 0) / 100); // || 0 : jamais de « -0,00 »
}

/** Lettres de lettrage : 0 → "AA", 1 → "AB", … 675 → "ZZ", 676 → "AAA". */
export function codeLettrage(n: number): string {
  let s = "";
  let x = n + 26; // au moins deux lettres
  while (x >= 0) {
    s = String.fromCharCode(65 + (x % 26)) + s;
    x = Math.floor(x / 26) - 1;
  }
  return s;
}

// ---------------------------------------------------------------- livre

export function nouveauLivre(aujourdhui: string): Livre {
  return {
    version: 1,
    rev: 0,
    societe: "Gloubi SARL",
    comptes: { ...PCG },
    journaux: { ...JOURNAUX },
    exercices: [exerciceDe(`${aujourdhui.slice(0, 4)}-01-01`)],
    ecritures: [],
    immobilisations: [],
    seq: 0,
    lettrages: 0,
  };
}

/** Met à niveau un livre enregistré par une version plus ancienne du logiciel. */
export function normaliser(livre: Livre): Livre {
  livre.immobilisations ??= [];
  for (const [n, t] of Object.entries(PCG)) livre.comptes[n] ??= t; // nouveaux comptes du plan de départ
  return livre;
}

export function exercicePour(livre: Livre, date: string): Exercice | undefined {
  return livre.exercices.find((e) => e.debut <= date && date <= e.fin);
}

export function exerciceCourant(livre: Livre): Exercice {
  return livre.exercices.find((e) => !e.cloture) ?? livre.exercices.at(-1)!;
}

export function libelleCompte(livre: Livre, numero: string): string {
  return livre.comptes[numero] ?? "(compte inconnu)";
}

export function totaux(lignes: readonly Pick<Ligne, "debit" | "credit">[]): { debit: number; credit: number } {
  let debit = 0;
  let credit = 0;
  for (const l of lignes) {
    debit += l.debit;
    credit += l.credit;
  }
  return { debit, credit };
}

// ---------------------------------------------------------------- préparation des opérations

/**
 * Contrôle une saisie et fabrique l'écriture correspondante (sans l'appliquer).
 * `interne` autorise les journaux réservés (AN, CL).
 */
export function preparerEcriture(livre: Livre, s: Saisie, auteur: string, maintenant: number, interne = false): Ecriture {
  if (!livre.journaux[s.journal]) refuse(`journal inconnu : ${s.journal}`);
  if (!interne && JOURNAUX_RESERVES.has(s.journal)) refuse(`le journal ${s.journal} est réservé au logiciel`);
  if (!dateValide(s.date)) refuse(`date invalide : ${s.date}`);
  const exercice = exercicePour(livre, s.date) ?? refuse(`aucun exercice ne couvre le ${s.date}`);
  if (exercice.cloture) refuse(`l'exercice ${exercice.id} est clôturé`);
  const libelle = s.libelle.trim();
  if (!libelle) refuse("le libellé est obligatoire");
  if (s.lignes.length < 2) refuse("il faut au moins deux lignes");
  if (s.lignes.length > MAX_LIGNES) refuse(`${MAX_LIGNES} lignes au maximum`);
  const lignes: Ligne[] = s.lignes.map((l, i) => {
    const n = i + 1;
    if (!livre.comptes[l.compte]) refuse(`ligne ${n} : le compte ${l.compte || "(vide)"} n'existe pas`);
    for (const m of [l.debit, l.credit]) {
      if (!Number.isSafeInteger(m) || m < 0 || m > MAX_MONTANT) refuse(`ligne ${n} : montant invalide`);
    }
    if ((l.debit > 0) === (l.credit > 0)) refuse(`ligne ${n} : un montant au débit OU au crédit`);
    const ligne: Ligne = { compte: l.compte, debit: l.debit, credit: l.credit };
    if (l.libelle?.trim()) ligne.libelle = l.libelle.trim();
    return ligne;
  });
  const t = totaux(lignes);
  if (t.debit !== t.credit) refuse(`écriture déséquilibrée : débit ${formatMontant(t.debit)}, crédit ${formatMontant(t.credit)}`);
  const numero = 1 + livre.ecritures.filter((e) => e.exercice === exercice.id && e.journal === s.journal).length;
  return {
    id: `E${livre.seq + 1}`,
    exercice: exercice.id,
    journal: s.journal,
    numero,
    date: s.date,
    piece: (s.piece ?? "").trim() || `${s.journal}${String(numero).padStart(4, "0")}`,
    libelle,
    lignes,
    auteur,
    valideeLe: maintenant,
  };
}

/** Écriture qui annule `id` (lignes inversées), datée de `date`. */
export function preparerExtourne(livre: Livre, id: string, date: string, auteur: string, maintenant: number): Ecriture {
  const e = livre.ecritures.find((x) => x.id === id) ?? refuse("écriture introuvable");
  if (e.extourneePar) refuse("cette écriture est déjà extournée");
  if (e.extourneDe) refuse("on n'extourne pas une extourne : saisis une nouvelle écriture");
  if (JOURNAUX_RESERVES.has(e.journal)) refuse(`les écritures du journal ${e.journal} ne s'extournent pas`);
  const ext = preparerEcriture(
    livre,
    {
      journal: e.journal,
      date,
      piece: e.piece,
      libelle: `Extourne ${e.journal}-${e.numero} : ${e.libelle}`.slice(0, 120),
      lignes: e.lignes.map((l) => ({ compte: l.compte, debit: l.credit, credit: l.debit, libelle: l.libelle })),
    },
    auteur,
    maintenant,
  );
  ext.extourneDe = e.id;
  return ext;
}

export function preparerCompte(livre: Livre, numero: string, libelle: string): Operation {
  const n = numero.trim().toUpperCase();
  const l = libelle.trim();
  if (!NUMERO_COMPTE.test(n)) refuse("numéro de compte : un chiffre de 1 à 7, au moins 3 chiffres, puis éventuellement des lettres (ex. 411DUPONT)");
  if (!l) refuse("le libellé du compte est obligatoire");
  if (l === livre.comptes[n]) refuse(`le compte ${n} existe déjà sous ce libellé`);
  return { type: "compte", numero: n, libelle: l.slice(0, 80) };
}

export function preparerJournal(code: string, libelle: string): Operation {
  const c = code.trim().toUpperCase();
  if (!CODE_JOURNAL.test(c)) refuse("code journal : 2 à 4 lettres");
  if (JOURNAUX_RESERVES.has(c)) refuse(`le journal ${c} est réservé au logiciel`);
  if (!libelle.trim()) refuse("le libellé du journal est obligatoire");
  return { type: "journal", code: c, libelle: libelle.trim().slice(0, 60) };
}

/** Lettre des lignes d'un même compte dont le débit égale le crédit. */
export function preparerLettrage(livre: Livre, refs: RefLigne[]): Operation {
  if (refs.length < 2) refuse("sélectionne au moins deux lignes");
  const vues = new Set<string>();
  let compte: string | undefined;
  const lignes = refs.map((r) => {
    const cle = `${r.ecriture}#${r.ligne}`;
    if (vues.has(cle)) refuse("ligne sélectionnée deux fois");
    vues.add(cle);
    const l = ligneDe(livre, r) ?? refuse("ligne introuvable");
    if (l.lettre) refuse(`une ligne est déjà lettrée (${l.lettre})`);
    if (compte !== undefined && l.compte !== compte) refuse("on ne lettre que des lignes d'un même compte");
    compte = l.compte;
    return l;
  });
  const t = totaux(lignes);
  if (t.debit !== t.credit) refuse(`lettrage impossible : débit ${formatMontant(t.debit)} ≠ crédit ${formatMontant(t.credit)}`);
  return { type: "lettrage", lignes: refs, lettre: codeLettrage(livre.lettrages) };
}

/** Retire un code de lettrage d'un compte. */
export function preparerDelettrage(livre: Livre, compte: string, lettre: string): Operation {
  const refs: RefLigne[] = [];
  for (const e of livre.ecritures) e.lignes.forEach((l, i) => l.compte === compte && l.lettre === lettre && refs.push({ ecriture: e.id, ligne: i }));
  if (refs.length === 0) refuse(`aucune ligne lettrée ${lettre} sur ${compte}`);
  return { type: "lettrage", lignes: refs, lettre: null };
}

/** Ouvre l'exercice qui suit le dernier (pour saisir l'année suivante avant de clôturer). */
export function preparerExerciceSuivant(livre: Livre): Operation {
  const dernier = livre.exercices.at(-1)!;
  if (livre.exercices.filter((e) => !e.cloture).length >= 2) refuse("deux exercices sont déjà ouverts : clôture le plus ancien d'abord");
  return { type: "exercice", exercice: exerciceDe(decaler(dernier.fin, { jours: 1 })) };
}

/** Solde (débit - crédit) de chaque compte sur les écritures données. */
export function soldesDe(ecritures: Iterable<Ecriture>): Map<string, number> {
  const s = new Map<string, number>();
  for (const e of ecritures) for (const l of e.lignes) s.set(l.compte, (s.get(l.compte) ?? 0) + l.debit - l.credit);
  return s;
}

/**
 * Clôture : solde les comptes de charges et de produits dans le résultat
 * (120 bénéfice / 129 perte), verrouille l'exercice, puis reporte les comptes
 * de bilan (classes 1 à 5) dans l'exercice suivant (journal AN).
 */
export function preparerCloture(livre: Livre, id: string, auteur: string, maintenant: number): Operation {
  const i = livre.exercices.findIndex((e) => e.id === id);
  const ex = livre.exercices[i] ?? refuse("exercice introuvable");
  if (ex.cloture) refuse(`l'exercice ${id} est déjà clôturé`);
  if (livre.exercices.slice(0, i).some((e) => !e.cloture)) refuse("clôture d'abord les exercices précédents");

  // On travaille sur une copie : les écritures fabriquées s'enchaînent (ids, numéros).
  const brouillon: Livre = structuredClone(livre);
  const ecritures: Ecriture[] = [];
  const passer = (s: Saisie) => {
    const e = preparerEcriture(brouillon, s, auteur, maintenant, true);
    appliquer(brouillon, { type: "ecriture", ecriture: e });
    ecritures.push(e);
  };

  const soldes = soldesDe(brouillon.ecritures.filter((e) => e.exercice === id));
  const gestion = [...soldes].filter(([c, s]) => /^[67]/.test(c) && s !== 0).sort(([a], [b]) => a.localeCompare(b));
  if (gestion.length > 0) {
    const resultat = -gestion.reduce((t, [, s]) => t + s, 0); // produits - charges
    const lignes: Saisie["lignes"] = gestion.map(([compte, s]) => ({ compte, debit: s < 0 ? -s : 0, credit: s > 0 ? s : 0 }));
    if (resultat !== 0) lignes.push({ compte: resultat > 0 ? "120" : "129", debit: resultat < 0 ? -resultat : 0, credit: resultat > 0 ? resultat : 0 });
    // Un résultat nul et un seul compte non soldé est impossible (l'écriture serait déséquilibrée) ; deux lignes au moins sinon.
    if (lignes.length >= 2) passer({ journal: "CL", date: ex.fin, piece: `CL${id}`, libelle: `Détermination du résultat ${id}`, lignes });
  }

  let suivant = brouillon.exercices[i + 1];
  let nouvel: Exercice | undefined;
  if (!suivant) {
    nouvel = exerciceDe(decaler(ex.fin, { jours: 1 }));
    brouillon.exercices.push(nouvel);
    suivant = nouvel;
  }
  const bilan = [...soldesDe(brouillon.ecritures.filter((e) => e.exercice === id))]
    .filter(([c, s]) => /^[1-5]/.test(c) && s !== 0)
    .sort(([a], [b]) => a.localeCompare(b));
  for (let k = 0; k < bilan.length; k += MAX_LIGNES) {
    const lignes = bilan.slice(k, k + MAX_LIGNES).map(([compte, s]) => ({ compte, debit: s > 0 ? s : 0, credit: s < 0 ? -s : 0 }));
    // Les à-nouveaux sont équilibrés au total ; par paquets, on équilibre chaque paquet sur 471 (sauf le dernier, qui solde).
    const t = totaux(lignes);
    if (k + MAX_LIGNES < bilan.length && t.debit !== t.credit) {
      lignes.push({ compte: "471", debit: t.credit > t.debit ? t.credit - t.debit : 0, credit: t.debit > t.credit ? t.debit - t.credit : 0 });
    }
    if (lignes.length >= 2) passer({ journal: "AN", date: suivant.debut, piece: `AN${suivant.id}`, libelle: `À-nouveaux ${suivant.id}`, lignes });
  }
  return { type: "cloture", exercice: id, ecritures, suivant: nouvel };
}

/**
 * Annule une clôture : retire l'écriture de détermination du résultat (CL) et les à-nouveaux
 * qu'elle a reportés dans l'exercice suivant, puis déverrouille l'exercice. Sert à réparer une
 * clôture faite trop tôt (avant la fin de l'exercice, plus rien ne pouvait être saisi à la date du jour).
 */
export function preparerReouverture(livre: Livre, id: string): Operation {
  const i = livre.exercices.findIndex((e) => e.id === id);
  const ex = livre.exercices[i] ?? refuse("exercice introuvable");
  if (!ex.cloture) refuse(`l'exercice ${id} n'est pas clôturé`);
  if (livre.exercices.slice(i + 1).some((e) => e.cloture)) refuse("rouvre d'abord les exercices suivants");
  const suivant = livre.exercices[i + 1];
  const retirees = livre.ecritures
    .filter((e) => (e.journal === "CL" && e.exercice === id) || (suivant && e.journal === "AN" && e.exercice === suivant.id && e.piece === `AN${suivant.id}`))
    .map((e) => e.id);
  return { type: "reouverture", exercice: id, retirees };
}

// ---------------------------------------------------------------- application

export function ligneDe(livre: Livre, r: RefLigne): Ligne | undefined {
  return livre.ecritures.find((e) => e.id === r.ecriture)?.lignes[r.ligne];
}

/** Applique une opération au livre (serveur et clients). */
export function appliquer(livre: Livre, op: Operation): void {
  switch (op.type) {
    case "ecriture": {
      const e = op.ecriture;
      livre.ecritures.push(e);
      livre.seq = Math.max(livre.seq, Number(e.id.slice(1)) || 0);
      if (e.extourneDe) {
        const orig = livre.ecritures.find((x) => x.id === e.extourneDe);
        if (orig) orig.extourneePar = e.id;
        // Extourner une dotation ou une cession l'annule aussi dans le registre des immobilisations.
        for (const im of livre.immobilisations) {
          im.dotations = im.dotations.filter((d) => d.ecriture !== e.extourneDe);
          if (im.cession?.ecriture === e.extourneDe) delete im.cession;
        }
      }
      break;
    }
    case "compte":
      livre.comptes[op.numero] = op.libelle;
      break;
    case "journal":
      livre.journaux[op.code] = op.libelle;
      break;
    case "societe":
      livre.societe = op.nom;
      break;
    case "exercice":
      livre.exercices.push(op.exercice);
      break;
    case "lettrage":
      for (const r of op.lignes) {
        const l = ligneDe(livre, r);
        if (!l) continue;
        if (op.lettre) l.lettre = op.lettre;
        else delete l.lettre;
      }
      if (op.lettre) livre.lettrages++;
      break;
    case "cloture": {
      if (op.suivant) livre.exercices.push(op.suivant);
      for (const e of op.ecritures) appliquer(livre, { type: "ecriture", ecriture: e });
      const ex = livre.exercices.find((e) => e.id === op.exercice);
      if (ex) ex.cloture = true;
      break;
    }
    case "reouverture": {
      const retirees = new Set(op.retirees);
      livre.ecritures = livre.ecritures.filter((e) => !retirees.has(e.id));
      const ex = livre.exercices.find((e) => e.id === op.exercice);
      if (ex) ex.cloture = false;
      break;
    }
    case "immo":
      Object.assign(livre.comptes, op.comptes);
      livre.immobilisations.push(op.immo);
      break;
    case "immo-suppr":
      livre.immobilisations = livre.immobilisations.filter((i) => i.id !== op.id);
      break;
    case "dotations":
      for (const e of op.ecritures) appliquer(livre, { type: "ecriture", ecriture: e });
      for (const l of op.lignes) livre.immobilisations.find((i) => i.id === l.immo)?.dotations.push({ exercice: op.exercice, montant: l.montant, ecriture: l.ecriture });
      break;
    case "cession": {
      appliquer(livre, { type: "ecriture", ecriture: op.ecriture });
      const im = livre.immobilisations.find((i) => i.id === op.immo);
      if (!im) break;
      if (op.dotation !== 0) im.dotations.push({ exercice: op.exercice, montant: op.dotation, ecriture: op.ecriture.id });
      im.cession = { date: op.date, prix: op.prix, ecriture: op.ecriture.id };
      break;
    }
  }
}

/** Contrôle d'intégrité (tests, et bouton « vérifier » du logiciel). Renvoie les anomalies. */
export function verifier(livre: Livre): string[] {
  const pb: string[] = [];
  const ids = new Set<string>();
  const numeros = new Set<string>();
  for (const e of livre.ecritures) {
    if (ids.has(e.id)) pb.push(`id en double : ${e.id}`);
    ids.add(e.id);
    const cle = `${e.exercice}/${e.journal}/${e.numero}`;
    if (numeros.has(cle)) pb.push(`numéro en double : ${cle}`);
    numeros.add(cle);
    const t = totaux(e.lignes);
    if (t.debit !== t.credit) pb.push(`${e.journal}-${e.numero} déséquilibrée`);
    for (const l of e.lignes) if (!livre.comptes[l.compte]) pb.push(`${e.journal}-${e.numero} : compte ${l.compte} inconnu`);
  }
  const lettres = new Map<string, number>();
  for (const e of livre.ecritures) for (const l of e.lignes) if (l.lettre) lettres.set(`${l.compte}/${l.lettre}`, (lettres.get(`${l.compte}/${l.lettre}`) ?? 0) + l.debit - l.credit);
  for (const [k, s] of lettres) if (s !== 0) pb.push(`lettrage ${k} non soldé`);
  for (const im of livre.immobilisations) {
    const amorti = im.anterieur + im.dotations.reduce((t, d) => t + d.montant, 0);
    if (amorti > im.valeur || amorti < 0) pb.push(`${im.libelle} : amortissements (${formatMontant(amorti)}) hors de [0, valeur]`);
  }
  return pb;
}
