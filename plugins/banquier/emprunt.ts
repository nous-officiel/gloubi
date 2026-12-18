/** Calculs du prêt et réglages, partagés par server.ts et client.ts (fonctions pures). */

export const REGLAGES = {
  /** Taux par échéance (3 % : la banque gloubique n'est pas une œuvre de charité). */
  taux: 0.03,
  echeances: 6,
  /** Secondes entre deux échéances. */
  periode: 300,
  /** Secondes de découvert avant que le banquier se déplace. */
  delaiDecouvert: 30,
  /** Secondes qu'il attend une réponse à son offre. */
  attente: 90,
  /** Secondes avant de revenir après un refus. */
  retour: 180,
  /** Secondes que dure la saisie des ordinateurs. */
  dureeSaisie: 240,
  /** Frais (centimes). */
  fraisRejet: 2_000,
  fraisHuissier: 30_000,
  /**
   * Valeur du matériel saisi, et prix pour le racheter : fixe, et la même. La saisie n'efface
   * de la dette que la valeur des ordinateurs, pas toute la dette : autrefois elle effaçait tout
   * le découvert, et les amendes de plusieurs milliers d'euros disparaissaient (le solde
   * remontait toujours à -800 €). Autrefois aussi, le rachat coûtait dette × 1,1 : un onglet
   * ouvert menait la banque à -41 M€ en une nuit.
   */
  prixRachat: 50_000,
  /** Refus avant la saisie. */
  refusMax: 2,
  /** Échéances impayées avant la saisie. */
  impayesMax: 2,
};

export interface Echeance {
  n: number;
  interet: number;
  capital: number;
  total: number;
  /** Capital restant dû après cette échéance. */
  restant: number;
}

/** Montant prêté : le découvert + 1 000 €, arrondi aux 500 € supérieurs. */
export function montantOffre(decouvert: number): number {
  return Math.ceil((Math.max(0, decouvert) + 100_000) / 50_000) * 50_000;
}

/** Tableau d'amortissement à annuités constantes (centimes ; la dernière échéance solde les arrondis). */
export function tableauEmprunt(capital: number, taux = REGLAGES.taux, n = REGLAGES.echeances): Echeance[] {
  const annuite = taux === 0 ? Math.round(capital / n) : Math.round((capital * taux) / (1 - (1 + taux) ** -n));
  const lignes: Echeance[] = [];
  let restant = capital;
  for (let i = 1; i <= n; i++) {
    const interet = Math.round(restant * taux);
    const part = i === n ? restant : Math.min(restant, annuite - interet);
    restant -= part;
    lignes.push({ n: i, interet, capital: part, total: interet + part, restant });
  }
  return lignes;
}

export const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
