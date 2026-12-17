/**
 * GloubiCompta, côté serveur : il détient LE livre comptable (persisté), valide
 * chaque commande des joueurs, puis diffuse l'opération à tous les clients, qui
 * la rejouent. Il pose aussi quelques postes de travail dans l'arène.
 */
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import {
  appliquer,
  ErreurCompta,
  type Livre,
  MAX_LIGNES,
  MAX_MONTANT,
  normaliser,
  nouveauLivre,
  type Operation,
  preparerCloture,
  preparerCompte,
  preparerDelettrage,
  preparerEcriture,
  preparerExerciceSuivant,
  preparerExtourne,
  preparerJournal,
  preparerLettrage,
  preparerReouverture,
} from "./livre.js";
import { DUREE_MAX, preparerCession, preparerDotations, preparerImmobilisation, preparerSuppressionImmo } from "./immobilisations.js";
import { auditer } from "./rapports.js";
import { etapes } from "./regularisation.js";
import type {} from "../progression/types.js";
import "./types.js";

const aujourdhui = () => new Date().toISOString().slice(0, 10);

const Texte = (max: number) => z.string().max(max);
const Montant = z.number().int().min(0).max(MAX_MONTANT);
export const SaisieSchema = z.object({
  journal: Texte(4),
  date: Texte(10),
  piece: Texte(30).optional(),
  libelle: Texte(120),
  lignes: z.array(z.object({ compte: Texte(20), debit: Montant, credit: Montant, libelle: Texte(80).optional() })).max(MAX_LIGNES),
});
/** Chaque commande porte un numéro de demande, rappelé dans la réponse. */
const Demande = { demande: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional() };

/** Réponse à une commande, envoyée au seul joueur qui l'a passée. */
export interface Reponse {
  demande?: number;
  ok: boolean;
  message: string;
}

/** Postes de travail posés au démarrage : [x, z] du bureau. Les écrans regardent vers -z (le centre, et la caméra). */
const POSTES: Array<[number, number]> = [
  [-4, 9],
  [0, 9],
  [4, 9],
];

export default function setup(ctx: ServerContext) {
  const ordinateurs = ctx.defineComponent("ordinateur", { logiciel: { type: "string", default: "compta" } });
  const livre: Livre = normaliser(ctx.store.get<Livre>("livre") ?? nouveauLivre(aujourdhui()));

  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "?";

  /** Applique, sauvegarde, diffuse. Le seul chemin qui modifie le livre. */
  const executer = (op: Operation) => {
    appliquer(livre, op);
    livre.rev++;
    ctx.store.set("livre", livre);
    ctx.broadcast("op", { rev: livre.rev, op });
    const nouvelles =
      op.type === "ecriture" || op.type === "cession" ? [op.ecriture] : op.type === "cloture" || op.type === "dotations" ? op.ecritures : [];
    for (const ecriture of nouvelles) ctx.emit("compta:ecriture", { ecriture });
    tresorerie();
  };

  // Un objectif de la carte (plugin progression) : une trésorerie en bonne santé (comptes 512…, en €).
  const tresorerie = () => {
    let solde = 0;
    for (const e of livre.ecritures) {
      if (e.journal === "AN") continue;
      for (const l of e.lignes) if (l.compte.startsWith("512")) solde += l.debit - l.credit;
    }
    ctx.emit("progression:avance", { id: "compta:tresorerie", valeur: Math.floor(solde / 100) });
  };
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "compta:tresorerie",
      titre: "Avoir de l'argent à la banque",
      detail: "Le solde du compte 512 dans GloubiCompta : vendre des gloubi coins, facturer les appels, payer moins d'amendes…",
      cible: 1_000 * (1 + d.prestige),
      unite: "€",
      dessin: "M12 50 A38 38 0 1 1 88 50 A38 38 0 1 1 12 50 M64 34 Q58 27 50 27 Q34 28 34 50 Q34 72 50 73 Q58 73 64 66 M26 44 L54 44 M26 56 L54 56",
    });
  });
  ctx.on("world:ready", tresorerie);
  // Relance de prestige (plugin progression) : un livre neuf. La société garde son nom ;
  // `rev` continue de monter pour que les clients voient le changement, et on leur renvoie tout.
  ctx.on("progression:relance", () => {
    const { rev, societe } = livre;
    for (const k of Object.keys(livre)) delete (livre as unknown as Record<string, unknown>)[k];
    Object.assign(livre, nouveauLivre(aujourdhui()), { rev: rev + 1, societe });
    ctx.store.set("livre", livre);
    ctx.broadcast("livre", livre);
    tresorerie();
  });

  // Réparation : un exercice clôturé avant sa fin bloque toutes les saisies du jour. On le rouvre au démarrage.
  for (const ex of [...livre.exercices].reverse()) {
    if (!ex.cloture || ex.fin < aujourdhui()) continue;
    try {
      executer(preparerReouverture(livre, ex.id));
      ctx.log(`exercice ${ex.id} clôturé avant sa fin : rouvert`);
    } catch (err) {
      if (!(err instanceof ErreurCompta)) throw err;
      ctx.log(`exercice ${ex.id} clôturé trop tôt, impossible de le rouvrir : ${err.message}`);
    }
  }

  /** Enregistre une commande : `preparer` fabrique l'opération ou lève une ErreurCompta (renvoyée au joueur). */
  /** Des ordinateurs, mais aucun en état de marche (logiciel « saisi » : voir plugins/banquier). */
  const toutSaisi = () => {
    let n = 0;
    for (const [, o] of ordinateurs.entries()) {
      if (o.logiciel === "compta") return false;
      n++;
    }
    return n > 0;
  };

  const commande = <S extends z.ZodRawShape>(type: string, shape: S, preparer: (from: string, p: z.infer<z.ZodObject<S>>) => [Operation, string]) => {
    ctx.onMessage(type, z.object({ ...shape, ...Demande }), (from, p) => {
      const { demande } = p as { demande?: number };
      const repondre = (r: Omit<Reponse, "demande">) => ctx.sendTo(from, "reponse", { ...r, demande } satisfies Reponse);
      if (toutSaisi()) return repondre({ ok: false, message: "Les ordinateurs ont été saisis par la banque : plus d'écritures pour l'instant." });
      try {
        const [op, message] = preparer(from, p as z.infer<z.ZodObject<S>>);
        executer(op);
        repondre({ ok: true, message });
      } catch (err) {
        if (!(err instanceof ErreurCompta)) throw err; // un vrai bug : le plugin s'éteint et tout le monde le voit
        repondre({ ok: false, message: err.message });
      }
    });
  };

  // Le client demande le livre complet en démarrant (ou s'il a raté une opération).
  ctx.onMessage("livre", z.object({}), (from) => ctx.sendTo(from, "livre", livre));

  commande("ecrire", SaisieSchema.shape, (from, s) => {
    const e = preparerEcriture(livre, s, nomDe(from), Date.now());
    return [{ type: "ecriture", ecriture: e }, `Écriture ${e.journal}-${e.numero} validée.`];
  });

  commande("extourner", { id: Texte(20), date: Texte(10) }, (from, { id, date }) => {
    const e = preparerExtourne(livre, id, date, nomDe(from), Date.now());
    return [{ type: "ecriture", ecriture: e }, `Extourne ${e.journal}-${e.numero} validée.`];
  });

  commande("compte", { numero: Texte(20), libelle: Texte(80) }, (_from, { numero, libelle }) => {
    const op = preparerCompte(livre, numero, libelle);
    return [op, `Compte ${numero.trim().toUpperCase()} enregistré.`];
  });

  commande("journal", { code: Texte(4), libelle: Texte(60) }, (_from, { code, libelle }) => [preparerJournal(code, libelle), `Journal ${code.toUpperCase()} enregistré.`]);

  commande("societe", { nom: Texte(60) }, (_from, { nom }) => {
    if (!nom.trim()) throw new ErreurCompta("le nom de la société est obligatoire");
    return [{ type: "societe", nom: nom.trim() }, "Raison sociale modifiée."];
  });

  commande("lettrer", { lignes: z.array(z.object({ ecriture: Texte(20), ligne: z.number().int().min(0).max(MAX_LIGNES) })).max(60) }, (_from, { lignes }) => {
    const op = preparerLettrage(livre, lignes);
    return [op, `Lignes lettrées ${op.type === "lettrage" ? op.lettre : ""}.`];
  });

  commande("delettrer", { compte: Texte(20), lettre: Texte(6) }, (_from, { compte, lettre }) => [preparerDelettrage(livre, compte, lettre), `Lettrage ${lettre} retiré.`]);

  commande("exercice-suivant", { confirmer: z.literal(true) }, () => {
    const op = preparerExerciceSuivant(livre);
    return [op, op.type === "exercice" ? `Exercice ${op.exercice.id} ouvert.` : ""];
  });

  commande("cloturer", { exercice: Texte(10) }, (from, { exercice }) => {
    // Clôturer avant la fin de l'exercice verrouillerait les dates d'aujourd'hui : plus aucune saisie possible.
    const ex = livre.exercices.find((e) => e.id === exercice);
    if (ex && ex.fin >= aujourdhui()) throw new ErreurCompta(`l'exercice ${exercice} n'est pas terminé : il se clôture après le ${ex.fin.split("-").reverse().join("/")}`);
    return [preparerCloture(livre, exercice, nomDe(from), Date.now()), `Exercice ${exercice} clôturé, à-nouveaux reportés.`];
  });

  // Immobilisations et amortissements
  commande(
    "immo",
    {
      libelle: Texte(80),
      compte: Texte(20),
      miseEnService: Texte(10),
      valeur: Montant,
      duree: z.number().int().min(1).max(DUREE_MAX),
      mode: z.enum(["lineaire", "degressif"]),
      anterieur: Montant.optional(),
    },
    (_from, n) => {
      const op = preparerImmobilisation(livre, n);
      return [op, `Immobilisation « ${n.libelle.trim()} » enregistrée.`];
    },
  );

  commande("immo-suppr", { id: Texte(20) }, (_from, { id }) => [preparerSuppressionImmo(livre, id), "Immobilisation supprimée du registre."]);

  commande("dotations", { exercice: Texte(10) }, (from, { exercice }) => {
    const op = preparerDotations(livre, exercice, nomDe(from), Date.now());
    const n = op.type === "dotations" ? op.lignes.length : 0;
    return [op, `Dotations ${exercice} passées (${n} bien${n > 1 ? "s" : ""}).`];
  });

  commande("ceder", { id: Texte(20), date: Texte(10), prix: Montant }, (from, { id, date, prix }) => {
    const op = preparerCession(livre, id, date, prix, nomDe(from), Date.now());
    return [op, op.type === "cession" ? `Sortie de l'actif passée (${op.ecriture.journal}-${op.ecriture.numero}).` : ""];
  });

  // Le livre vu par un contrôleur (voir plugins/controleur-fiscal).
  ctx.on("compta:audit", (d) => void d.constats.push(...auditer(livre, aujourdhui())));

  // Un comptable (voir plugins/comptable) régularise ce que l'audit reproche : TVA, compte
  // d'attente, amendes, dotations, clôture. Comme une saisie : impossible si les ordinateurs sont saisis.
  ctx.on("compta:regulariser", (d) => {
    const faits: string[] = [];
    try {
      if (toutSaisi()) throw new ErreurCompta("les ordinateurs ont été saisis par la banque");
      for (const etape of etapes(d.code, aujourdhui(), d.auteur ?? "comptable", Date.now())) {
        const r = etape(livre);
        if (!r) continue;
        executer(r.op);
        faits.push(r.texte);
      }
      d.resultat = { ok: true, faits };
    } catch (err) {
      if (!(err instanceof ErreurCompta)) throw err;
      d.resultat = { ok: false, faits, erreur: err.message };
    }
  });

  // Soldes de quelques comptes (voir plugins/salaires). Les à-nouveaux sont exclus : ils
  // reprennent ce qui est déjà compté dans l'exercice précédent.
  ctx.on("compta:soldes", (d) => {
    const voulus = new Set(d.comptes);
    for (const c of voulus) d.soldes[c] = 0;
    for (const e of livre.ecritures) {
      if (e.journal === "AN") continue;
      for (const l of e.lignes) if (voulus.has(l.compte)) d.soldes[l.compte]! += l.debit - l.credit;
    }
  });

  // Point d'accroche pour les autres plugins serveur (boutique, paris, salaires…).
  ctx.on("compta:immobiliser", (d) => {
    try {
      const op = preparerImmobilisation(livre, d.immo);
      executer(op);
      d.resultat = { ok: true, id: op.type === "immo" ? op.immo.id : "" };
    } catch (err) {
      if (!(err instanceof ErreurCompta)) throw err;
      d.resultat = { ok: false, erreur: err.message };
    }
  });

  ctx.on("compta:enregistrer", (d) => {
    try {
      // Comptes manquants : contrôlés d'abord (aucune modification si l'un est invalide), puis créés.
      const nouveaux = Object.entries(d.comptes ?? {})
        .filter(([n]) => !livre.comptes[n.trim().toUpperCase()])
        .map(([n, l]) => preparerCompte(livre, n, l));
      if (nouveaux.length > 0) {
        const brouillon = structuredClone(livre);
        for (const op of nouveaux) appliquer(brouillon, op);
        preparerEcriture(brouillon, d.saisie, d.auteur ?? "automate", Date.now()); // lève si l'écriture est refusée
        for (const op of nouveaux) executer(op);
      }
      const e = preparerEcriture(livre, d.saisie, d.auteur ?? "automate", Date.now());
      executer({ type: "ecriture", ecriture: e });
      d.resultat = { ok: true, id: e.id };
    } catch (err) {
      if (!(err instanceof ErreurCompta)) throw err;
      d.resultat = { ok: false, erreur: err.message };
    }
  });

  // Le service comptabilité : bureaux, écrans, claviers.
  ctx.on("world:ready", () => {
    const transforms = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    const objet = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, solide = true) => {
      const id = ctx.world.create();
      transforms.add(id, { x, y, z });
      shapes?.add(id, { kind: "box", sx, sy, sz, color });
      if (solide) bodies?.add(id, { shape: "box", sx, sy, sz, mass: 0 });
      return id;
    };
    for (const [x, z] of POSTES) {
      objet(x, 0.4, z, 2.2, 0.8, 1.1, "#7a5230"); // bureau
      objet(x, 1.0, z - 0.05, 0.25, 0.4, 0.25, "#333333", false); // pied de l'écran
      const ecran = objet(x, 1.45, z - 0.05, 1.4, 0.85, 0.08, "#1b1b1b");
      ordinateurs.add(ecran, { logiciel: "compta" });
      objet(x, 0.83, z - 0.35, 0.9, 0.04, 0.3, "#dddddd", false); // clavier
    }
  });
}
