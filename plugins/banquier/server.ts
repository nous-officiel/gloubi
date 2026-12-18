/**
 * Le banquier. Quand le compte 512 (Banque) reste à découvert, un monsieur en
 * haut-de-forme arrive par l'est jusqu'au guichet, à droite du service compta :
 *  - il propose un prêt (touche E pour répondre). Accepté : 512 / 164, puis une
 *    échéance prélevée toutes les 5 minutes (164 + 661 / 512) ;
 *  - refusé (ou pas de réponse) : il repasse plus tard. Au 2e refus, ou après 2 échéances
 *    rejetées faute de provision, il saisit les ordinateurs de la compta : plus personne
 *    ne peut saisir d'écriture pendant 4 minutes. La saisie ne retire de la dette que la valeur
 *    des ordinateurs (500 €), et le reste d'un prêt est prélevé d'un coup. Puis on rachète le
 *    matériel (2183 / 512) au même prix. Le découvert, lui, reste : le banquier reviendra.
 * La compta est lue et écrite par ses points d'accroche (`compta:soldes`, `compta:enregistrer`) ;
 * la saisie passe par le composant `ordinateur` (logiciel « saisi »).
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { type Echeance, REGLAGES, euros, montantOffre, tableauEmprunt } from "./emprunt.js";
import "./types.js";

export { REGLAGES };
export const ENTREE = { x: 20, z: 12 };
/** Derrière la rangée des bureaux de la compta, à droite (visible depuis la Place, pas caché par les caisses). */
export const GUICHET = { x: 8.5, z: 10.4 };
export const VITESSE = 2;
export const PORTEE = 3;
const PAUSE_SAISIE = 8; // secondes sur place après la saisie

const PIECES = [
  { dx: 0, dy: 0.98, dz: 0, shape: { kind: "sphere", sx: 0.55, sy: 0.55, sz: 0.55, color: "#f0cfa8" } }, // tête
  { dx: 0, dy: 1.25, dz: 0, shape: { kind: "cylinder", sx: 0.7, sy: 0.05, sz: 0.7, color: "#111111" } }, // bord du chapeau
  { dx: 0, dy: 1.55, dz: 0, shape: { kind: "cylinder", sx: 0.42, sy: 0.55, sz: 0.42, color: "#111111" } }, // haut-de-forme
  { dx: 0.12, dy: 1.02, dz: 0.26, shape: { kind: "sphere", sx: 0.15, sy: 0.15, sz: 0.05, color: "#ffd34d" } }, // monocle
  { dx: 0, dy: 0.3, dz: 0.41, shape: { kind: "box", sx: 0.5, sy: 0.04, sz: 0.04, color: "#ffd34d" } }, // chaîne de montre
  { dx: 0.6, dy: -0.05, dz: 0, shape: { kind: "sphere", sx: 0.6, sy: 0.65, sz: 0.6, color: "#2e7d32" } }, // sac d'écus
];
const CORPS = { kind: "cylinder", sx: 0.95, sy: 1.4, sz: 0.95, color: "#34343f" };
const HAUTEUR = 0.7;

const ARRIVEE = ["Bonjour, bonjour ! Votre banquier préféré.", "On m'a signalé un petit découvert…", "Ne vous dérangez pas, je connais le chemin."];
const ATTENTE = ["Alors, ce prêt ? Je n'ai pas toute la journée.", "Un petit taux de 3 %… par échéance. Une affaire !", "Signez, signez. Approchez et appuyez sur E.", "Mon temps, c'est de l'argent. Le vôtre aussi."];
const SAISIE = ["Huissier ! Emportez-moi tout ça.", "Ces ordinateurs appartiennent désormais à la banque.", "Rien de personnel. Juste du bilan."];

type Phase = "arrivee" | "attente" | "saisie" | "depart";
interface Visite {
  racine: string;
  pieces: string[];
  x: number;
  z: number;
  angle: number;
  phase: Phase;
  t: number;
  motif: "offre" | "saisie";
  offre: number;
}
interface Etat {
  pret?: { capital: number; echeances: Echeance[]; prochaine: number; impayes: number; dans: number };
  saisie?: { valeur: number; restant: number; ordinateurs: string[] };
  refus: number;
  /** Nombre de prêts accordés (numéros de pièce). */
  prets?: number;
}

/** 240 → « 4 minutes », 12 → « 12 secondes ». */
const duree = (s: number) => (s >= 60 ? `${Math.round(s / 60)} minute${s >= 90 ? "s" : ""}` : `${Math.round(s)} secondes`);
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const auHasard = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;

export default function setup(ctx: ServerContext) {
  const banquiers = ctx.defineComponent("banquier", { phase: { type: "string", default: "arrivee" }, message: "string", offre: "uint32" });
  const agences = ctx.defineComponent("agence", { restant: "uint32", echeance: "uint32", dans: "uint16", impayes: "uint8", saisie: "uint16", refus: "uint8" });
  const etat: Etat = ctx.store.get<Etat>("etat") ?? { refus: 0 };
  let agence: string | undefined;
  let visite: Visite | undefined;
  let decouvert = 0; // secondes de découvert continu
  let retour = 0; // secondes avant de pouvoir revenir
  let seconde = 0;
  let sauvegarde = 0;
  let erreurSignalee = false;

  const sauver = () => ctx.store.set("etat", etat);
  const annoncer = (texte: string, type: string) => ctx.broadcast("annonce", { texte, type });
  const joueurs = () => ctx.world.query("player", "transform");

  const solde512 = () => {
    const d = { comptes: ["512"], soldes: {} as Record<string, number> };
    ctx.emit("compta:soldes", d);
    return d.soldes["512"] ?? 0;
  };
  const enregistrer = (journal: string, piece: string, libelle: string, lignes: Array<{ compte: string; debit?: number; credit?: number; libelle?: string }>) => {
    const d: GameEvents["compta:enregistrer"] = {
      auteur: "Banque gloubique",
      saisie: { journal, date: aujourdhui(), piece, libelle, lignes: lignes.map((l) => ({ compte: l.compte, debit: l.debit ?? 0, credit: l.credit ?? 0, libelle: l.libelle })) },
    };
    ctx.emit("compta:enregistrer", d);
    if (d.resultat && !d.resultat.ok && !erreurSignalee) {
      erreurSignalee = true;
      ctx.log(`écriture refusée par la compta : ${d.resultat.erreur}`);
    }
    return d.resultat?.ok === true;
  };

  /** Recopie l'état dans le composant `agence`, pour l'affichage. */
  const publier = () => {
    const a = agence ? agences.get(agence) : undefined;
    if (!a) return;
    const p = etat.pret;
    a.restant = p ? p.echeances.slice(p.prochaine).reduce((s, e) => s + e.capital, 0) : 0;
    a.echeance = p?.echeances[p.prochaine]?.total ?? 0;
    a.dans = p ? Math.max(0, Math.ceil(p.dans)) : 0;
    a.impayes = p?.impayes ?? 0;
    a.saisie = etat.saisie ? Math.max(0, Math.ceil(etat.saisie.restant)) : 0;
    a.refus = etat.refus;
  };

  // Relance de prestige (plugin progression) : la compta repart de zéro, la banque aussi.
  ctx.on("progression:relance", () => {
    for (const [, o] of ctx.component("ordinateur")?.entries() ?? []) if (o.logiciel === "saisi") o.logiciel = "compta";
    partir();
    for (const k of Object.keys(etat) as Array<keyof Etat>) delete etat[k];
    etat.refus = 0;
    decouvert = 0;
    retour = 0;
    sauver();
    publier();
  });

  ctx.on("world:ready", () => {
    agence = ctx.world.create();
    agences.add(agence);
    // Un serveur redémarré pendant une saisie rend le matériel (les entités ont changé).
    if (etat.saisie) etat.saisie.restant = 0;
    publier();
  });

  // ---------------------------------------------------------------- le bonhomme
  const placer = (v: Visite) => {
    const t = ctx.component("transform")!;
    const [s, c] = [Math.sin(v.angle / 2), Math.cos(v.angle / 2)];
    Object.assign(t.get(v.racine)!, { x: v.x, y: HAUTEUR, z: v.z, qx: 0, qy: s, qz: 0, qw: c });
    const [sin, cos] = [Math.sin(v.angle), Math.cos(v.angle)];
    PIECES.forEach((p, i) => {
      Object.assign(t.get(v.pieces[i]!)!, { x: v.x + p.dx * cos + p.dz * sin, y: HAUTEUR + p.dy, z: v.z - p.dx * sin + p.dz * cos, qx: 0, qy: s, qz: 0, qw: c });
    });
  };
  const dire = (v: Visite, message: string) => {
    const b = banquiers.get(v.racine);
    if (b) b.message = message;
  };
  const phase = (v: Visite, p: Phase) => {
    v.phase = p;
    v.t = 0;
    const b = banquiers.get(v.racine);
    if (b) {
      b.phase = p;
      b.offre = p === "attente" ? v.offre : 0;
    }
  };

  function arriver(motif: Visite["motif"], offre = 0) {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const creer = (shape: Record<string, unknown>) => {
      const id = ctx.world.create();
      t.add(id, { x: ENTREE.x, y: HAUTEUR, z: ENTREE.z });
      shapes?.add(id, shape as never);
      return id;
    };
    const racine = creer(CORPS);
    const v: Visite = { racine, pieces: PIECES.map((p) => creer(p.shape)), x: ENTREE.x, z: ENTREE.z, angle: -Math.PI / 2, phase: "arrivee", t: 0, motif, offre };
    banquiers.add(racine, { phase: "arrivee", message: motif === "saisie" ? "Je viens pour les échéances impayées. Avec un huissier." : ARRIVEE[0]! });
    placer(v);
    visite = v;
    annoncer(
      motif === "saisie"
        ? "🏦 Le banquier arrive avec un huissier : échéances impayées. Il vient saisir les ordinateurs !"
        : "🏦 Le banquier se dirige vers le service compta : votre compte est à découvert.",
      "arrivee",
    );
  }

  function partir() {
    if (!visite) return;
    for (const id of [visite.racine, ...visite.pieces]) ctx.world.destroy(id);
    visite = undefined;
  }

  const marcher = (v: Visite, cible: { x: number; z: number }, dt: number) => {
    const dx = cible.x - v.x;
    const dz = cible.z - v.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const pas = Math.min(d, VITESSE * dt);
    v.x += (dx / d) * pas;
    v.z += (dz / d) * pas;
    v.angle = Math.atan2(dx, dz);
    placer(v);
    return false;
  };

  // ---------------------------------------------------------------- opérations
  function accorderPret(montant: number, nom: string) {
    const piece = `PRET${String((etat.prets ?? 0) + 1).padStart(3, "0")}`;
    if (!enregistrer("BQ", piece, `Emprunt Banque gloubique (${REGLAGES.echeances} échéances)`, [
      { compte: "512", debit: montant, libelle: "Fonds prêtés" },
      { compte: "164", credit: montant, libelle: "Emprunt" },
    ])) return false;
    etat.prets = (etat.prets ?? 0) + 1;
    etat.pret = { capital: montant, echeances: tableauEmprunt(montant), prochaine: 0, impayes: 0, dans: REGLAGES.periode };
    etat.refus = 0;
    sauver();
    publier();
    annoncer(`🏦 ${nom} signe un prêt de ${euros(montant)}. Première échéance (${euros(etat.pret.echeances[0]!.total)}) dans ${duree(REGLAGES.periode)}.`, "pret");
    ctx.emit("banquier:operation", { type: "pret", montant });
    return true;
  }

  function echeance() {
    const p = etat.pret!;
    const e = p.echeances[p.prochaine]!;
    p.dans = REGLAGES.periode;
    if (solde512() >= e.total) {
      const ok = enregistrer("BQ", `ECH${e.n}`, `Échéance ${e.n}/${p.echeances.length} de l'emprunt`, [
        { compte: "164", debit: e.capital, libelle: "Remboursement du capital" },
        { compte: "661", debit: e.interet, libelle: "Intérêts" },
        { compte: "512", credit: e.total },
      ]);
      if (!ok) return;
      p.prochaine++;
      p.impayes = 0;
      ctx.emit("banquier:operation", { type: "echeance", montant: e.total });
      if (p.prochaine >= p.echeances.length) {
        etat.pret = undefined;
        annoncer("🏦 Dernière échéance prélevée : l'emprunt est remboursé. La banque vous remercie de votre fidélité.", "rembourse");
      } else {
        annoncer(`🏦 Échéance ${e.n}/${p.echeances.length} prélevée : ${euros(e.total)} (dont ${euros(e.interet)} d'intérêts).`, "echeance");
      }
    } else {
      p.impayes++;
      enregistrer("BQ", `REJ${e.n}-${p.impayes}`, `Frais de rejet de l'échéance ${e.n}`, [
        { compte: "627", debit: REGLAGES.fraisRejet },
        { compte: "512", credit: REGLAGES.fraisRejet },
      ]);
      ctx.emit("banquier:operation", { type: "rejet", montant: REGLAGES.fraisRejet });
      if (p.impayes >= REGLAGES.impayesMax) {
        annoncer(`🏦 Échéance ${e.n} rejetée faute de provision (${p.impayes}e fois). La banque envoie l'huissier !`, "rejet");
        if (!visite && !etat.saisie) arriver("saisie");
      } else {
        annoncer(`🏦 Échéance ${e.n} rejetée faute de provision : ${euros(REGLAGES.fraisRejet)} de frais. Encore une et c'est l'huissier.`, "rejet");
      }
    }
    sauver();
    publier();
  }

  function saisir() {
    const ordinateurs = ctx.component("ordinateur");
    const ids: string[] = [];
    for (const [id, o] of ordinateurs?.entries() ?? []) {
      if (o.logiciel !== "compta") continue;
      o.logiciel = "saisi";
      ids.push(id);
    }
    // La banque se paie sur le matériel, à sa valeur (fixe) : la dette baisse d'autant, pas plus.
    // Le reste du prêt devient exigible tout de suite (il est prélevé, quitte à creuser le découvert).
    const p = etat.pret;
    const dette = p ? p.echeances.slice(p.prochaine).reduce((s, e) => s + e.capital, 0) : -solde512();
    const valeur = Math.min(REGLAGES.prixRachat, Math.max(dette, 1));
    enregistrer("OD", "SAISIE", "Saisie du matériel informatique par la banque", [
      p
        ? { compte: "164", debit: Math.max(dette, valeur), libelle: "Emprunt exigible : matériel saisi, reste prélevé" }
        : { compte: "512", debit: valeur, libelle: "Valeur du matériel saisi, déduite du découvert" },
      { compte: "775", credit: valeur, libelle: "Matériel saisi" },
      ...(p && dette > valeur ? [{ compte: "512", credit: dette - valeur, libelle: "Reste de l'emprunt prélevé" }] : []),
    ]);
    enregistrer("BQ", "HUISSIER", "Frais d'huissier", [
      { compte: "622", debit: REGLAGES.fraisHuissier },
      { compte: "512", credit: REGLAGES.fraisHuissier },
    ]);
    etat.pret = undefined;
    etat.refus = 0;
    etat.saisie = { valeur, restant: REGLAGES.dureeSaisie, ordinateurs: ids };
    sauver();
    publier();
    annoncer(`🔒 SAISIE ! Le banquier emporte les ordinateurs de la compta (${ids.length}). Plus d'écritures possibles pendant ${duree(REGLAGES.dureeSaisie)}.`, "saisie");
    ctx.emit("banquier:operation", { type: "saisie", montant: valeur });
  }

  function restituer() {
    const s = etat.saisie!;
    const ordinateurs = ctx.component("ordinateur");
    for (const id of s.ordinateurs) {
      const o = ordinateurs?.get(id);
      if (o?.logiciel === "saisi") o.logiciel = "compta";
    }
    // Au cas où (serveur redémarré) : tout ordinateur saisi revient.
    for (const [, o] of ordinateurs?.entries() ?? []) if (o.logiciel === "saisi") o.logiciel = "compta";
    const prix = REGLAGES.prixRachat;
    enregistrer("BQ", "RACHAT", "Rachat du matériel informatique saisi", [
      { compte: "2183", debit: prix, libelle: "Ordinateurs (d'occasion)" },
      { compte: "512", credit: prix },
    ]);
    etat.saisie = undefined;
    sauver();
    publier();
    annoncer(`💻 Les ordinateurs sont de retour… rachetés ${euros(prix)} à la banque. De quoi refaire un petit découvert.`, "restitution");
    ctx.emit("banquier:operation", { type: "restitution", montant: prix });
  }

  // ---------------------------------------------------------------- réponses des joueurs
  const peutRepondre = (from: string): string | undefined => {
    const v = visite;
    if (!v || v.phase !== "attente" || v.motif !== "offre") return "Le banquier n'attend pas de réponse.";
    const t = ctx.component("transform")?.get(from);
    if (!t || Math.hypot(t.x - v.x, t.z - v.z) > PORTEE + 0.5) return "Approche-toi du banquier.";
    return undefined;
  };
  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";

  function refuser(v: Visite, nom?: string) {
    etat.refus++;
    sauver();
    publier();
    if (etat.refus >= REGLAGES.refusMax) {
      dire(v, "Deux refus ? Très bien. Huissier ! On saisit.");
      phase(v, "saisie");
      saisir();
      return;
    }
    dire(v, nom ? `Vous refusez, ${nom} ? Je repasserai. Et la prochaine fois, avec un huissier.` : "Personne ? Je repasserai. Avec un huissier.");
    annoncer(`🏦 ${nom ? `${nom} refuse le prêt` : "Personne ne répond au banquier"}. Il repassera… et au prochain refus, il saisit les ordinateurs.`, "refus");
    retour = REGLAGES.retour;
    phase(v, "depart");
  }

  ctx.onMessage("accepter", z.object({}), (from) => {
    const non = peutRepondre(from);
    if (non) return ctx.sendTo(from, "reponse", { ok: false, message: non });
    const v = visite!;
    if (!accorderPret(v.offre, nomDe(from))) return ctx.sendTo(from, "reponse", { ok: false, message: "La compta refuse l'écriture du prêt." });
    ctx.sendTo(from, "reponse", { ok: true, message: "Prêt signé. Les fonds sont sur le compte." });
    dire(v, "Excellent choix ! À la prochaine échéance…");
    phase(v, "depart");
  });

  ctx.onMessage("refuser", z.object({}), (from) => {
    const non = peutRepondre(from);
    if (non) return ctx.sendTo(from, "reponse", { ok: false, message: non });
    ctx.sendTo(from, "reponse", { ok: true, message: "Refusé." });
    refuser(visite!, nomDe(from));
  });

  // ---------------------------------------------------------------- le temps qui passe
  ctx.on("tick", ({ dt }) => {
    if (retour > 0) retour -= dt;
    if (etat.pret) etat.pret.dans -= dt;
    if (etat.saisie) etat.saisie.restant -= dt;

    if (visite) {
      const v = visite;
      v.t += dt;
      switch (v.phase) {
        case "arrivee":
          if (Math.floor(v.t / 3.5) !== Math.floor((v.t - dt) / 3.5) && v.motif === "offre") dire(v, ARRIVEE[Math.floor(v.t / 3.5) % ARRIVEE.length]!);
          if (marcher(v, GUICHET, dt)) {
            v.angle = Math.PI; // face au joueur (caméra vers +z)
            placer(v);
            if (v.motif === "saisie") {
              phase(v, "saisie");
              dire(v, SAISIE[0]!);
              saisir();
            } else {
              v.offre = montantOffre(-solde512());
              phase(v, "attente");
              dire(v, `Je vous propose ${euros(v.offre)} sur ${REGLAGES.echeances} échéances. Approchez, et appuyez sur E.`);
            }
          }
          break;
        case "attente":
          if (Math.floor(v.t / 6) !== Math.floor((v.t - dt) / 6)) dire(v, auHasard(ATTENTE));
          if (v.t >= REGLAGES.attente) refuser(v);
          break;
        case "saisie":
          if (Math.floor(v.t / 3) !== Math.floor((v.t - dt) / 3)) dire(v, SAISIE[Math.floor(v.t / 3) % SAISIE.length]!);
          if (v.t >= PAUSE_SAISIE) {
            dire(v, "Au plaisir !");
            phase(v, "depart");
          }
          break;
        case "depart":
          if (marcher(v, ENTREE, dt)) partir();
          break;
      }
    }

    if ((seconde += dt) < 1) return;
    seconde = 0;
    if (etat.saisie && etat.saisie.restant <= 0) restituer();
    // Plus d'échéance tant que l'huissier est en route.
    if (etat.pret && etat.pret.dans <= 0 && visite?.motif !== "saisie") echeance();
    if (!visite && !etat.pret && !etat.saisie && joueurs().length > 0) {
      decouvert = solde512() < 0 ? decouvert + 1 : 0;
      if (decouvert >= REGLAGES.delaiDecouvert && retour <= 0) {
        decouvert = 0;
        if (etat.refus >= REGLAGES.refusMax) arriver("saisie");
        else arriver("offre");
      }
    }
    publier();
    if ((etat.pret || etat.saisie) && ++sauvegarde >= 10) {
      sauvegarde = 0;
      sauver(); // les comptes à rebours, de temps en temps
    }
  });
}
