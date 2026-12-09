/**
 * Immobilisations et amortissements (règles françaises usuelles) :
 *  - linéaire : annuité = valeur / durée, prorata temporis en jours (année de 360 jours, mois de 30) ;
 *  - dégressif : taux linéaire × coefficient fiscal (1,25 / 1,75 / 2,25), prorata en mois
 *    dès le mois de mise en service, bascule en linéaire quand c'est plus favorable ;
 *  - dotations : chaque exercice, on dote l'écart entre l'amortissement théorique cumulé
 *    à la clôture et ce qui a déjà été doté (un oubli se rattrape donc tout seul) ;
 *  - cession : dotation complémentaire jusqu'à la date de sortie, sortie de l'actif
 *    (VNC en 675) et prix de cession (462 / 775).
 */
import {
  appliquer,
  dateValide,
  ErreurCompta,
  type Ecriture,
  exercicePour,
  type Immobilisation,
  type Livre,
  MAX_LIGNES,
  MAX_MONTANT,
  type Operation,
  preparerEcriture,
  type Saisie,
} from "./livre.js";

const refuse = (message: string): never => {
  throw new ErreurCompta(message);
};

export const COMPTE_DOTATION = "6811";
export const DUREE_MAX = 50;

// ---------------------------------------------------------------- dates

const lire = (d: string) => d.split("-").map(Number) as [number, number, number];

/** Jours entre `a` (inclus) et `b` (exclu), convention 30/360. */
export function jours360(a: string, b: string): number {
  const [y1, m1, j1] = lire(a);
  const [y2, m2, j2] = lire(b);
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(j2, 30) - Math.min(j1, 30));
}

function decaler(d: string, { jours = 0, ans = 0 }: { jours?: number; ans?: number }): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCFullYear(t.getUTCFullYear() + ans);
  t.setUTCDate(t.getUTCDate() + jours);
  return t.toISOString().slice(0, 10);
}
const lendemain = (d: string) => decaler(d, { jours: 1 });

/** Coefficient fiscal du dégressif selon la durée. */
export function coefficientDegressif(duree: number): number {
  return duree <= 4 ? 1.25 : duree <= 6 ? 1.75 : 2.25;
}

/** Comptes qui s'amortissent : 20x (sauf fonds commercial 207) et 21x (sauf terrains 211). */
export function amortissable(compte: string): boolean {
  return /^2(0[1-689]|1[2-9])/.test(compte);
}

/** 2183 → 28183, 205 → 2805, 2154 → 28154. */
export function compteAmortissement(compte: string): string {
  return `28${compte.slice(1)}`;
}

// ---------------------------------------------------------------- plan

export interface LignePlan {
  debut: string;
  /** inclus */
  fin: string;
  dotation: number;
  cumul: number;
  vnc: number;
}

/**
 * Plan d'amortissement théorique, découpé selon les exercices (de 12 mois,
 * alignés sur `ancre`, en pratique le début du premier exercice du livre).
 */
export function planAmortissement(im: Pick<Immobilisation, "valeur" | "duree" | "mode" | "miseEnService">, ancre: string): LignePlan[] {
  // Exercice qui contient la mise en service.
  let debut = ancre;
  while (debut > im.miseEnService) debut = decaler(debut, { ans: -1 });
  while (decaler(debut, { ans: 1 }) <= im.miseEnService) debut = decaler(debut, { ans: 1 });

  const lignes: LignePlan[] = [];
  let cumul = 0;
  const pousser = (d: string, dotation: number) => {
    const fin = decaler(decaler(d, { ans: 1 }), { jours: -1 });
    cumul += dotation;
    lignes.push({ debut: d, fin, dotation, cumul, vnc: im.valeur - cumul });
  };

  if (im.mode === "lineaire") {
    // Cumul théorique à une date = valeur × (temps écoulé / durée), plafonné.
    const cumulAu = (finExclue: string) => Math.min(im.valeur, Math.round((im.valeur * jours360(im.miseEnService, finExclue)) / (360 * im.duree)));
    for (let d = debut; cumul < im.valeur && lignes.length <= DUREE_MAX + 1; d = decaler(d, { ans: 1 })) {
      pousser(d, cumulAu(decaler(d, { ans: 1 })) - cumul);
    }
    return lignes;
  }

  // Dégressif : prorata en mois, du premier jour du mois de mise en service.
  const [y, m] = lire(im.miseEnService);
  const [yf, mf] = lire(decaler(debut, { ans: 1 }));
  const prorata = ((yf - y) * 12 + (mf - m)) / 12;
  const taux = coefficientDegressif(im.duree) / im.duree;
  for (let k = 1, d = debut; k <= im.duree; k++, d = decaler(d, { ans: 1 })) {
    const vnc = im.valeur - cumul;
    const restantes = im.duree - k + 1;
    const p = k === 1 ? prorata : 1;
    const dotation = restantes === 1 ? vnc : Math.min(vnc, Math.round(Math.max(vnc * taux, vnc / restantes) * p));
    pousser(d, dotation);
  }
  return lignes;
}

/** Amortissement théorique cumulé au soir du jour `date` (prorata en jours dans l'exercice en cours). */
export function amortissementTheorique(im: Immobilisation, ancre: string, date: string): number {
  if (date < im.miseEnService) return 0;
  const plan = planAmortissement(im, ancre);
  const l = plan.find((x) => x.debut <= date && date <= x.fin);
  if (!l) return im.valeur;
  const depart = l.debut > im.miseEnService ? l.debut : im.miseEnService;
  const fraction = jours360(depart, lendemain(date)) / Math.max(1, jours360(depart, lendemain(l.fin)));
  return l.cumul - l.dotation + Math.round(l.dotation * Math.min(1, fraction));
}

/** Amortissements déjà comptabilisés (antérieurs + dotations passées). */
export function dejaAmorti(im: Immobilisation, avantExercice?: string): number {
  return im.anterieur + im.dotations.filter((d) => !avantExercice || d.exercice < avantExercice).reduce((t, d) => t + d.montant, 0);
}

const ancreDe = (livre: Livre) => livre.exercices[0]!.debut;

// ---------------------------------------------------------------- opérations

export interface NouvelleImmo {
  libelle: string;
  compte: string;
  miseEnService: string;
  valeur: number;
  duree: number;
  mode: "lineaire" | "degressif";
  anterieur?: number;
}

export function preparerImmobilisation(livre: Livre, n: NouvelleImmo): Operation {
  const libelle = n.libelle.trim().slice(0, 80);
  const compte = n.compte.trim().toUpperCase();
  if (!libelle) refuse("le libellé du bien est obligatoire");
  if (!livre.comptes[compte]) refuse(`le compte ${compte || "(vide)"} n'existe pas`);
  if (!amortissable(compte)) refuse(`le compte ${compte} ne s'amortit pas (choisis un compte 20x ou 21x, hors 207 et 211)`);
  if (!dateValide(n.miseEnService)) refuse("date de mise en service invalide");
  if (!Number.isSafeInteger(n.valeur) || n.valeur <= 0 || n.valeur > MAX_MONTANT) refuse("valeur d'origine invalide");
  if (!Number.isInteger(n.duree) || n.duree < 1 || n.duree > DUREE_MAX) refuse(`durée : de 1 à ${DUREE_MAX} ans`);
  if (n.mode === "degressif" && n.duree < 3) refuse("le dégressif demande une durée d'au moins 3 ans");
  const anterieur = n.anterieur ?? 0;
  if (!Number.isSafeInteger(anterieur) || anterieur < 0 || anterieur > n.valeur) refuse("amortissements antérieurs : entre 0 et la valeur d'origine");
  const compteAmort = compteAmortissement(compte);
  const comptes: Record<string, string> = {};
  if (!livre.comptes[compteAmort]) comptes[compteAmort] = `Amortissements : ${livre.comptes[compte]!.toLowerCase()}`.slice(0, 80);
  const max = Math.max(0, ...livre.immobilisations.map((i) => Number(i.id.slice(1)) || 0));
  return {
    type: "immo",
    comptes,
    immo: { id: `I${max + 1}`, libelle, compte, compteAmort, miseEnService: n.miseEnService, valeur: n.valeur, duree: n.duree, mode: n.mode, anterieur, dotations: [] },
  };
}

export function preparerSuppressionImmo(livre: Livre, id: string): Operation {
  const im = livre.immobilisations.find((i) => i.id === id) ?? refuse("immobilisation introuvable");
  if (im.dotations.length > 0 || im.cession) refuse("ce bien a déjà des écritures (dotations ou cession) : extourne-les d'abord, ou cède-le");
  return { type: "immo-suppr", id };
}

/** Dotation théorique de l'exercice pour un bien (0 s'il n'y a rien à doter). */
export function dotationAPasser(livre: Livre, im: Immobilisation, exercice: string): number {
  const ex = livre.exercices.find((e) => e.id === exercice);
  if (!ex || im.cession || im.miseEnService > ex.fin) return 0;
  return Math.max(0, amortissementTheorique(im, ancreDe(livre), ex.fin) - dejaAmorti(im));
}

/** Écritures de dotation de l'exercice (6811 au débit, 28… au crédit), datées de la clôture. */
export function preparerDotations(livre: Livre, exercice: string, auteur: string, maintenant: number): Operation {
  const ex = livre.exercices.find((e) => e.id === exercice) ?? refuse("exercice introuvable");
  if (ex.cloture) refuse(`l'exercice ${exercice} est clôturé`);
  const aDoter = livre.immobilisations.map((im) => ({ im, montant: dotationAPasser(livre, im, exercice) })).filter((x) => x.montant > 0);
  if (aDoter.length === 0) refuse(`aucune dotation à passer sur ${exercice}`);

  const brouillon: Livre = structuredClone(livre);
  const ecritures: Ecriture[] = [];
  const lignes: Array<{ immo: string; montant: number; ecriture: string }> = [];
  for (let k = 0; k < aDoter.length; k += MAX_LIGNES - 1) {
    const paquet = aDoter.slice(k, k + MAX_LIGNES - 1);
    const total = paquet.reduce((t, x) => t + x.montant, 0);
    const e = preparerEcriture(
      brouillon,
      {
        journal: "OD",
        date: ex.fin,
        piece: `DOT${exercice}`,
        libelle: `Dotations aux amortissements ${exercice}`,
        lignes: [
          { compte: COMPTE_DOTATION, debit: total, credit: 0 },
          ...paquet.map((x) => ({ compte: x.im.compteAmort, debit: 0, credit: x.montant, libelle: x.im.libelle.slice(0, 80) })),
        ],
      },
      auteur,
      maintenant,
    );
    appliquer(brouillon, { type: "ecriture", ecriture: e });
    ecritures.push(e);
    for (const x of paquet) lignes.push({ immo: x.im.id, montant: x.montant, ecriture: e.id });
  }
  return { type: "dotations", exercice, ecritures, lignes };
}

/** Cession (prix > 0) ou mise au rebut (prix = 0) d'un bien. `prix` HT, en centimes. */
export function preparerCession(livre: Livre, id: string, date: string, prix: number, auteur: string, maintenant: number): Operation {
  const im = livre.immobilisations.find((i) => i.id === id) ?? refuse("immobilisation introuvable");
  if (im.cession) refuse("ce bien est déjà sorti de l'actif");
  if (!dateValide(date)) refuse("date de cession invalide");
  if (date < im.miseEnService) refuse("la cession ne peut précéder la mise en service");
  if (!Number.isSafeInteger(prix) || prix < 0 || prix > MAX_MONTANT) refuse("prix de cession invalide");
  const ex = exercicePour(livre, date) ?? refuse(`aucun exercice ne couvre le ${date}`);
  if (ex.cloture) refuse(`l'exercice ${ex.id} est clôturé`);

  const deja = dejaAmorti(im);
  const complement = amortissementTheorique(im, ancreDe(livre), date) - deja;
  const cumul = deja + complement;
  const vnc = im.valeur - cumul;
  const lignes: Saisie["lignes"] = [];
  if (complement > 0) lignes.push({ compte: COMPTE_DOTATION, debit: complement, credit: 0, libelle: "Dotation complémentaire" }, { compte: im.compteAmort, debit: 0, credit: complement, libelle: "Dotation complémentaire" });
  if (complement < 0) lignes.push({ compte: im.compteAmort, debit: -complement, credit: 0, libelle: "Ajustement de dotation" }, { compte: COMPTE_DOTATION, debit: 0, credit: -complement, libelle: "Ajustement de dotation" });
  if (cumul > 0) lignes.push({ compte: im.compteAmort, debit: cumul, credit: 0, libelle: "Annulation des amortissements" });
  if (vnc > 0) lignes.push({ compte: "675", debit: vnc, credit: 0, libelle: "Valeur nette comptable" });
  lignes.push({ compte: im.compte, debit: 0, credit: im.valeur, libelle: "Sortie de l'actif" });
  if (prix > 0) lignes.push({ compte: "462", debit: prix, credit: 0, libelle: "Prix de cession" }, { compte: "775", debit: 0, credit: prix, libelle: "Prix de cession" });

  const ecriture = preparerEcriture(
    livre,
    { journal: "OD", date, piece: `CES${im.id}`, libelle: `${prix > 0 ? "Cession" : "Mise au rebut"} : ${im.libelle}`.slice(0, 120), lignes },
    auteur,
    maintenant,
  );
  return { type: "cession", immo: im.id, date, prix, ecriture, exercice: ex.id, dotation: complement };
}

// ---------------------------------------------------------------- tableau des immobilisations

export interface LigneTableau {
  im: Immobilisation;
  /** Amortissements à l'ouverture de l'exercice (antérieurs + dotations des exercices précédents). */
  debut: number;
  /** Dotations de l'exercice déjà passées. */
  dotationPassee: number;
  /** Dotation restant à passer sur l'exercice. */
  aPasser: number;
  /** Amortissements en fin d'exercice, dotation à passer comprise. */
  fin: number;
  vnc: number;
  etat: "en service" | "amorti" | "cédé";
}

/** Le registre des immobilisations, vu depuis un exercice. Les biens cédés avant l'exercice ou mis en service après sont ignorés. */
export function tableauImmobilisations(livre: Livre, exercice: string): LigneTableau[] {
  const ex = livre.exercices.find((e) => e.id === exercice);
  if (!ex) return [];
  return livre.immobilisations
    .filter((im) => im.miseEnService <= ex.fin && (!im.cession || im.cession.date >= ex.debut))
    .map((im) => {
      const debut = dejaAmorti(im, exercice);
      const dotationPassee = im.dotations.filter((d) => d.exercice === exercice).reduce((t, d) => t + d.montant, 0);
      const aPasser = dotationAPasser(livre, im, exercice);
      const fin = debut + dotationPassee + aPasser;
      const cede = !!im.cession && im.cession.date <= ex.fin;
      return { im, debut, dotationPassee, aPasser, fin, vnc: im.valeur - fin, etat: cede ? "cédé" : fin >= im.valeur ? "amorti" : "en service" };
    });
}

/** Le plan d'un bien, avec l'ancre du livre. */
export function planDe(livre: Livre, im: Immobilisation): LignePlan[] {
  return planAmortissement(im, ancreDe(livre));
}
