/**
 * Le contrôleur fiscal. De temps en temps (et seulement s'il y a du monde), un
 * monsieur en costume entre par la gauche de l'arène, marche jusqu'au service
 * compta, épluche les comptes (via l'événement `compta:audit` du plugin compta),
 * colle une amende (passée en comptabilité : 6712 / 447), puis repart.
 * Le toucher pendant sa visite, c'est une tentative de corruption : amende en plus.
 * Ce qu'il fait à chaque instant (entrer en douce, trotter, jubiler, détaler…) est dans
 * `controleur.geste` : le client joue l'animation correspondante (gestes.ts).
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { DUREE_SCAN, GESTES, GROSSE_AMENDE, type Geste } from "./gestes.js";
import type {} from "../progression/types.js";
import "./types.js";

export const ENTREE = { x: -19, z: 7 };
export const BUREAU = { x: 0, z: 7.2 };
export const SORTIE = { x: 19, z: 7 };
export const VITESSE = GESTES.marche.vitesse; // unités par seconde
export const PREMIERE_VISITE = 90; // secondes après l'arrivée du premier joueur
export const ENTRE_VISITES: [number, number] = [240, 420];
const EXAMEN = 7;
const VERDICT = 7;
const PORTEE_CONTACT = 1.05;
/** Secondes passées bloqué (voir `controleur-fiscal:barrage`) avant d'abandonner. */
export const PATIENCE_BARRAGE = 40;

/** Amende (centimes) selon le constat de la compta ; `montant` = somme en jeu. */
export const BAREME: Record<string, (montant: number) => number> = {
  vide: () => 20_000,
  integrite: () => 50_000,
  attente: (m) => 10_000 + Math.round(m * 0.05),
  tva: (m) => Math.max(8_000, Math.round(m * 0.1)),
  decouvert: () => 0,
  cloture: () => 15_000,
  dotations: () => 5_000,
  impaye: (m) => Math.max(3_000, Math.round(m * 0.1)),
  corruption: () => 15_000,
};

const REPLIQUES: Record<string, string> = {
  vide: "Pas une seule écriture ? Vous vivez d'amour et d'eau fraîche ?",
  integrite: "Votre livre ne tient pas debout. Moi, si.",
  attente: "Le compte 471 n'est pas un placard à balais.",
  tva: "La TVA, ça se reverse. Même dans un jeu vidéo.",
  decouvert: "Un découvert ? Je note, je note…",
  cloture: "Un exercice fini, ça se clôture. Comme une porte.",
  dotations: "Vos ordinateurs ne s'amortissent pas tout seuls.",
  impaye: "Et les amendes de la dernière fois ? Majoration !",
  corruption: "On ne serre pas la main d'un agent en service.",
};
const ARRIVEE = ["Contrôle fiscal, bonjour.", "Que personne ne touche aux écritures.", "J'ai tout mon temps. Vous, moins.", "Préparez les pièces justificatives."];
const EXAMEN_TEXTES = ["Voyons ce grand livre…", "Hmm. Hmm hmm.", "Intéressant… très intéressant…", "Et ça, c'est quoi ?"];
const PROPRE = "Rien à redire. C'est presque suspect. Au revoir.";

export interface LigneVerdict {
  code: string;
  constat: string;
  replique: string;
  amende: number;
}
export interface Verdict {
  lignes: LigneVerdict[];
  total: number;
  /** L'amende a-t-elle pu être passée en comptabilité ? */
  enregistree: boolean;
  erreur?: string;
}

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Hauteur du centre du corps : le client pose les pieds du modèle 0,7 plus bas. */
const HAUTEUR_CORPS = 0.7;

interface Visite {
  racine: string;
  x: number;
  z: number;
  angle: number;
  phase: "arrivee" | "examen" | "verdict" | "depart";
  t: number;
  /** id joueur → nom, pour ceux qui l'ont touché. */
  corrompus: Map<string, string>;
  /** Secondes passées bloqué par un barrage. */
  bloque: number;
  sortie: { x: number; z: number };
}

export default function setup(ctx: ServerContext) {
  const controleurs = ctx.defineComponent("controleur", { phase: { type: "string", default: "arrivee" }, message: "string", geste: { type: "string", default: "scan" } });
  const stats = ctx.store.get<{ visites: number; amendes: number }>("stats") ?? { visites: 0, amendes: 0 };
  let visite: Visite | undefined;
  let attente = PREMIERE_VISITE;

  const joueurs = () => ctx.world.query("player", "transform");
  const tirerAttente = () => ENTRE_VISITES[0] + Math.random() * (ENTRE_VISITES[1] - ENTRE_VISITES[0]);

  const placer = (v: Visite) => {
    const t = ctx.component("transform")!;
    const [s, c] = [Math.sin(v.angle / 2), Math.cos(v.angle / 2)];
    Object.assign(t.get(v.racine)!, { x: v.x, y: HAUTEUR_CORPS, z: v.z, qx: 0, qy: s, qz: 0, qw: c });
  };

  const geste = (v: Visite, g: Geste) => {
    const c = controleurs.get(v.racine);
    if (c && c.geste !== g) c.geste = g;
  };

  const dire = (v: Visite, message: string) => {
    const c = controleurs.get(v.racine);
    if (c) c.message = message;
  };

  const phase = (v: Visite, p: Visite["phase"]) => {
    v.phase = p;
    v.t = 0;
    const c = controleurs.get(v.racine);
    if (c) c.phase = p;
  };

  function arriver() {
    const racine = ctx.world.create();
    ctx.component("transform")!.add(racine, { x: ENTREE.x, y: HAUTEUR_CORPS, z: ENTREE.z });
    const v: Visite = { racine, x: ENTREE.x, z: ENTREE.z, angle: Math.PI / 2, phase: "arrivee", t: 0, corrompus: new Map(), bloque: 0, sortie: SORTIE };
    controleurs.add(racine, { phase: "arrivee", message: ARRIVEE[0]!, geste: "scan" });
    placer(v);
    visite = v;
    ctx.log("le contrôleur fiscal arrive");
  }

  function partir() {
    if (!visite) return;
    ctx.world.destroy(visite.racine);
    visite = undefined;
    attente = tirerAttente();
  }

  /** Avance vers `cible` à l'allure du geste ; vrai une fois arrivé. */
  const marcher = (v: Visite, cible: { x: number; z: number }, dt: number, g: Geste) => {
    geste(v, g);
    const dx = cible.x - v.x;
    const dz = cible.z - v.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const pas = Math.min(d, GESTES[g].vitesse * dt);
    v.x += (dx / d) * pas;
    v.z += (dz / d) * pas;
    v.angle = Math.atan2(dx, dz);
    placer(v);
    return false;
  };

  /** Repousse quiconque touche le contrôleur, et le note pour corruption. */
  const contacts = (v: Visite) => {
    const t = ctx.component("transform")!;
    for (const id of joueurs()) {
      const p = t.get(id)!;
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d > PORTEE_CONTACT || Math.abs(p.y - HAUTEUR_CORPS) > 1.8) continue;
      const n = d > 0.01 ? [dx / d, dz / d] : [1, 0];
      ctx.emit("physics:impulse", { id, x: n[0]! * 7, y: 3, z: n[1]! * 7 });
      if (v.corrompus.has(id)) continue;
      const nom = ctx.component("player")?.get(id)?.name ?? "quelqu'un";
      v.corrompus.set(id, nom);
      dire(v, `${nom} ! On ne touche pas un agent de l'administration !`);
    }
  };

  function rendreVerdict(v: Visite): Verdict {
    const d = { constats: [] as Array<{ code: string; message: string; montant?: number }> };
    ctx.emit("compta:audit", d);
    const lignes: LigneVerdict[] = d.constats.map((c) => ({
      code: c.code,
      constat: c.message,
      replique: REPLIQUES[c.code] ?? "Je note.",
      amende: (BAREME[c.code] ?? (() => 5_000))(c.montant ?? 0),
    }));
    for (const nom of v.corrompus.values()) {
      lignes.push({ code: "corruption", constat: `${nom} a tenté de serrer la main du contrôleur`, replique: REPLIQUES.corruption!, amende: BAREME.corruption!(0) });
    }
    const total = lignes.reduce((t, l) => t + l.amende, 0);
    const verdict: Verdict = { lignes, total, enregistree: false };
    stats.visites++;
    if (total > 0) {
      const ecriture: GameEvents["compta:enregistrer"] = {
        saisie: {
          journal: "OD",
          date: aujourdhui(),
          piece: `CF${String(stats.visites).padStart(4, "0")}`,
          libelle: `Contrôle fiscal n°${stats.visites} : ${lignes.filter((l) => l.amende > 0).length} infraction(s)`,
          lignes: [
            { compte: "6712", debit: total, credit: 0 },
            { compte: "447", debit: 0, credit: total },
          ],
        },
        auteur: "Contrôleur fiscal",
      };
      ctx.emit("compta:enregistrer", ecriture);
      verdict.enregistree = ecriture.resultat?.ok === true;
      if (ecriture.resultat && !ecriture.resultat.ok) verdict.erreur = ecriture.resultat.erreur;
      if (verdict.enregistree) stats.amendes += total;
    }
    ctx.store.set("stats", stats);
    ctx.emit("controleur-fiscal:verdict", { total, infractions: lignes.map((l) => l.code) });
    if (total === 0) ctx.emit("progression:avance", { id: "controleur-fiscal:propre", valeur: 1 });
    ctx.broadcast("verdict", verdict);
    geste(v, total >= GROSSE_AMENDE ? "triomphe" : total > 0 ? "joie" : "bredouille");
    const n = lignes.filter((l) => l.amende > 0).length;
    dire(v, total > 0 ? `${n} infraction${n > 1 ? "s" : ""}. ${euros(total)} d'amende. Bonne journée !` : lignes.length > 0 ? "Quelques remarques, mais pas d'amende. Pour cette fois." : PROPRE);
    return verdict;
  }

  // Un objectif de la carte (plugin progression) : des comptes assez propres pour un contrôle sans amende.
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "controleur-fiscal:propre",
      titre: "Passer un contrôle fiscal sans amende",
      detail: "Le contrôleur passe de temps en temps au service compta : TVA liquidée, rien en compte d'attente, exercice clôturé…",
      dessin: "M24 8 L62 8 L78 24 L78 92 L24 92 Z M62 8 L62 24 L78 24 M34 36 L56 36 M34 48 L68 48 M36 70 L46 80 L66 56",
    });
  });

  // Relance de prestige (plugin progression) : les compteurs repartent de zéro.
  ctx.on("progression:relance", () => {
    Object.assign(stats, { visites: 0, amendes: 0 });
    ctx.store.set("stats", stats);
  });

  ctx.on("controleur-fiscal:convoquer", () => {
    if (!visite) arriver();
  });

  ctx.on("tick", ({ dt }) => {
    if (!visite) {
      if (joueurs().length === 0) return;
      attente -= dt;
      if (attente <= 0) arriver();
      return;
    }
    const v = visite;
    if (joueurs().length === 0) return partir(); // plus personne à contrôler
    v.t += dt;
    switch (v.phase) {
      case "arrivee": {
        contacts(v);
        const barrage: GameEvents["controleur-fiscal:barrage"] = { x: v.x, z: v.z };
        ctx.emit("controleur-fiscal:barrage", barrage);
        if (barrage.bloque) {
          geste(v, "palabre");
          if (v.bloque === 0 || Math.floor(v.bloque / 4) !== Math.floor((v.bloque + dt) / 4)) dire(v, barrage.bloque);
          v.bloque += dt;
          if (v.bloque >= PATIENCE_BARRAGE) {
            dire(v, "Très bien. Je reviendrai. Avec des renforts.");
            v.sortie = ENTREE; // demi-tour
            phase(v, "depart");
          }
          break;
        }
        if (Math.floor(v.t / 3.5) !== Math.floor((v.t - dt) / 3.5)) dire(v, ARRIVEE[Math.floor(v.t / 3.5) % ARRIVEE.length]!);
        // Il entre en douce, puis trotte (et reprend en trottant après un barrage).
        if (marcher(v, BUREAU, dt, v.t < DUREE_SCAN && v.bloque === 0 ? "scan" : "marche")) {
          v.angle = 0; // face aux écrans (qui, eux, regardent vers -z)
          placer(v);
          phase(v, "examen");
          geste(v, "examen");
          dire(v, EXAMEN_TEXTES[0]!);
        }
        break;
      }
      case "examen":
        contacts(v);
        if (Math.floor(v.t / 1.8) !== Math.floor((v.t - dt) / 1.8)) dire(v, EXAMEN_TEXTES[Math.floor(v.t / 1.8) % EXAMEN_TEXTES.length]!);
        if (v.t >= EXAMEN) {
          v.angle = Math.PI; // il se retourne vers l'arène pour annoncer la nouvelle
          placer(v);
          phase(v, "verdict");
          rendreVerdict(v);
        }
        break;
      case "verdict":
        if (v.t >= VERDICT) phase(v, "depart");
        break;
      case "depart":
        if (marcher(v, v.sortie, dt, v.sortie === ENTREE ? "fuite" : "marche")) partir();
        break;
    }
  });
}
