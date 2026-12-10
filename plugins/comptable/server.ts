/**
 * Le cabinet comptable. Au début, personne ne sait tenir la compta : on fait n'importe quoi,
 * et le contrôleur fiscal colle des amendes. Dès que le compte 512 dépasse REGLAGES.seuil, on peut
 * embaucher Gisèle Bilan au kiosque du cabinet (touche E) :
 *  - toutes les REGLAGES.passage secondes, elle demande à la compta ce que l'audit reprocherait
 *    (`compta:audit`) et le régularise (`compta:regulariser`) : TVA liquidée et payée, compte
 *    d'attente apuré, amendes payées, dotations, clôture ;
 *  - toutes les REGLAGES.periode secondes, elle facture ses honoraires (622 + 44566 / 512) ;
 *    s'il n'y a pas de quoi payer, la facture reste impayée, et au bout de REGLAGES.impayesMax
 *    elle démissionne.
 * Elle travaille assise au poste de gauche du service compta (des `shape`, dessinées par render).
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { auHasard, CABINET, CABINET_NOM, ecritureHonoraires, euros, NOM, PORTEE, POSTE, REGLAGES, REPLIQUES, TACHES, ttc } from "./regles.js";
import "./types.js";

export { CABINET, POSTE, REGLAGES };

interface Etat {
  embauche: boolean;
  /** Secondes avant la prochaine facture. */
  dans: number;
  taches: number;
  impayes: number;
  factures: number;
  journal: Array<{ date: string; texte: string }>;
}

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const HAUTEUR = 0.7;
/** Le corps, puis les pièces autour (décalages dans son repère : elle regarde vers +z, l'écran). */
const CORPS = { kind: "cylinder", sx: 0.85, sy: 1.4, sz: 0.85, color: "#6d4c7d" };
const PIECES = [
  { dx: 0, dy: 0.98, dz: 0, shape: { kind: "sphere", sx: 0.55, sy: 0.55, sz: 0.55, color: "#f2d2b6" } }, // tête
  { dx: 0, dy: 1.3, dz: -0.12, shape: { kind: "sphere", sx: 0.32, sy: 0.3, sz: 0.32, color: "#8a8a8a" } }, // chignon
  { dx: 0, dy: 1.02, dz: 0.27, shape: { kind: "box", sx: 0.42, sy: 0.1, sz: 0.04, color: "#111111" } }, // lunettes
  { dx: 0, dy: 0.25, dz: 0.43, shape: { kind: "box", sx: 0.14, sy: 0.5, sz: 0.03, color: "#f5f5f5" } }, // col blanc
  { dx: 0.55, dy: 0.05, dz: 0.2, shape: { kind: "box", sx: 0.35, sy: 0.08, sz: 0.45, color: "#2d2d2d" } }, // calculatrice
  { dx: 0, dy: -0.4, dz: -0.35, shape: { kind: "box", sx: 0.9, sy: 1.1, sz: 0.12, color: "#3b3b3b" } }, // dossier de la chaise
];

export default function setup(ctx: ServerContext) {
  const cabinets = ctx.defineComponent("cabinet", { embauche: "boolean", dans: "uint16", taches: "uint32", impayes: "uint8", solde: "number" });
  const comptables = ctx.defineComponent("comptable", { message: "string" });
  const charge = ctx.store.get<Etat>("etat");
  const etat: Etat = { embauche: false, dans: REGLAGES.periode, taches: 0, impayes: 0, factures: 0, journal: [], ...charge };
  let cabinet: string | undefined;
  let corps: string[] = [];
  let passage = 5;
  let seconde = 0;
  let rappel = 30;
  let sauvegarde = 0;
  let erreurSignalee = false;

  const sauver = () => ctx.store.set("etat", etat);
  const annoncer = (texte: string, type = "info") => ctx.broadcast("annonce", { texte, type });
  const repondre = (id: string, ok: boolean, texte: string) => ctx.sendTo(id, "reponse", { ok, texte });
  const noter = (texte: string) => {
    etat.journal = [{ date: new Date().toISOString(), texte }, ...etat.journal].slice(0, 20);
    ctx.broadcast("journal", etat.journal);
  };
  const dire = (message: string) => {
    const c = corps[0] ? comptables.get(corps[0]) : undefined;
    if (c) c.message = message;
  };
  const action = (d: GameEvents["comptable:action"]) => ctx.emit("comptable:action", d);

  const solde512 = () => {
    const d = { comptes: ["512"], soldes: {} as Record<string, number> };
    ctx.emit("compta:soldes", d);
    return d.soldes["512"];
  };
  const pres = (id: string) => {
    const t = ctx.component("transform")?.get(id);
    return !!t && Math.hypot(t.x - CABINET.x, t.z - CABINET.z) <= PORTEE + 2.5;
  };
  const publier = () => {
    const c = cabinet ? cabinets.get(cabinet) : undefined;
    if (!c) return;
    c.embauche = etat.embauche;
    c.dans = Math.max(0, Math.ceil(etat.dans));
    c.taches = etat.taches;
    c.impayes = etat.impayes;
    c.solde = solde512() ?? 0;
  };

  // ---------------------------------------------------------------- la comptable en personne
  const apparaitre = () => {
    if (corps.length) return;
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const creer = (shape: Record<string, unknown>, x: number, y: number, z: number) => {
      const id = ctx.world.create();
      t.add(id, { x, y, z, qx: 0, qy: 0, qz: 0, qw: 1 });
      shapes?.add(id, { glow: 0, ...shape });
      return id;
    };
    const racine = creer({ ...CORPS }, POSTE.x, HAUTEUR, POSTE.z);
    comptables.add(racine, { message: auHasard(REPLIQUES.arrivee) });
    corps = [racine, ...PIECES.map((p) => creer({ ...p.shape }, POSTE.x + p.dx, HAUTEUR + p.dy, POSTE.z + p.dz))];
  };
  const disparaitre = () => {
    for (const id of corps) ctx.world.destroy(id);
    corps = [];
  };

  // ---------------------------------------------------------------- le travail
  function facturer() {
    const solde = solde512();
    if (solde !== undefined && solde < ttc()) {
      etat.impayes++;
      action({ type: "impaye", texte: "Facture d'honoraires impayée", montant: ttc() });
      if (etat.impayes >= REGLAGES.impayesMax) return demissionner();
      dire(auHasard(REPLIQUES.impaye));
      noter(`Facture impayée (${euros(ttc())} TTC) : pas assez sur le compte 512.`);
      annoncer(`🧮 ${NOM} n'a pas été payée (${etat.impayes}/${REGLAGES.impayesMax}). À la prochaine, elle démissionne !`, "alerte");
      return;
    }
    const n = etat.factures + 1;
    const d: GameEvents["compta:enregistrer"] = { auteur: CABINET_NOM, saisie: { ...ecritureHonoraires(n), date: aujourdhui() } };
    ctx.emit("compta:enregistrer", d);
    if (d.resultat && !d.resultat.ok) {
      if (!erreurSignalee) ctx.log(`facture refusée par la compta : ${d.resultat.erreur}`);
      erreurSignalee = true;
      noter(`Facture non saisie : ${d.resultat.erreur}.`);
      return;
    }
    etat.factures = n;
    etat.impayes = 0;
    noter(`Honoraires facturés et payés : ${euros(ttc())} TTC (622 / 512).`);
    action({ type: "honoraires", texte: "Honoraires payés", montant: ttc() });
  }

  function travailler() {
    const audit: GameEvents["compta:audit"] = { constats: [] };
    ctx.emit("compta:audit", audit);
    const codes = new Set(audit.constats.map((c) => c.code));
    const faits: string[] = [];
    let bloquee = "";
    for (const code of TACHES) {
      if (!codes.has(code)) continue;
      const d: GameEvents["compta:regulariser"] = { code, auteur: CABINET_NOM };
      ctx.emit("compta:regulariser", d);
      if (!d.resultat) continue; // pas de plugin compta
      faits.push(...d.resultat.faits);
      if (!d.resultat.ok) bloquee = d.resultat.erreur ?? "refusé";
    }
    if (faits.length) {
      etat.taches += faits.length;
      for (const f of faits) noter(`${f}.`);
      dire(`${auHasard(REPLIQUES.travail)} ${faits.join(", ")}.`);
      annoncer(`🧮 ${NOM} : ${faits.join(" · ")}.`, "succes");
      action({ type: "regularisation", texte: faits.join(" · ") });
    } else if (bloquee) {
      dire(bloquee.includes("saisi") ? auHasard(REPLIQUES.saisi) : `Je bloque : ${bloquee}.`);
    } else if (codes.has("decouvert")) {
      dire(auHasard(REPLIQUES.decouvert));
    } else {
      dire(auHasard(REPLIQUES.rien));
    }
  }

  function demissionner() {
    etat.embauche = false;
    etat.impayes = 0;
    dire(auHasard(REPLIQUES.demission));
    noter("Démission : deux factures impayées.");
    annoncer(`🧮 ${NOM} démissionne : ${REGLAGES.impayesMax} factures impayées. Retour à la compta faite maison !`, "echec");
    action({ type: "demission", texte: "Démission" });
    partirBientot = 4;
    sauver();
    publier();
  }
  let partirBientot = 0;

  // ---------------------------------------------------------------- messages
  ctx.onMessage("embaucher", z.object({}).optional(), (id) => {
    if (!pres(id)) return repondre(id, false, "Approche-toi du kiosque du cabinet.");
    if (etat.embauche) return repondre(id, false, `${NOM} travaille déjà pour vous.`);
    const solde = solde512();
    if (solde !== undefined && solde < REGLAGES.seuil) return repondre(id, false, `Il faut au moins ${euros(REGLAGES.seuil)} sur le compte 512 (il y a ${euros(solde)}). Fais des affaires d'abord !`);
    etat.embauche = true;
    etat.impayes = 0;
    etat.dans = REGLAGES.periode;
    partirBientot = 0;
    disparaitre();
    apparaitre();
    const nom = ctx.component("player")?.get(id)?.name ?? "?";
    noter(`Embauchée par ${nom}.`);
    facturer();
    annoncer(`🧮 ${nom} embauche ${NOM}, expert-comptable. Fini les amendes (en principe).`, "succes");
    action({ type: "embauche", texte: `Embauchée par ${nom}` });
    passage = 3;
    sauver();
    publier();
    repondre(id, true, `${NOM} s'installe au poste de gauche. Première facture : ${euros(ttc())} TTC.`);
  });

  ctx.onMessage("licencier", z.object({}).optional(), (id) => {
    if (!pres(id)) return repondre(id, false, "Approche-toi du kiosque du cabinet.");
    if (!etat.embauche) return repondre(id, false, "Personne à licencier.");
    etat.embauche = false;
    const nom = ctx.component("player")?.get(id)?.name ?? "?";
    dire(auHasard(REPLIQUES.depart));
    noter(`Remerciée par ${nom}.`);
    annoncer(`🧮 ${nom} se sépare de ${NOM}. Bon courage avec la TVA !`, "alerte");
    action({ type: "depart", texte: `Remerciée par ${nom}` });
    partirBientot = 4;
    sauver();
    publier();
    repondre(id, true, `${NOM} range ses dossiers et s'en va.`);
  });

  ctx.on("player:join", ({ id }) => ctx.sendTo(id, "journal", etat.journal));

  ctx.on("world:ready", () => {
    cabinet = ctx.world.create();
    cabinets.add(cabinet);
    // Le kiosque : un petit comptoir, une plaque qui brille, et un tabouret.
    const t = ctx.component("transform")!;
    const put = (x: number, y: number, z: number, kind: string, sx: number, sy: number, sz: number, color: string, glow = 0, solide = false) => {
      const id = ctx.world.create();
      t.add(id, { x, y, z, qx: 0, qy: 0, qz: 0, qw: 1 });
      ctx.component("shape")?.add(id, { kind, sx, sy, sz, color, glow });
      if (solide) ctx.component("body")?.add(id, { shape: kind, sx, sy, sz, mass: 0 });
    };
    put(CABINET.x, 0.5, CABINET.z + 0.6, "box", 2.2, 1, 0.7, "#5b3a29", 0, true);
    put(CABINET.x, 1.05, CABINET.z + 0.6, "box", 2.3, 0.08, 0.8, "#d9c7a3");
    put(CABINET.x, 1.9, CABINET.z + 1.0, "box", 2.2, 0.55, 0.08, "#1f3b5c", 0.35);
    put(CABINET.x - 0.75, 1.2, CABINET.z + 0.55, "box", 0.3, 0.2, 0.25, "#2d2d2d"); // calculatrice
    put(CABINET.x + 0.6, 1.15, CABINET.z + 0.5, "box", 0.5, 0.12, 0.35, "#f5f5f5"); // pile de bilans
    put(CABINET.x + 0.6, 1.25, CABINET.z + 0.5, "box", 0.48, 0.08, 0.33, "#e8e8e8");
    if (etat.embauche) apparaitre();
    publier();
  });

  ctx.on("tick", ({ dt }) => {
    if (partirBientot > 0) {
      partirBientot -= dt;
      if (partirBientot <= 0) disparaitre();
    }
    seconde += dt;
    if (seconde < 1) return;
    seconde -= 1;
    if (etat.embauche) {
      etat.dans -= 1;
      if (etat.dans <= 0) {
        etat.dans = REGLAGES.periode;
        facturer();
        sauver();
      }
      passage -= 1;
      if (passage <= 0 && etat.embauche) {
        passage = REGLAGES.passage;
        travailler();
        sauver();
      }
    } else {
      // Un petit rappel quand on aurait les moyens.
      rappel -= 1;
      if (rappel <= 0) {
        rappel = REGLAGES.rappel;
        const s = solde512();
        if (s !== undefined && s >= REGLAGES.seuil) annoncer(`🧮 Il y a ${euros(s)} à la banque : de quoi embaucher un comptable ! Cabinet à gauche des bureaux de la compta (touche E).`, "info");
      }
    }
    sauvegarde += 1;
    if (sauvegarde >= 10) {
      sauvegarde = 0;
      sauver();
    }
    publier();
  });
}
