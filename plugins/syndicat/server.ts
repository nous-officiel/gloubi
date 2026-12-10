/**
 * Le syndicat. Dès que `minimumGrevistes` joueurs sont en grève (plugin salaires), une
 * manif démarre : un cortège de manifestants à pancartes tourne autour de la table des
 * négociations, en travers du chemin du contrôleur fiscal (qui ne passe pas un piquet
 * de grève : voir `controleur-fiscal:barrage`).
 * Un joueur qui n'est pas en grève peut négocier à la table (touche E) :
 *  - accorder la prime exceptionnelle demandée : payée tout de suite par la banque et
 *    passée en compta (641/645 → 431/512), fin de la manif et trêve de 10 minutes ;
 *  - refuser : le mouvement se durcit (renforts, prime demandée +50 %).
 * La manif se disperse aussi d'elle-même quand il n'y a plus assez de grévistes.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import "./types.js";

import { CENTRE, PORTEE_TABLE, REGLAGES, RX, RZ } from "./regles.js";

export { CENTRE, PORTEE_TABLE, REGLAGES, RX, RZ };
const CONTROLE = 1; // secondes entre deux comptages des grévistes
const CHANT = 6;

export const SLOGANS = [
  "PAYEZ LES 421 !",
  "NI DIEU NI DOTATION",
  "LE 431 C'EST NOUS",
  "BRUT ≠ NET : SCANDALE",
  "DU CRÉDIT AU 512 !",
  "ÉQUILIBRÉE, MA COLÈRE",
  "LETTRÉS MAIS PAS PAYÉS",
  "PAS DE PAIE, PAS DE GLOUBI",
  "EXTOURNEZ LA DIRECTION",
  "TOUS ENSEMBLE EN 421",
  "AMORTIS PAR LE TRAVAIL",
  "LE PATRON AU 6712 !",
];
const CHANTS = [
  "Ce qu'on veut ? Nos salaires ! Quand ? Maintenant !",
  "Et un, et deux, et trois pour cent !",
  "So-so-so, solidarité avec les comptes 421 !",
  "Des sous ! Des sous ! Pour les gloubis de partout !",
  "Pas de prime ? Pas de Gloubi !",
  "La compta est à nous, pas aux actionnaires !",
];
const BARRAGE = [
  "Un piquet de grève ? Je ne traverse pas ça.",
  "Laissez passer l'administration fiscale !",
  "Messieurs, je suis en mission. Poussez-vous.",
  "Je vais attendre que ça se tasse…",
  "C'est une manifestation déclarée, au moins ?",
];

const COULEURS = ["#2f4fa8", "#3a5fc0", "#24408a", "#c43b2b", "#3f6b3a", "#5a5a5a"];
/** Pièces d'un manifestant, relatives au corps, dans son repère (+z = devant). */
const PIECES = [
  { dx: 0, dy: 0.9, dz: 0, shape: { kind: "sphere", sx: 0.5, sy: 0.5, sz: 0.5, color: "#e8c39e" } }, // tête
  { dx: 0.35, dy: 1.0, dz: 0.1, shape: { kind: "box", sx: 0.06, sy: 1.5, sz: 0.06, color: "#7a5230" } }, // manche
  { dx: 0.35, dy: 1.85, dz: 0.1, shape: { kind: "box", sx: 1.1, sy: 0.6, sz: 0.05, color: "#f4f1e6" }, pancarte: true }, // panneau
];
const CORPS = (couleur: string) => ({ kind: "cylinder", sx: 0.7, sy: 1.2, sz: 0.7, color: couleur });
const HAUTEUR = 0.6;

interface Manifestant {
  racine: string;
  pieces: string[];
  /** Position sur l'ovale (radians). */
  theta: number;
}

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const auHasard = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;

export default function setup(ctx: ServerContext) {
  const pancartes = ctx.defineComponent("pancarte", { slogan: "string" });
  const negociations = ctx.defineComponent("negociation", {
    etat: { type: "string", default: "calme" },
    prime: "uint32",
    grevistes: "uint8",
    durcissement: "uint8",
  });
  const stats = ctx.store.get<{ manifs: number; accords: number; primes: number }>("stats") ?? { manifs: 0, accords: 0, primes: 0 };
  let table: string | undefined;
  let cortege: Manifestant[] = [];
  let treve = 0;
  let controle = 0;
  let chant = 0;

  const etat = () => (table ? negociations.get(table) : undefined);
  // Relance de prestige (plugin progression) : les compteurs repartent de zéro.
  ctx.on("progression:relance", () => {
    Object.assign(stats, { manifs: 0, accords: 0, primes: 0 });
    ctx.store.set("stats", stats);
  });
  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";
  const grevistes = () => ctx.world.query("player").filter((id) => ctx.component("salarie")?.get(id)?.greve);
  const annoncer = (texte: string, type: string) => ctx.broadcast("annonce", { texte, type });

  ctx.on("world:ready", () => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const bodies = ctx.component("body");
    const objet = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, solide = true) => {
      const id = ctx.world.create();
      t.add(id, { x, y, z });
      shapes?.add(id, { kind: "box", sx, sy, sz, color });
      if (solide) bodies?.add(id, { shape: "box", sx, sy, sz, mass: 0 });
      return id;
    };
    table = objet(CENTRE.x, 0.4, CENTRE.z, 2, 0.8, 1, "#8b5a2b");
    negociations.add(table, { etat: "calme", prime: REGLAGES.prime });
    objet(CENTRE.x - 0.7, 1.3, CENTRE.z, 0.06, 1, 0.06, "#444444", false); // hampe
    objet(CENTRE.x - 0.4, 1.6, CENTRE.z, 0.6, 0.4, 0.03, "#c62828", false); // drapeau rouge
  });

  // ---------------------------------------------------------------- cortège
  const placer = (m: Manifestant) => {
    const t = ctx.component("transform")!;
    const x = CENTRE.x + RX * Math.cos(m.theta);
    const z = CENTRE.z + RZ * Math.sin(m.theta);
    // Tangente de l'ovale (sens de la marche), pour orienter le bonhomme.
    const angle = Math.atan2(-RX * Math.sin(m.theta), RZ * Math.cos(m.theta));
    const [s, c] = [Math.sin(angle / 2), Math.cos(angle / 2)];
    const sauts = Math.abs(Math.sin(m.theta * 9)) * 0.12; // on piétine
    const r = t.get(m.racine);
    if (r) Object.assign(r, { x, y: HAUTEUR + sauts, z, qx: 0, qy: s, qz: 0, qw: c });
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    PIECES.forEach((p, i) => {
      const e = t.get(m.pieces[i]!);
      if (e) Object.assign(e, { x: x + p.dx * cos + p.dz * sin, y: HAUTEUR + sauts + p.dy, z: z - p.dx * sin + p.dz * cos, qx: 0, qy: s, qz: 0, qw: c });
    });
  };

  const recruter = (n: number) => {
    const t = ctx.component("transform")!;
    const shapes = ctx.component("shape");
    const total = cortege.length + n;
    for (let i = 0; i < n; i++) {
      const creer = (shape: Record<string, unknown>) => {
        const id = ctx.world.create();
        t.add(id, { x: CENTRE.x, y: HAUTEUR, z: CENTRE.z });
        shapes?.add(id, shape as never);
        return id;
      };
      const racine = creer(CORPS(auHasard(COULEURS)));
      const pieces = PIECES.map((p) => {
        const id = creer(p.shape);
        if (p.pancarte) pancartes.add(id, { slogan: SLOGANS[(cortege.length + i) % SLOGANS.length]! });
        return id;
      });
      cortege.push({ racine, pieces, theta: 0 });
    }
    // On répartit tout le monde régulièrement sur l'ovale.
    const depart = cortege[0]?.theta ?? 0;
    cortege.forEach((m, i) => {
      m.theta = depart - (i * 2 * Math.PI) / total;
      placer(m);
    });
  };

  const disperser = () => {
    for (const m of cortege) for (const id of [m.racine, ...m.pieces]) ctx.world.destroy(id);
    cortege = [];
  };

  // ---------------------------------------------------------------- déroulé
  const debut = (n: number) => {
    const e = etat()!;
    e.etat = "manif";
    e.prime = REGLAGES.prime;
    e.durcissement = 0;
    e.grevistes = n;
    recruter(REGLAGES.manifestants);
    stats.manifs++;
    ctx.store.set("stats", stats);
    chant = 0;
    annoncer(`📣 MANIF ! ${n} grévistes descendent dans la rue. Le syndicat réclame ${euros(e.prime)} de prime par gréviste. Négociation à la table au drapeau rouge.`, "debut");
    ctx.emit("syndicat:manif", { evenement: "debut" });
  };

  const fin = (evenement: "accord" | "dispersion", texte: string, par?: string) => {
    const e = etat()!;
    disperser();
    e.etat = evenement === "accord" ? "treve" : "calme";
    treve = evenement === "accord" ? REGLAGES.treve : 0;
    annoncer(texte, evenement);
    ctx.emit("syndicat:manif", { evenement, par });
  };

  ctx.on("tick", ({ dt }) => {
    const e = etat();
    if (!e) return;
    if (cortege.length > 0) {
      const dtheta = (REGLAGES.vitesse * dt) / ((RX + RZ) / 2);
      for (const m of cortege) {
        m.theta += dtheta;
        placer(m);
      }
    }
    if (e.etat === "treve") {
      treve -= dt;
      if (treve <= 0) e.etat = "calme";
    }
    if (e.etat === "manif" && (chant += dt) >= CHANT) {
      chant = 0;
      ctx.broadcast("chant", { texte: auHasard(CHANTS) });
    }
    if ((controle += dt) < CONTROLE) return;
    controle = 0;
    const n = grevistes().length;
    if (e.etat === "manif") e.grevistes = n;
    if (e.etat === "calme" && n >= REGLAGES.minimumGrevistes) debut(n);
    else if (e.etat === "manif" && n < REGLAGES.minimumGrevistes) fin("dispersion", "Les grévistes ont été payés : la manif se disperse dans le calme. Le syndicat reste vigilant.");
  });

  // Le cortège barre la route du contrôleur fiscal.
  ctx.on("controleur-fiscal:barrage", (b) => {
    if (etat()?.etat !== "manif") return;
    if (b.x >= CENTRE.x - RX - 1.5 && b.x <= CENTRE.x + RX + 1.5 && Math.abs(b.z - CENTRE.z) <= RZ + 1.5) b.bloque = auHasard(BARRAGE);
  });

  // ---------------------------------------------------------------- négociation
  /** Le joueur peut-il négocier ? Sinon, la raison. */
  const peutNegocier = (from: string): string | undefined => {
    const e = etat();
    if (e?.etat !== "manif") return "Il n'y a personne à la table : pas de manif en cours.";
    const t = ctx.component("transform")?.get(from);
    if (!t || Math.hypot(t.x - CENTRE.x, t.z - CENTRE.z) > PORTEE_TABLE + 0.5) return "Approche-toi de la table des négociations.";
    if (ctx.component("salarie")?.get(from)?.greve) return "Tu es en grève : tu ne peux pas négocier avec toi-même !";
    return undefined;
  };

  ctx.onMessage("accorder", z.object({}), (from) => {
    const refus = peutNegocier(from);
    if (refus) return ctx.sendTo(from, "reponse", { ok: false, message: refus });
    const e = etat()!;
    const n = Math.max(1, grevistes().length);
    const brut = e.prime * n;
    const salariales = Math.round(brut * REGLAGES.salariales);
    const patronales = Math.round(brut * REGLAGES.patronales);
    const nom = nomDe(from);
    const d: GameEvents["compta:enregistrer"] = {
      auteur: nom,
      saisie: {
        journal: "BQ",
        date: aujourdhui(),
        piece: `PRIME${String(stats.accords + 1).padStart(3, "0")}`,
        libelle: `Protocole de fin de conflit : prime exceptionnelle (${n} grévistes)`,
        lignes: [
          { compte: "641", debit: brut, credit: 0, libelle: "Prime exceptionnelle" },
          { compte: "645", debit: patronales, credit: 0, libelle: "Cotisations patronales sur prime" },
          { compte: "431", debit: 0, credit: salariales + patronales, libelle: "Cotisations sur prime" },
          { compte: "512", debit: 0, credit: brut - salariales, libelle: "Prime versée" },
        ],
      },
    };
    ctx.emit("compta:enregistrer", d);
    if (!d.resultat?.ok) {
      return ctx.sendTo(from, "reponse", { ok: false, message: `La compta refuse le versement : ${d.resultat && !d.resultat.ok ? d.resultat.erreur : "compta absente"}.` });
    }
    stats.accords++;
    stats.primes += brut;
    ctx.store.set("stats", stats);
    ctx.sendTo(from, "reponse", { ok: true, message: "Protocole signé. La prime est passée en compta." });
    fin(
      "accord",
      `🤝 ${nom} signe le protocole de fin de conflit : ${euros(e.prime)} de prime pour ${n} grévistes (coût ${euros(brut + patronales)}). Trêve de ${Math.round(REGLAGES.treve / 60)} minutes… mais il faudra quand même verser les salaires !`,
      nom,
    );
  });

  ctx.onMessage("refuser", z.object({}), (from) => {
    const refus = peutNegocier(from);
    if (refus) return ctx.sendTo(from, "reponse", { ok: false, message: refus });
    const e = etat()!;
    e.durcissement++;
    e.prime = Math.round((e.prime * 1.5) / 100) * 100;
    const renforts = Math.min(REGLAGES.renfort, REGLAGES.maxManifestants - cortege.length);
    if (renforts > 0) recruter(renforts);
    const nom = nomDe(from);
    ctx.sendTo(from, "reponse", { ok: true, message: "Refusé. Le syndicat claque la porte." });
    annoncer(`✊ ${nom} refuse de négocier ! Le mouvement se durcit${renforts > 0 ? ` (${renforts} renforts)` : ""} : le syndicat réclame maintenant ${euros(e.prime)} par gréviste.`, "refus");
    ctx.emit("syndicat:manif", { evenement: "refus", par: nom });
  });
}
