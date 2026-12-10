/**
 * Salaires : chaque joueur connecté est un salarié payé à la minute.
 *  - Toutes les `periode` secondes, la paie est passée en compta (journal OD) :
 *      641 Rémunérations du personnel      (brut)
 *      645 Charges de sécurité sociale     (cotisations patronales)
 *        431 Sécurité sociale              (cotisations salariales + patronales)
 *        421NOM Salaire dû à NOM           (net, un compte par joueur)
 *  - Les comptables versent ensuite les salaires dans GloubiCompta (assistant
 *    « Versement de salaire » : 421NOM au débit, 512 au crédit).
 *  - Un joueur à qui l'on doit plus que sa dernière paie (donc au moins une paie
 *    impayée) se met en grève : il ne gagne plus rien et traîne des pieds, jusqu'à
 *    ce qu'on le paie.
 *  - La touche G : grève spontanée (et retour au travail), quand on veut. Sauf pour
 *    reprendre une grève pour impayés : là, il faut être payé.
 * Le compte d'un joueur dépend de son nom : même nom, même salarié (on retrouve sa
 * paie en revenant). Le temps pas encore payé est perdu si le serveur redémarre.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type { Bulletin } from "./types.js";
import "./types.js";

export const REGLAGES = {
  /** Secondes entre deux paies. */
  periode: 300,
  /** Salaire brut, en centimes par minute de présence. */
  tauxMinute: 50,
  /** Cotisations, en part du brut. */
  salariales: 0.22,
  patronales: 0.42,
  /** Vitesse d'un gréviste, en part de sa vitesse normale. */
  ralenti: 0.5,
  /** Présence minimale (secondes) pour figurer sur une paie. */
  minimum: 30,
};
const CONTROLE_GREVE = 3; // secondes
const MAX_SALARIES_PAR_ECRITURE = 25; // la compta refuse au-delà de 30 lignes

/** « Mme Lefèvre » → 421LEFEVRE */
export function compteSalarie(nom: string): string {
  const n = nom
    .normalize("NFD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12);
  return `421${n || "SALARIE"}`;
}

/** Brut → cotisations et net (centimes). */
export function calculerPaie(minutes: number): Pick<Bulletin, "brut" | "salariales" | "patronales" | "net"> {
  const brut = Math.round(minutes * REGLAGES.tauxMinute);
  const salariales = Math.round(brut * REGLAGES.salariales);
  const patronales = Math.round(brut * REGLAGES.patronales);
  return { brut, salariales, patronales, net: brut - salariales };
}

interface Fiche {
  nom: string;
  brutCumule: number;
  /** Net de la dernière paie : au-delà, c'est qu'une paie précédente n'a pas été versée. */
  dernierNet: number;
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const somme = (b: Bulletin[], k: "brut" | "salariales" | "patronales" | "net") => b.reduce((s, x) => s + x[k], 0);

export default function setup(ctx: ServerContext) {
  const salaries = ctx.defineComponent("salarie", {
    brutCumule: "uint32",
    du: "uint32",
    greve: "boolean",
    motif: "string",
    enCours: "uint32",
    paieDans: "uint16",
  });
  /** Joueurs en grève spontanée (touche G). */
  const volontaires = new Set<string>();
  const fiches: Record<string, Fiche> = ctx.store.get<Record<string, Fiche>>("fiches") ?? {};
  let numero = ctx.store.get<number>("numero") ?? 0;
  /** Secondes de présence pas encore payées, par compte. */
  const presence = new Map<string, { nom: string; secondes: number }>();
  /** Vitesse normale des grévistes, pour la leur rendre. */
  const vitesses = new Map<string, number>();
  let horloge = 0;
  let controle = 0;
  let erreurSignalee = false;

  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "anonyme";

  // Relance de prestige (plugin progression) : la compta repart de zéro, la paie aussi.
  ctx.on("progression:relance", () => {
    for (const k of Object.keys(fiches)) delete fiches[k];
    numero = 0;
    volontaires.clear();
    presence.clear();
    for (const [, s] of salaries.entries()) Object.assign(s, { brutCumule: 0, du: 0, enCours: 0 });
    ctx.store.set("fiches", fiches);
    ctx.store.set("numero", numero);
  });
  const joueurs = () => ctx.world.query("player");

  const enregistrer = (d: GameEvents["compta:enregistrer"]) => {
    ctx.emit("compta:enregistrer", d);
    if (d.resultat && !d.resultat.ok && !erreurSignalee) {
      erreurSignalee = true; // une fois suffit (ex. exercice clôturé ou pas encore ouvert)
      ctx.log(`paie refusée par la compta : ${d.resultat.erreur}`);
    }
    return d.resultat?.ok === true;
  };

  /** Passe la paie de tout le monde en compta. Renvoie les bulletins payés. */
  const paie = (): Bulletin[] => {
    const bulletins: Bulletin[] = [];
    for (const [compte, p] of presence) {
      if (p.secondes < REGLAGES.minimum) continue;
      const minutes = Math.round((p.secondes / 60) * 10) / 10;
      const b = { compte, nom: p.nom, minutes, ...calculerPaie(minutes) };
      if (b.brut > 0) bulletins.push(b);
    }
    const payes: Bulletin[] = [];
    for (let i = 0; i < bulletins.length; i += MAX_SALARIES_PAR_ECRITURE) {
      const lot = bulletins.slice(i, i + MAX_SALARIES_PAR_ECRITURE);
      const piece = `PAIE${String(numero + 1).padStart(4, "0")}`;
      const ok = enregistrer({
        auteur: "service paie",
        comptes: Object.fromEntries(lot.map((b) => [b.compte, `Salaire dû à ${b.nom}`])),
        saisie: {
          journal: "OD",
          date: aujourdhui(),
          piece,
          libelle: lot.length === 1 ? `Paie de ${lot[0]!.nom}` : `Paie (${lot.length} salariés)`,
          lignes: [
            { compte: "641", debit: somme(lot, "brut"), credit: 0, libelle: "Salaires bruts" },
            { compte: "645", debit: somme(lot, "patronales"), credit: 0, libelle: "Cotisations patronales" },
            { compte: "431", debit: 0, credit: somme(lot, "salariales") + somme(lot, "patronales"), libelle: "Cotisations sociales" },
            ...lot.map((b) => ({ compte: b.compte, debit: 0, credit: b.net, libelle: `Net à payer ${b.nom}` })),
          ],
        },
      });
      if (!ok) continue; // on garde le temps de présence : il sera payé la prochaine fois
      numero++;
      for (const b of lot) {
        presence.delete(b.compte);
        const f = (fiches[b.compte] ??= { nom: b.nom, brutCumule: 0, dernierNet: 0 });
        f.nom = b.nom;
        f.brutCumule += b.brut;
        f.dernierNet = b.net;
        payes.push(b);
      }
    }
    if (payes.length === 0) return payes;
    ctx.store.set("fiches", fiches);
    ctx.store.set("numero", numero);
    ctx.emit("salaires:paie", { bulletins: payes });
    for (const id of joueurs()) {
      const b = payes.find((x) => x.compte === compteSalarie(nomDe(id)));
      if (b) ctx.sendTo(id, "bulletin", b);
    }
    controlerGreves();
    return payes;
  };

  /** Lit ce que la compta doit à chacun et déclenche (ou arrête) les grèves. */
  const controlerGreves = () => {
    const ids = joueurs();
    const d = { comptes: [...new Set(ids.map((id) => compteSalarie(nomDe(id))))], soldes: {} as Record<string, number> };
    ctx.emit("compta:soldes", d);
    for (const id of ids) {
      const s = salaries.get(id) ?? salaries.add(id);
      const compte = compteSalarie(nomDe(id));
      const f = fiches[compte];
      const du = Math.max(0, -(d.soldes[compte] ?? 0));
      const impaye = !!f && f.dernierNet > 0 && du > f.dernierNet;
      const greve = impaye || volontaires.has(id);
      const ancienMotif = s.motif;
      s.motif = impaye ? "impaye" : greve ? "volontaire" : "";
      s.du = du;
      s.brutCumule = f?.brutCumule ?? 0;
      s.enCours = calculerPaie((presence.get(compte)?.secondes ?? 0) / 60).brut;
      s.paieDans = Math.max(0, Math.ceil(REGLAGES.periode - horloge));
      if (s.greve === greve) continue;
      s.greve = greve;
      const move = ctx.component("move")?.get(id);
      if (greve) {
        if (move) {
          vitesses.set(id, move.speed);
          move.speed *= REGLAGES.ralenti;
        }
      } else if (move && vitesses.has(id)) {
        move.speed = vitesses.get(id)!;
      }
      if (!greve) vitesses.delete(id);
      const nom = nomDe(id);
      ctx.emit("salaires:greve", { id, nom, greve });
      ctx.broadcast("greve", { nom, greve, du, motif: greve ? s.motif : ancienMotif });
    }
  };

  ctx.on("player:join", ({ id, name }) => {
    salaries.add(id, { brutCumule: fiches[compteSalarie(name)]?.brutCumule ?? 0 });
  });
  ctx.on("player:leave", ({ id }) => {
    vitesses.delete(id);
    volontaires.delete(id);
  });

  // Touche G : se mettre en grève, ou reprendre le travail.
  ctx.onMessage("greve", z.object({}), (from) => {
    const s = salaries.get(from);
    if (!s) return;
    if (!s.greve) volontaires.add(from);
    else if (s.motif === "impaye") return ctx.sendTo(from, "info", { texte: "Pas question de reprendre : on te doit encore de l'argent. Que les comptables te paient d'abord !" });
    else volontaires.delete(from);
    controlerGreves();
  });

  ctx.on("tick", ({ dt }) => {
    for (const id of joueurs()) {
      if (salaries.get(id)?.greve) continue; // pas de travail, pas de salaire
      const nom = nomDe(id);
      const compte = compteSalarie(nom);
      const p = presence.get(compte) ?? { nom, secondes: 0 };
      p.nom = nom;
      p.secondes += dt;
      presence.set(compte, p);
    }
    horloge += dt;
    controle += dt;
    if (horloge >= REGLAGES.periode) {
      horloge = 0;
      paie();
    } else if (controle >= CONTROLE_GREVE) {
      controle = 0;
      controlerGreves();
    }
  });
}
