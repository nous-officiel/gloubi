/**
 * Pont entre le standard téléphonique et la compta (aucun des deux n'est modifié
 * pour ça : on écoute `standard:patched` / `standard:perdu` et on émet
 * `compta:enregistrer`).
 *  - appel bien patché : facture de vente à l'abonné (411NOM / 706 / 44571),
 *    puis règlement par chèque quelque temps après (512 / 411NOM)… sauf pour
 *    les mauvais payeurs, qui laissent une créance à relancer ;
 *  - appel perdu : la ligne a été payée pour rien aux PTT (626 / 44566 / 401PTT).
 * Les chèques en attente vivent en mémoire : un redémarrage du serveur les perd
 * (et laisse donc des créances, comme dans la vraie vie).
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";

export const COMPTE_PTT = "401PTT";
export const COUT_LIGNE = 80; // HT, en centimes
export const REGLAGES = { mauvaisPayeurs: 0.2, delaiCheque: [30, 120] as [number, number], hasard: Math.random };

/** « Mme Lefèvre » → 411LEFEVRE */
export function compteClient(abonne: string): string {
  const nom = abonne
    .replace(/^(M\.|Mme|Mlle)\s+/i, "")
    .normalize("NFD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12);
  return `411${nom || "ABONNE"}`;
}

/** Tarif HT d'une communication, selon la ville (stable : même ville, même prix). De 1,50 € à 6,00 €. */
export function tarif(ville: string): number {
  let h = 0;
  for (const c of ville) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 150 + (h % 46) * 10;
}

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

export default function setup(ctx: ServerContext) {
  const cheques: Array<{ le: number; compte: string; abonne: string; montant: number }> = [];
  let horloge = 0;
  let erreurSignalee = false;

  const enregistrer = (d: GameEvents["compta:enregistrer"]) => {
    ctx.emit("compta:enregistrer", d);
    if (d.resultat && !d.resultat.ok && !erreurSignalee) {
      erreurSignalee = true; // une fois suffit (ex. exercice clôturé ou pas encore ouvert)
      ctx.log(`écriture refusée par la compta : ${d.resultat.erreur}`);
    }
    return d.resultat?.ok === true;
  };

  ctx.on("standard:patched", ({ id, caller, city, dest }) => {
    const compte = compteClient(caller);
    const ht = tarif(city);
    const tva = Math.round(ht * 0.2);
    const standardiste = ctx.component("player")?.get(id)?.name ?? "?";
    const ok = enregistrer({
      saisie: {
        journal: "VE",
        date: aujourdhui(),
        libelle: `Communication ${city} → ${dest} (standardiste ${standardiste})`.slice(0, 120),
        lignes: [
          { compte, debit: ht + tva, credit: 0 },
          { compte: "706", debit: 0, credit: ht },
          { compte: "44571", debit: 0, credit: tva },
        ],
      },
      comptes: { [compte]: `Abonné ${caller} (${city})`.slice(0, 80) },
      auteur: "Standard téléphonique",
    });
    if (!ok) return;
    const mauvais = REGLAGES.hasard() < REGLAGES.mauvaisPayeurs;
    if (!mauvais) {
      const [min, max] = REGLAGES.delaiCheque;
      cheques.push({ le: horloge + min + REGLAGES.hasard() * (max - min), compte, abonne: caller, montant: ht + tva });
    }
    ctx.broadcast("note", { texte: `🧾 Facture à ${caller} : ${euros(ht + tva)} TTC${mauvais ? " (il a l'air de ne pas vouloir payer…)" : ""}` });
  });

  ctx.on("standard:perdu", ({ caller, raison }) => {
    const tva = Math.round(COUT_LIGNE * 0.2);
    const ok = enregistrer({
      saisie: {
        journal: "AC",
        date: aujourdhui(),
        libelle: `Ligne perdue : ${caller} (${raison === "impatience" ? "a raccroché" : "mauvais poste"})`.slice(0, 120),
        lignes: [
          { compte: "626", debit: COUT_LIGNE, credit: 0 },
          { compte: "44566", debit: tva, credit: 0 },
          { compte: COMPTE_PTT, debit: 0, credit: COUT_LIGNE + tva },
        ],
      },
      comptes: { [COMPTE_PTT]: "PTT (Postes, télégraphes et téléphones)" },
      auteur: "Standard téléphonique",
    });
    if (ok) ctx.broadcast("note", { texte: `📉 Appel perdu : ${euros(COUT_LIGNE + tva)} de ligne pour rien aux PTT.` });
  });

  ctx.on("tick", ({ dt }) => {
    horloge += dt;
    for (let i = cheques.length - 1; i >= 0; i--) {
      const c = cheques[i]!;
      if (c.le > horloge) continue;
      cheques.splice(i, 1);
      const ok = enregistrer({
        saisie: {
          journal: "BQ",
          date: aujourdhui(),
          libelle: `Chèque de ${c.abonne}`.slice(0, 120),
          lignes: [
            { compte: "512", debit: c.montant, credit: 0 },
            { compte: c.compte, debit: 0, credit: c.montant },
          ],
        },
        auteur: "Standard téléphonique",
      });
      if (ok) ctx.broadcast("note", { texte: `💶 ${c.abonne} règle sa communication par chèque (${euros(c.montant)}).` });
    }
  });
}
