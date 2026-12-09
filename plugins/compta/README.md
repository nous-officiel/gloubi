# compta : GloubiCompta 3000

Un vrai logiciel de comptabilité, partagé par tous les joueurs, sur les écrans du service compta
(les trois bureaux au fond de l'arène, en z = 9). Approche-toi d'un écran : **E** ouvre le logiciel,
**Échap** le ferme. Les écrans 3D affichent en direct la trésorerie, le résultat et la dernière écriture.

## Ce qu'il sait faire

- **Partie double** : écritures équilibrées, montants en centimes entiers, numérotation continue par journal.
- **Plan comptable général** (extrait du PCG) + comptes à toi, dont les comptes de tiers (`411DUPONT`, `401ACME`).
- **Journaux** AC, VE, BQ, CA, OD (+ les tiens) ; AN et CL sont réservés au logiciel.
- **Saisie assistée** : facture de vente ou d'achat avec TVA (20 / 10 / 5,5 / 2,1 / 0 %), encaissement, paiement.
- **Inaltérabilité** : une écriture validée ne se modifie pas, elle s'**extourne**.
- **Lettrage** des comptes de tiers (facture ↔ règlement), délettrage.
- **États** : tableau de bord, journaux, grand livre, balance, bilan, compte de résultat, soldes intermédiaires de gestion.
- **TVA** : déclaration et écriture de liquidation vers 44551 / 44567.
- **Immobilisations** : registre des biens, plans d'amortissement linéaire (prorata au jour, 30/360) ou
  dégressif (coefficients 1,25 / 1,75 / 2,25, prorata au mois, bascule en linéaire), dotations de
  l'exercice en un clic (6811 / 28…), cession ou mise au rebut (dotation complémentaire, VNC en 675,
  prix en 462 / 775). Extourner une dotation ou une cession la retire aussi du registre.
- **Exercices** : ouverture de l'exercice suivant, **clôture** (résultat en 120 / 129, à-nouveaux reportés).
- **Exports** : FEC (format de l'administration fiscale) et balance CSV.

## Architecture

| Fichier | Rôle |
|---|---|
| `livre.ts` | le moteur : types, contrôles, opérations (`preparer…` puis `appliquer`) |
| `immobilisations.ts` | plans d'amortissement, dotations, cessions, tableau des immobilisations |
| `rapports.ts` | les états calculés (balance, bilan, TVA, FEC…) et les modèles de saisie |
| `pcg.ts` | plan comptable et journaux de départ |
| `server.ts` | détient le livre (dans `ctx.store`), valide les commandes, diffuse les opérations |
| `client.ts` | copie locale du livre, écrans 3D, touche E |
| `app.ts`, `style.ts` | l'interface du logiciel (DOM pur) |

Le serveur décide : chaque commande devient une `Operation`, appliquée puis sauvegardée, et diffusée
avec un numéro de révision. Chaque client rejoue les opérations dans l'ordre et redemande le livre
complet s'il en a raté une.

## Pour les autres plugins

```ts
// Poser un ordinateur n'importe où (l'écran s'affiche sur la face -z locale) :
const id = ctx.world.create();
ctx.component("transform")!.add(id, { x: 10, y: 1.5, z: 0 });
ctx.component("shape")?.add(id, { kind: "box", sx: 1.4, sy: 0.85, sz: 0.08, color: "#1b1b1b" });
ctx.component("ordinateur")?.add(id, { logiciel: "compta" });

// Passer une écriture depuis ton plugin (une boutique, un salaire, une amende…) :
const d = { saisie: { journal: "VE", date: "2026-06-01", libelle: "Vente de chapeaux",
  lignes: [{ compte: "530", debit: 1500, credit: 0 }, { compte: "707", debit: 0, credit: 1500 }] }, auteur: "boutique" };
ctx.emit("compta:enregistrer", d);   // d.resultat : { ok: true, id } ou { ok: false, erreur }

// Créer des comptes de tiers au passage (seulement s'ils n'existent pas, et seulement si l'écriture passe) :
ctx.emit("compta:enregistrer", { saisie, comptes: { "411DURAND": "Abonné M. Durand" } });

// Demander ce qui cloche dans la compta (TVA non liquidée, compte d'attente, exercice non clôturé…) :
const audit = { constats: [] }; ctx.emit("compta:audit", audit);   // [{ code, message, montant? }]

// Lire des soldes (débit − crédit ; un tiers créditeur = on lui doit de l'argent) :
const s = { comptes: ["421DUPONT"], soldes: {} }; ctx.emit("compta:soldes", s);   // s.soldes["421DUPONT"] = -1200

// Réagir à chaque écriture validée :
ctx.on("compta:ecriture", ({ ecriture }) => { /* … */ });
```

Déjà branchés : `controleur-fiscal` (audit et amendes), `facturation-standard` (les appels du standard
téléphonique facturés aux abonnés), `salaires` (la paie des joueurs, qui font grève si on ne les paie pas) et `banquier` (prêts, échéances,
et saisie des ordinateurs : un `ordinateur` au logiciel `"saisi"` s'affiche en rouge et, quand tous le sont,
les joueurs ne peuvent plus rien saisir ; les écritures automatiques des plugins, elles, passent toujours).

Montants en **centimes**. Le composant `ordinateur` et les événements `compta:*` sont déclarés dans `types.ts`, donc typés pour tous les plugins.
