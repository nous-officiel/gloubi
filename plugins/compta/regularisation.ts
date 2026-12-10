/**
 * Régularisations : ce qu'un comptable fait pour faire taire un contrôleur (voir `auditer` dans
 * rapports.ts). Chaque code de constat a ses étapes ; chaque étape regarde le livre tel qu'il est
 * (après les précédentes) et prépare une opération, ou rien. Utilisé par l'événement
 * `compta:regulariser` (server.ts), lui-même utilisé par le plugin comptable.
 */
import { preparerDotations } from "./immobilisations.js";
import { ErreurCompta, exercicePour, formatMontant, type Livre, type Operation, preparerCloture, preparerEcriture } from "./livre.js";
import { declarationTva, finMoisPrecedent, saisieLiquidationTva, soldesCumules } from "./rapports.js";

export type Etape = (livre: Livre) => { op: Operation; texte: string } | null;
/**
 * Ce que le comptable sait régulariser, dans cet ordre : TVA, attente et amendes d'abord (dans
 * l'exercice encore ouvert), puis dotations et clôture.
 */
export const REGULARISABLES = ["tva", "attente", "impaye", "dotations", "cloture"] as const;

/** Date d'une écriture « du jour » : aujourd'hui, ou la fin du dernier exercice ouvert s'il n'y en a pas pour aujourd'hui. */
function dateOuverte(livre: Livre, aujourdhui: string): string {
  const ex = exercicePour(livre, aujourdhui);
  if (ex && !ex.cloture) return aujourdhui;
  const ouverts = livre.exercices.filter((e) => !e.cloture && e.fin < aujourdhui);
  return ouverts.at(-1)?.fin ?? aujourdhui;
}

/** Solde des comptes commençant par `prefixe`, comme les voit l'audit. */
const solde = (livre: Livre, prefixe: string, au: string) => {
  let s = 0;
  for (const [c, v] of soldesCumules(livre, au)) if (c.startsWith(prefixe)) s += v;
  return s;
};
const exercicesEchus = (livre: Livre, aujourdhui: string) => livre.exercices.filter((ex) => !ex.cloture && ex.fin < aujourdhui);

/** Les étapes pour régulariser un constat `code`. Liste vide : rien à faire (ou impossible, ex. un découvert). */
export function etapes(code: string, aujourdhui: string, auteur: string, maintenant: number): Etape[] {
  const ecriture = (livre: Livre, s: Parameters<typeof preparerEcriture>[1], texte: string) => ({ op: { type: "ecriture" as const, ecriture: preparerEcriture(livre, s, auteur, maintenant) }, texte });
  const doter: Etape = (livre) => {
    const ex = exercicesEchus(livre, aujourdhui)[0];
    if (!ex) return null;
    try {
      return { op: preparerDotations(livre, ex.id, auteur, maintenant), texte: `Amortissements ${ex.id} dotés` };
    } catch (err) {
      if (err instanceof ErreurCompta) return null; // rien à doter
      throw err;
    }
  };
  switch (code) {
    case "dotations":
      return [doter];
    case "cloture":
      return [
        doter,
        (livre) => {
          const ex = exercicesEchus(livre, aujourdhui)[0];
          return ex ? { op: preparerCloture(livre, ex.id, auteur, maintenant), texte: `Exercice ${ex.id} clôturé` } : null;
        },
      ];
    case "tva":
      return [
        (livre) => {
          const s = saisieLiquidationTva(declarationTva(livre, finMoisPrecedent(aujourdhui)));
          if (!s) return null;
          const texte = `TVA liquidée au ${s.date.split("-").reverse().join("/")}`;
          try {
            return ecriture(livre, s, texte);
          } catch (err) {
            // Fin de mois dans un exercice clôturé : on liquide à la date du jour.
            if (err instanceof ErreurCompta) return ecriture(livre, { ...s, date: dateOuverte(livre, aujourdhui) }, texte);
            throw err;
          }
        },
        (livre) => {
          const du = -solde(livre, "44551", aujourdhui);
          if (du <= 0) return null;
          return ecriture(
            livre,
            { journal: "BQ", date: dateOuverte(livre, aujourdhui), libelle: "Paiement de la TVA", lignes: [{ compte: "44551", debit: du, credit: 0 }, { compte: "512", debit: 0, credit: du }] },
            `TVA payée (${formatMontant(du)} €)`,
          );
        },
      ];
    case "attente":
      return [
        (livre) => {
          const s = solde(livre, "471", aujourdhui);
          if (s === 0) return null;
          // Les sous-comptes (471XXX) aussi : on les solde un par un.
          const detail = [...soldesCumules(livre, aujourdhui)].filter(([c, v]) => c.startsWith("471") && v !== 0);
          const lignes = detail.map(([compte, v]) => ({ compte, debit: v < 0 ? -v : 0, credit: v > 0 ? v : 0 }));
          lignes.push(s > 0 ? { compte: "658", debit: s, credit: 0 } : { compte: "758", debit: 0, credit: -s });
          return ecriture(livre, { journal: "OD", date: dateOuverte(livre, aujourdhui), libelle: "Apurement du compte d'attente (écart non justifié)", lignes }, `Compte d'attente soldé (${formatMontant(Math.abs(s))} € en ${s > 0 ? "charges" : "produits"} divers)`);
        },
      ];
    case "impaye":
      return [
        (livre) => {
          const du = -solde(livre, "447", aujourdhui);
          if (du <= 0) return null;
          return ecriture(
            livre,
            { journal: "BQ", date: dateOuverte(livre, aujourdhui), libelle: "Paiement des amendes fiscales", lignes: [{ compte: "447", debit: du, credit: 0 }, { compte: "512", debit: 0, credit: du }] },
            `Amendes payées (${formatMontant(du)} €)`,
          );
        },
      ];
    default:
      return [];
  }
}
