/**
 * Les affaires : les règles (prix, revenus, entretien) et leur place sur la carte. Partagé par
 * server.ts et client.ts ; fonctions pures, testables sans serveur.
 *
 * Les montants sont en centimes d'euro TTC, comme la compta. Une affaire achetée remplit sa caisse
 * toute seule, au rythme de `parHeure`, jusqu'à `REGLES.caisseHeures` heures de recette ; il faut
 * venir la vider (E) pour que l'argent arrive à la banque. Chacune a son entretien :
 *  - `recharge` : elle ne vend que pendant `REGLES.rechargeMin` minutes après une recharge ;
 *  - `panne` : de temps en temps elle est vandalisée et ne rapporte plus jusqu'à la réparation ;
 *  - `gloubis` : elle consomme des gloubis de la marmite commune, et s'arrête quand il n'y en a plus ;
 *  - `aucun` : rien à faire.
 */

export type Entretien = "recharge" | "panne" | "gloubis" | "aucun";

export interface Affaire {
  cle: string;
  nom: string;
  emoji: string;
  /** Prix d'achat TTC (centimes). */
  prix: number;
  /** Recette TTC par heure de marche (centimes). */
  parHeure: number;
  entretien: Entretien;
  /** Pour `gloubis` : gloubis consommés par heure de marche. */
  gloubisParHeure?: number;
  /** Compte de produit des recettes (706 prestations, 707 ventes de marchandises). */
  compteVente: string;
  /** Sur la Place (coordonnées du monde), et l'angle (rad) vers lequel regarde sa façade. */
  x: number;
  z: number;
  couleur: string;
}

export const AFFAIRES: Affaire[] = [
  { cle: "distributeur", nom: "Distributeur de snacks", emoji: "🍫", prix: 100_000, parHeure: 15_000, entretien: "recharge", compteVente: "707", x: 10, z: -11, couleur: "#d62828" },
  { cle: "cabine", nom: "Cabine téléphonique payante", emoji: "☎️", prix: 400_000, parHeure: 50_000, entretien: "panne", compteVente: "706", x: 14, z: -5, couleur: "#2f4fa8" },
  { cle: "soupe", nom: "Stand de soupe au gloubi", emoji: "🍲", prix: 800_000, parHeure: 100_000, entretien: "gloubis", gloubisParHeure: 36_000, compteVente: "707", x: -11, z: -10, couleur: "#7d5fa8" },
  { cle: "panneau", nom: "Panneau publicitaire géant", emoji: "🪧", prix: 1_500_000, parHeure: 160_000, entretien: "aucun", compteVente: "706", x: -15, z: 4, couleur: "#f4a23c" },
];
export const affaire = (cle: string) => AFFAIRES.find((a) => a.cle === cle);

export const REGLES = {
  /** La caisse se remplit au plus de ce nombre d'heures de recette. */
  caisseHeures: 8,
  /** Minutes de vente après une recharge du distributeur. */
  rechargeMin: 30,
  /** Pannes par heure de marche, en moyenne (la cabine). */
  pannesParHeure: 1,
  /** On ne vide pas une caisse de moins d'1 €. */
  videMin: 100,
  /** Distance (m) pour parler à une affaire (E). */
  portee: 3,
  /** Les biens sont des installations techniques (compte 215), amorties en 5 ans. */
  compteImmo: "215",
  dureeAmort: 5,
  tva: 0.2,
};

/** Ce que le serveur garde d'une affaire. */
export interface EtatAffaire {
  achetee: boolean;
  /** Recette en caisse, TTC (centimes, avec décimales). */
  caisse: number;
  /** `recharge` : secondes de vente qui restent. */
  stock: number;
  /** `panne` : vandalisée ? */
  panne: boolean;
  /** Dernière mise à jour (ms). */
  at: number;
}

export const etatNeuf = (): EtatAffaire => ({ achetee: false, caisse: 0, stock: 0, panne: false, at: 0 });

export function lireEtat(brut: unknown, maintenant: number): EtatAffaire {
  const e = etatNeuf();
  if (!brut || typeof brut !== "object") return e;
  const r = brut as Partial<EtatAffaire>;
  const nb = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  e.achetee = r.achetee === true;
  e.caisse = nb(r.caisse);
  e.stock = nb(r.stock);
  e.panne = r.panne === true;
  e.at = nb(r.at) || maintenant;
  return e;
}

export const caisseMax = (a: Affaire) => a.parHeure * REGLES.caisseHeures;

/**
 * Fait tourner une affaire jusqu'à `maintenant`. Renvoie la recette ajoutée en caisse.
 * `gloubis(n)` : prend n gloubis de la marmite, tout ou rien (vrai si c'est fait).
 * `hasard()` : un nombre dans [0, 1[ (pour les pannes).
 */
export function avancer(
  a: Affaire,
  e: EtatAffaire,
  maintenant: number,
  gloubis: (n: number) => boolean = () => false,
  hasard: () => number = Math.random,
): number {
  let dt = Math.max(0, (maintenant - e.at) / 1000);
  e.at = maintenant;
  if (!e.achetee || dt <= 0) return 0;
  dt = Math.min(dt, REGLES.caisseHeures * 3600);
  let marche = dt;
  if (a.entretien === "recharge") {
    marche = Math.min(dt, e.stock);
    e.stock -= marche;
  } else if (a.entretien === "panne") {
    if (e.panne) marche = 0;
    else {
      // Loi exponentielle : la probabilité de casser pendant dt, et quand.
      const p = 1 - Math.exp((-dt * REGLES.pannesParHeure) / 3600);
      if (hasard() < p) {
        marche = hasard() * dt;
        e.panne = true;
      }
    }
  } else if (a.entretien === "gloubis") {
    // Tout le temps écoulé si la marmite a de quoi, sinon la moitié, le quart… sinon rien.
    const parSeconde = (a.gloubisParHeure ?? 0) / 3600;
    marche = 0;
    for (let part = dt, essais = 0; essais < 8 && parSeconde > 0; part /= 2, essais++) {
      if (gloubis(Math.ceil(parSeconde * part))) {
        marche = part;
        break;
      }
    }
  }
  const avant = e.caisse;
  e.caisse = Math.min(caisseMax(a), e.caisse + (a.parHeure * marche) / 3600);
  return e.caisse - avant;
}

/** Ce qu'on peut sortir de la caisse : des centimes entiers, au moins `videMin`. */
export const aVider = (e: EtatAffaire) => (e.caisse >= REGLES.videMin ? Math.floor(e.caisse) : 0);

/** HT et TVA d'un montant TTC (centimes). */
export function htTva(ttc: number) {
  const ht = Math.round(ttc / (1 + REGLES.tva));
  return { ht, tva: ttc - ht };
}

/** Écriture d'achat comptant : 215 + 44566 / 512. */
export function saisieAchat(a: Affaire, date: string, acheteur: string) {
  const { ht, tva } = htTva(a.prix);
  return {
    journal: "BQ",
    date,
    libelle: `Achat : ${a.nom} (${acheteur})`.slice(0, 120),
    lignes: [
      { compte: REGLES.compteImmo, debit: ht, credit: 0 },
      { compte: "44566", debit: tva, credit: 0 },
      { compte: "512", debit: 0, credit: a.prix },
    ],
  };
}

/** Écriture de recette (caisse vidée) : 512 / 706 ou 707 + 44571. */
export function saisieRecette(a: Affaire, ttc: number, date: string, qui: string) {
  const { ht, tva } = htTva(ttc);
  return {
    journal: "VE",
    date,
    libelle: `Recette : ${a.nom} (caisse vidée par ${qui})`.slice(0, 120),
    lignes: [
      { compte: "512", debit: ttc, credit: 0 },
      { compte: a.compteVente, debit: 0, credit: ht },
      { compte: "44571", debit: 0, credit: tva },
    ],
  };
}

/** « 1 234,56 € » */
export const eur = (centimes: number) => `${(centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** « 1 500 € » (euros ronds) */
export const eurRond = (centimes: number) => `${Math.round(centimes / 100).toLocaleString("fr-FR")} €`;
