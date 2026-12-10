/**
 * Solidarité : pour ne plus rester coincé en grève quand il n'y a pas d'argent.
 *
 * Le piège (plugins/salaires) : la banque est vide, donc personne ne verse les salaires, donc on
 * se met en grève, donc on traîne des pieds et on ne gagne plus rien… et on ne sort de la grève
 * qu'une fois payé. Deux portes de sortie :
 *
 *  - L'activité partielle (le revenu plancher). Toutes les 30 s, si la banque (512) n'a pas de
 *    quoi payer ce qu'on doit aux grévistes, l'État verse directement à chacun une part de son dû
 *    (20 %, au moins 1 €) : 421NOM au débit, 740 Subventions d'exploitation au crédit. Sans rien
 *    faire, un gréviste ressort au bout de deux ou trois minutes. Quand la banque peut payer,
 *    l'État ne verse rien : c'est aux comptables de faire leur travail.
 *  - Le paiement en gloubis (la solidarité). Un autre joueur, à côté d'un gréviste pour
 *    impayés, appuie sur P : la marmite commune de Gloubi Idle paie tout ce qu'on lui doit,
 *    au cours du moment (paiement en nature : 421NOM au débit, 701 + 44571 au crédit).
 *    S'il n'y a pas assez de gloubis, on paie ce qu'on peut.
 *
 * Dans les deux cas, c'est salaires qui constate que le gréviste est payé et le remet au
 * travail (il relit les comptes 421 toutes les 3 s).
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../idle/server.js";
import type {} from "../salaires/types.js";
import { REGLAGES, allocation, compteSalarie, euros } from "./regles.js";

export { REGLAGES };

const aujourdhui = () => new Date().toISOString().slice(0, 10);

export default function setup(ctx: ServerContext) {
  const stats = ctx.store.get<{ allocations: number; dons: number; numero: number }>("stats") ?? { allocations: 0, dons: 0, numero: 0 };
  let horloge = 0;

  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "anonyme";
  const grevistesImpayes = () =>
    ctx.world.query("player").filter((id) => {
      const s = ctx.component("salarie")?.get(id);
      return !!s && s.greve && s.motif === "impaye" && s.du > 0;
    });
  const soldes = (comptes: string[]) => {
    const d = { comptes, soldes: {} as Record<string, number> };
    ctx.emit("compta:soldes", d);
    return d.soldes;
  };
  const enregistrer = (d: GameEvents["compta:enregistrer"]) => {
    ctx.emit("compta:enregistrer", d);
    return d.resultat;
  };
  const piece = (prefixe: string) => `${prefixe}${String(++stats.numero).padStart(4, "0")}`.slice(0, 20);
  const sauver = () => ctx.store.set("stats", stats);

  ctx.on("progression:relance", () => {
    Object.assign(stats, { allocations: 0, dons: 0, numero: 0 });
    sauver();
  });

  // ---------------------------------------------------------------- activité partielle
  const activitePartielle = () => {
    const ids = grevistesImpayes();
    if (ids.length === 0) return;
    const comptes = ids.map((id) => compteSalarie(nomDe(id)));
    const s = soldes(["512", ...comptes]);
    // Ce qu'on doit vraiment, d'après la compta (le composant `salarie` peut avoir 3 s de retard).
    const dus = comptes.map((c) => Math.max(0, -(s[c] ?? 0)));
    const total = dus.reduce((a, b) => a + b, 0);
    if (total === 0 || (s["512"] ?? 0) >= total) return; // la banque peut payer : aux comptables de jouer
    ids.forEach((id, i) => {
      const du = dus[i]!;
      if (du <= 0) return;
      const montant = allocation(du);
      const nom = nomDe(id);
      const r = enregistrer({
        auteur: "État (activité partielle)",
        saisie: {
          journal: "OD",
          date: aujourdhui(),
          piece: piece("AP"),
          libelle: `Activité partielle : paiement direct à ${nom}`.slice(0, 120),
          lignes: [
            { compte: comptes[i]!, debit: montant, credit: 0, libelle: "Indemnité d'activité partielle" },
            { compte: "740", debit: 0, credit: montant, libelle: "Allocation de l'État" },
          ],
        },
      });
      if (!r?.ok) return void ctx.log(`activité partielle refusée par la compta : ${r ? (r as { erreur: string }).erreur : "compta absente"}`);
      stats.allocations += montant;
      ctx.sendTo(id, "allocation", { montant, reste: du - montant });
    });
    sauver();
  };

  ctx.on("tick", ({ dt }) => {
    if ((horloge += dt) < REGLAGES.intervalle) return;
    horloge = 0;
    activitePartielle();
  });

  // ---------------------------------------------------------------- paiement en gloubis
  const refus = (from: string, message: string) => ctx.sendTo(from, "reponse", { ok: false, message });

  ctx.onMessage("payer", z.object({ id: z.string().max(64) }), (from, { id }) => {
    if (id === from) return refus(from, "Se payer soi-même ? Il faut un camarade !");
    const s = ctx.component("salarie")?.get(id);
    if (!s || !s.greve || s.motif !== "impaye") return refus(from, "Ce joueur n'est pas en grève pour impayés.");
    const a = ctx.component("transform")?.get(from);
    const b = ctx.component("transform")?.get(id);
    if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) > REGLAGES.portee + 1) return refus(from, "Approche-toi du gréviste.");
    const nom = nomDe(id);
    const compte = compteSalarie(nom);
    const du = Math.max(0, -(soldes([compte])[compte] ?? 0));
    if (du === 0) return refus(from, `${nom} a déjà été payé.`);

    const d: GameEvents["idle:prelever"] = { voulu: du };
    ctx.emit("idle:prelever", d);
    if (d.gloubis === undefined) return refus(from, "Pas de marmite à gloubis dans ce monde : rien à verser.");
    const ttc = Math.min(du, (d.ht ?? 0) + (d.tva ?? 0));
    if (!d.gloubis || ttc <= 0) {
      if (d.gloubis) ctx.emit("idle:rendre", { gloubis: d.gloubis });
      return refus(from, "La marmite est vide : touillez d'abord (touche I) !");
    }
    const tva = Math.min(d.tva ?? 0, ttc);
    const donneur = nomDe(from);
    const r = enregistrer({
      auteur: donneur,
      saisie: {
        journal: "OD",
        date: aujourdhui(),
        piece: piece("SOLI"),
        libelle: `Salaire de ${nom} payé en ${d.gloubis.toLocaleString("fr-FR")} gloubis (${donneur})`.slice(0, 120),
        lignes: [
          { compte, debit: ttc, credit: 0, libelle: "Salaire payé en nature" },
          { compte: "701", debit: 0, credit: ttc - tva, libelle: "Gloubis remis au salarié" },
          ...(tva > 0 ? [{ compte: "44571", debit: 0, credit: tva, libelle: "TVA collectée" }] : []),
        ],
      },
    });
    if (!r?.ok) {
      ctx.emit("idle:rendre", { gloubis: d.gloubis });
      return refus(from, `La compta refuse : ${r ? (r as { erreur: string }).erreur : "compta absente"}.`);
    }
    stats.dons++;
    sauver();
    const complet = ttc >= du;
    ctx.sendTo(from, "reponse", { ok: true, message: complet ? `${nom} est payé.` : `${nom} est payé en partie.` });
    ctx.broadcast("annonce", {
      texte: complet
        ? `🤝 Solidarité ! ${donneur} paie ${nom} avec ${d.gloubis.toLocaleString("fr-FR")} gloubis de la marmite (${euros(ttc)}).`
        : `🤝 ${donneur} donne à ${nom} tous les gloubis de la marmite (${euros(ttc)}). Il reste ${euros(du - ttc)} à lui verser.`,
    });
  });
}
