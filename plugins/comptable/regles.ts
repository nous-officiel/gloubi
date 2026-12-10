/**
 * Le cabinet comptable : réglages, honoraires et répliques. Pur (testé dans comptable.test.ts).
 * Montants en centimes, comme la compta.
 */
export const REGLAGES = {
  /** Il faut au moins ça au compte 512 pour embaucher. */
  seuil: 200_000,
  /** Honoraires HT, facturés à l'embauche puis à chaque période. */
  honoraires: 25_000,
  /** Secondes entre deux factures. */
  periode: 300,
  /** Secondes entre deux passages sur les comptes. */
  passage: 45,
  /** Factures impayées d'affilée avant la démission. */
  impayesMax: 2,
  /** Secondes entre deux rappels « vous pourriez embaucher un comptable ». */
  rappel: 600,
};
export const TVA = 0.2;
export const NOM = "Gisèle Bilan";
export const CABINET_NOM = "Cabinet Bilan & Associés";

/** Ce qu'elle sait régulariser, dans l'ordre (codes de l'audit de la compta, voir `compta:regulariser`). */
export const TACHES = ["tva", "attente", "impaye", "dotations", "cloture"] as const;

/** Le kiosque du cabinet, à gauche des bureaux de la compta ; son poste de travail, devant l'écran de gauche. */
export const CABINET = { x: -9, z: 11.5 };
export const PORTEE = 2.6;
export const POSTE = { x: -4, z: 7.85 };

export interface Ligne {
  compte: string;
  debit: number;
  credit: number;
  libelle?: string;
}
/** Facture d'honoraires, payée comptant : 622 + 44566 / 512. */
export function ecritureHonoraires(n: number, ht = REGLAGES.honoraires) {
  const tva = Math.round(ht * TVA);
  return {
    journal: "AC",
    piece: `HON-${n}`,
    libelle: `Honoraires ${CABINET_NOM} (facture n°${n})`,
    lignes: [
      { compte: "622", debit: ht, credit: 0, libelle: "Honoraires comptables" },
      { compte: "44566", debit: tva, credit: 0 },
      { compte: "512", debit: 0, credit: ht + tva },
    ] satisfies Ligne[],
  };
}
export const ttc = (ht = REGLAGES.honoraires) => ht + Math.round(ht * TVA);

export const euros = (c: number) => `${(c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

export const REPLIQUES = {
  arrivee: ["Bonjour ! Gisèle Bilan, expert-comptable. Où sont les pièces ?", "Montrez-moi ce grand livre… Oh là là.", "Ne touchez plus à rien, je m'en occupe."],
  rien: ["Tout est en ordre. Je bois mon café.", "Rien à signaler. C'est reposant.", "Le 471 est vide. Ça me fait plaisir.", "Je relis le lettrage, par principe."],
  travail: ["Et hop, régularisé.", "Ça, c'est fait.", "Voilà qui calmera l'inspectrice.", "Je passe l'écriture… validée."],
  decouvert: ["Votre banque est à découvert. Je compte, je ne fais pas de miracles.", "Un découvert, encore ? Je préviens, le banquier n'est pas loin."],
  saisi: ["Les ordinateurs sont saisis : je ne peux rien saisir, moi non plus.", "Sans ordinateur, je fais la compta sur un coin de nappe ?"],
  impaye: ["Ma facture n'est pas réglée. Je travaille gratuitement, maintenant ?", "Petit rappel : les honoraires, ça se paie."],
  depart: ["Bon courage avec la TVA !", "Je laisse ma carte. Vous me rappellerez.", "Gardez les pièces justificatives. Toutes."],
  demission: ["Deux factures impayées : je démissionne. Débrouillez-vous !"],
};
export const auHasard = <T>(l: readonly T[], r = Math.random) => l[Math.floor(r() * l.length) % l.length]!;
