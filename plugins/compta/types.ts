import type { NouvelleImmo } from "./immobilisations.js";
import type { Ecriture, Saisie } from "./livre.js";
import type { Constat } from "./rapports.js";

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Un écran d'ordinateur : s'en approcher et appuyer sur E ouvre le logiciel.
     * N'importe quel plugin peut en poser un (entité avec `transform`, idéalement une `shape`) :
     *   ctx.component("ordinateur")?.add(id, { logiciel: "compta" });
     * L'écran s'affiche sur la face -z locale de l'entité ; `sx`/`sy` de sa `shape` donnent sa taille.
     */
    ordinateur: { logiciel: string };
  }
  interface GameEvents {
    /** Serveur : une écriture vient d'être validée (saisie, extourne, clôture…). */
    "compta:ecriture": { ecriture: Ecriture };
    /**
     * Serveur : demande à la compta ce qui cloche (TVA non liquidée, compte d'attente, exercice
     * non clôturé…). Après `emit`, `constats` est rempli. Utilisé par le contrôleur fiscal.
     *   const d = { constats: [] }; ctx.emit("compta:audit", d);
     */
    "compta:audit": { constats: Constat[] };
    /**
     * Serveur : demande à la compta d'enregistrer une écriture (ex. une boutique qui vend
     * quelque chose). Après `emit`, `resultat` dit si c'est passé :
     *   const d = { saisie, auteur: "boutique" }; ctx.emit("compta:enregistrer", d);
     *   if (d.resultat?.ok) …
     * `comptes` : comptes à créer s'ils n'existent pas encore (ex. { "411DURAND": "Client Durand" }).
     */
    /**
     * Serveur : lit des soldes (débit − crédit, en centimes, tous exercices confondus, hors à-nouveaux).
     * Un compte de tiers créditeur (ex. 421DUPONT à −1200) signifie qu'on lui doit 12 €.
     *   const d = { comptes: ["421DUPONT"], soldes: {} }; ctx.emit("compta:soldes", d);
     */
    "compta:soldes": { comptes: string[]; soldes: Record<string, number> };
    /**
     * Serveur : régularise un constat de l'audit (`code` : dotations | cloture | tva | attente | impaye),
     * en passant les écritures qu'un comptable passerait (liquidation et paiement de la TVA,
     * apurement du 471, paiement des amendes du 447, dotations, clôture). Après `emit`, `resultat.faits`
     * décrit ce qui a été fait (vide : rien à faire, ou un code qu'on ne sait pas régulariser).
     *   const d = { code: "tva", auteur: "Cabinet Dupont" }; ctx.emit("compta:regulariser", d);
     */
    "compta:regulariser": { code: string; auteur?: string; resultat?: { ok: boolean; faits: string[]; erreur?: string } };
    /**
     * Serveur : inscrit un bien au registre des immobilisations (comme l'écran « Immobilisations »),
     * pour qu'il soit amorti à chaque clôture. L'écriture d'achat (2… / 512) reste à passer avec
     * `compta:enregistrer`. Après `emit`, `resultat` dit si c'est fait (et l'id du bien).
     *   const d = { immo: { libelle: "Distributeur", compte: "215", miseEnService: "2026-12-17", valeur: 83_333, duree: 5, mode: "lineaire" } };
     *   ctx.emit("compta:immobiliser", d);
     */
    "compta:immobiliser": { immo: NouvelleImmo; auteur?: string; resultat?: { ok: true; id: string } | { ok: false; erreur: string } };
    "compta:enregistrer": { saisie: Saisie; auteur?: string; comptes?: Record<string, string>; resultat?: { ok: true; id: string } | { ok: false; erreur: string } };
  }
}
export {};
