/**
 * Les affaires de la Place : quatre emplacements à acheter avec les euros de la banque de
 * l'entreprise (compte 512 de GloubiCompta). Une fois achetée, une affaire remplit sa caisse toute
 * seule, même quand personne n'est connecté (8 h de recette au plus) ; un joueur vient la vider (E)
 * et la recette arrive à la banque, passée en compta (512 / 706 ou 707 + 44571).
 *
 * - L'achat est une immobilisation : 215 + 44566 / 512, inscrite au registre (amortie en 5 ans).
 * - Le distributeur se recharge (E) : il ne vend que 30 minutes après chaque recharge.
 * - La cabine est vandalisée de temps en temps (une fois par heure en moyenne) : il faut la réparer.
 * - Le stand de soupe consomme des gloubis de la marmite commune (plugin idle).
 * - Le panneau publicitaire ne demande rien.
 *
 * L'état est commun à tous (ce sont les biens de l'entreprise), rangé sous la clé "etat". Une
 * relance de prestige (plugin progression) remet tout en vente, comme la compta repart de zéro.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../compta/types.js";
import type {} from "../progression/types.js";
import {
  type Affaire, AFFAIRES, affaire, aVider, avancer, type EtatAffaire, eur, htTva, lireEtat, REGLES, saisieAchat, saisieRecette,
} from "./regles.js";
import "./types.js";

interface Piece {
  x: number;
  y: number;
  z: number;
  kind?: string;
  sx: number;
  sy?: number;
  sz?: number;
  color: string;
  glow?: number;
  solide?: boolean;
}

/** Les pièces d'une affaire, en coordonnées locales (façade vers +z, qui regarde le centre de la Place). */
function pieces(a: Affaire): Piece[] {
  const c = a.couleur;
  switch (a.cle) {
    case "distributeur":
      return [
        { x: 0, y: 1.05, z: 0, sx: 1.3, sy: 2.1, sz: 0.9, color: c },
        { x: -0.15, y: 1.3, z: 0.46, sx: 0.85, sy: 1.15, sz: 0.04, color: "#ffe9a8", glow: 0.5, solide: false },
        { x: 0.45, y: 1.35, z: 0.46, sx: 0.2, sy: 0.5, sz: 0.04, color: "#222222", solide: false },
        { x: -0.15, y: 0.45, z: 0.46, sx: 0.85, sy: 0.25, sz: 0.04, color: "#1a1a1a", solide: false },
        { x: 0, y: 2.16, z: 0.2, sx: 1.3, sy: 0.12, sz: 0.5, color: "#ffffff", glow: 0.3, solide: false },
      ];
    case "cabine":
      return [
        { x: 0, y: 1.25, z: 0, sx: 1.2, sy: 2.5, sz: 1.2, color: c },
        { x: 0, y: 1.45, z: 0.61, sx: 0.8, sy: 1.6, sz: 0.04, color: "#bfe3ff", glow: 0.35, solide: false },
        { x: 0.61, y: 1.45, z: 0, sx: 0.04, sy: 1.6, sz: 0.8, color: "#bfe3ff", glow: 0.35, solide: false },
        { x: -0.61, y: 1.45, z: 0, sx: 0.04, sy: 1.6, sz: 0.8, color: "#bfe3ff", glow: 0.35, solide: false },
        { x: 0, y: 2.58, z: 0, sx: 1.35, sy: 0.16, sz: 1.35, color: "#1f3570" },
        { x: 0, y: 2.78, z: 0, kind: "sphere", sx: 0.3, color: "#ffd166", glow: 0.9, solide: false },
      ];
    case "soupe":
      return [
        { x: 0, y: 0.5, z: 0.3, sx: 2.6, sy: 1.0, sz: 1.0, color: c },
        { x: 0, y: 1.02, z: 0.3, sx: 2.7, sy: 0.06, sz: 1.1, color: "#f6eedb", solide: false },
        { x: -1.2, y: 1.2, z: -0.35, kind: "cylinder", sx: 0.12, sy: 2.4, color: "#6b4426" },
        { x: 1.2, y: 1.2, z: -0.35, kind: "cylinder", sx: 0.12, sy: 2.4, color: "#6b4426" },
        { x: 0, y: 2.45, z: 0.1, sx: 2.9, sy: 0.12, sz: 1.6, color: "#ffd166" },
        { x: 0, y: 1.3, z: 0.25, kind: "cylinder", sx: 0.8, sy: 0.5, color: "#3e3350", solide: false },
        { x: 0, y: 1.58, z: 0.25, kind: "cylinder", sx: 0.7, sy: 0.04, color: "#c77dff", glow: 0.8, solide: false },
      ];
    default: // le panneau
      return [
        { x: -2.6, y: 2.5, z: 0, kind: "cylinder", sx: 0.3, sy: 5, color: "#5a5a5a" },
        { x: 2.6, y: 2.5, z: 0, kind: "cylinder", sx: 0.3, sy: 5, color: "#5a5a5a" },
        { x: 0, y: 5.8, z: 0, sx: 6.6, sy: 3.4, sz: 0.25, color: c },
        { x: 0, y: 5.8, z: 0.13, sx: 6.2, sy: 3.0, sz: 0.02, color: "#fbf6ea", solide: false },
      ];
  }
}

export default function setup(ctx: ServerContext) {
  const affaireC = ctx.defineComponent("affaire", {
    cle: "string",
    achetee: "boolean",
    caisse: "float64",
    stock: "float32",
    panne: "boolean",
    arret: "boolean",
  });

  const maintenant = Date.now();
  const lu = ctx.store.get<Record<string, unknown>>("etat") ?? {};
  const etats: Record<string, EtatAffaire> = {};
  for (const a of AFFAIRES) etats[a.cle] = lireEtat(lu[a.cle], maintenant);
  const sauver = () => ctx.store.set("etat", etats);
  /** Soupe à l'arrêt faute de gloubis. */
  const arret: Record<string, boolean> = {};

  const nom = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";
  const aujourdhui = () => new Date().toISOString().slice(0, 10);
  const annoncer = (texte: string, ton: "ok" | "info" | "alerte" | "neutre" = "neutre") => ctx.broadcast("annonce", { texte, ton });
  const repondre = (id: string, ok: boolean, texte: string) => ctx.sendTo(id, "reponse", { ok, texte });

  const banque = (): number | null => {
    const d: GameEvents["compta:soldes"] = { comptes: ["512"], soldes: {} };
    ctx.emit("compta:soldes", d);
    return "512" in d.soldes ? d.soldes["512"]! : null;
  };
  const prendreGloubis = (n: number) => {
    const d = { gloubis: n, ok: false };
    ctx.emit("idle:payer", d);
    return d.ok === true;
  };
  const tourner = (a: Affaire, quand: number) => {
    const e = etats[a.cle]!;
    const avant = e.at;
    const gain = avancer(a, e, quand, prendreGloubis);
    if (a.entretien === "gloubis" && e.achetee && quand > avant) arret[a.cle] = gain <= 0 && e.caisse < a.parHeure * REGLES.caisseHeures;
  };

  // ---------------------------------------------------------------- le monde
  const entites: Record<string, string> = {};
  const decors: Record<string, string[]> = {};

  function poser(a: Affaire, p: Piece): string {
    const angle = Math.atan2(-a.x, -a.z); // la façade regarde le centre de la Place
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const id = ctx.world.create();
    const kind = p.kind ?? "box";
    const sz = p.sz ?? p.sx;
    ctx.component("transform")!.add(id, {
      x: a.x + p.x * cos + p.z * sin,
      y: p.y,
      z: a.z - p.x * sin + p.z * cos,
      qx: 0,
      qy: Math.sin(angle / 2),
      qz: 0,
      qw: Math.cos(angle / 2),
    });
    ctx.component("shape")?.add(id, { kind, sx: p.sx, sy: p.sy ?? p.sx, sz, color: p.color, glow: p.glow ?? 0 });
    if ((p.solide ?? true) && (kind === "box" || kind === "cylinder")) ctx.component("body")?.add(id, { shape: kind, sx: p.sx, sy: p.sy ?? p.sx, sz, mass: 0 });
    return id;
  }

  /** Construit (ou démolit) le bâtiment d'une affaire selon qu'elle est achetée. */
  function construire(a: Affaire) {
    for (const id of decors[a.cle] ?? []) ctx.world.destroy(id);
    decors[a.cle] = etats[a.cle]!.achetee ? pieces(a).map((p) => poser(a, p)) : [];
  }

  const synchroniser = () => {
    for (const a of AFFAIRES) {
      const id = entites[a.cle];
      const c = id ? affaireC.get(id) : undefined;
      if (!c) continue;
      const e = etats[a.cle]!;
      c.achetee = e.achetee;
      c.caisse = Math.floor(e.caisse);
      c.stock = Math.round(e.stock);
      c.panne = e.panne;
      c.arret = arret[a.cle] === true;
    }
  };

  ctx.on("world:ready", () => {
    for (const a of AFFAIRES) {
      // L'emplacement : une dalle ronde, et l'entité qui porte l'état (là où l'on appuie sur E).
      const dalle = ctx.world.create();
      ctx.component("transform")!.add(dalle, { x: a.x, y: 0.03, z: a.z });
      ctx.component("shape")?.add(dalle, { kind: "cylinder", sx: 3.6, sy: 0.06, sz: 3.6, color: "#cfc6b8", glow: 0 });
      const id = ctx.world.create();
      ctx.component("transform")!.add(id, { x: a.x, y: 0, z: a.z });
      affaireC.add(id, { cle: a.cle, achetee: false, caisse: 0, stock: 0, panne: false, arret: false });
      entites[a.cle] = id;
      tourner(a, Date.now()); // ce qui s'est passé pendant que le serveur était éteint
      construire(a);
    }
    synchroniser();
    sauver();
  });

  // ---------------------------------------------------------------- les actions
  const pres = (id: string, a: Affaire) => {
    const t = ctx.component("transform")?.get(id);
    return !!t && Math.hypot(t.x - a.x, t.z - a.z) <= REGLES.portee + 1.5 && Math.abs(t.y) < 4;
  };

  /** Une action sur une affaire : vérifie la présence, fait tourner la caisse, puis applique. */
  function action(from: string, cle: string, fn: (a: Affaire, e: EtatAffaire) => string | void) {
    const a = affaire(cle);
    if (!a) return;
    if (!pres(from, a)) return repondre(from, false, "Approche-toi de l'affaire.");
    tourner(a, Date.now());
    const r = fn(a, etats[a.cle]!);
    if (typeof r === "string") {
      repondre(from, true, r);
      sauver();
    }
    synchroniser();
  }

  ctx.onMessage("acheter", z.object({ cle: z.string().max(30) }), (from, { cle }) => {
    action(from, cle, (a, e) => {
      if (e.achetee) return void repondre(from, false, "Elle appartient déjà à l'entreprise.");
      const solde = banque();
      if (solde === null) return void repondre(from, false, "Le logiciel de compta n'est pas là : achat impossible.");
      if (solde < a.prix) return void repondre(from, false, `La banque de l'entreprise n'a que ${eur(solde)} : il faut ${eur(a.prix)}. Vendez des gloubi coins, ou laissez venir le banquier : quand la banque est à découvert, son prêt la remet à au moins 1 000 €.`);
      const qui = nom(from);
      const d: GameEvents["compta:enregistrer"] = { saisie: saisieAchat(a, aujourdhui(), qui), auteur: "Affaires" };
      ctx.emit("compta:enregistrer", d);
      if (!d.resultat) return void repondre(from, false, "Le logiciel de compta n'est pas là : achat impossible.");
      if (!d.resultat.ok) return void repondre(from, false, `La compta refuse l'achat : ${d.resultat.erreur}`);
      const im: GameEvents["compta:immobiliser"] = {
        immo: { libelle: a.nom, compte: REGLES.compteImmo, miseEnService: aujourdhui(), valeur: htTva(a.prix).ht, duree: REGLES.dureeAmort, mode: "lineaire" },
        auteur: "Affaires",
      };
      ctx.emit("compta:immobiliser", im);
      if (im.resultat && !im.resultat.ok) ctx.log(`immobilisation non inscrite : ${im.resultat.erreur}`);
      Object.assign(e, { achetee: true, caisse: 0, stock: a.entretien === "recharge" ? REGLES.rechargeMin * 60 : 0, panne: false, at: Date.now() });
      construire(a);
      ctx.emit("affaires:achat", { cle: a.cle, par: qui, prix: a.prix });
      annoncer(`${a.emoji} ${qui} achète ${a.nom} pour ${eur(a.prix)}. Elle rapporte ${eur(a.parHeure)} par heure.`, "ok");
      return `${a.nom} est à l'entreprise (${eur(a.prix)} pris à la banque). Reviens vider sa caisse.`;
    });
  });

  ctx.onMessage("vider", z.object({ cle: z.string().max(30) }), (from, { cle }) => {
    action(from, cle, (a, e) => {
      if (!e.achetee) return;
      const montant = aVider(e);
      if (!montant) return void repondre(from, false, `La caisse est presque vide (${eur(e.caisse)}). Il faut au moins ${eur(REGLES.videMin)}.`);
      const qui = nom(from);
      const d: GameEvents["compta:enregistrer"] = { saisie: saisieRecette(a, montant, aujourdhui(), qui), auteur: "Affaires" };
      ctx.emit("compta:enregistrer", d);
      if (!d.resultat) return void repondre(from, false, "Le logiciel de compta n'est pas là : la caisse reste pleine.");
      if (!d.resultat.ok) return void repondre(from, false, `La compta refuse la recette : ${d.resultat.erreur}`);
      e.caisse -= montant;
      ctx.emit("affaires:recette", { cle: a.cle, par: qui, montant });
      annoncer(`${a.emoji} ${qui} vide la caisse : ${a.nom}, +${eur(montant)} à la banque.`, "ok");
      return `+${eur(montant)} à la banque de l'entreprise.`;
    });
  });

  ctx.onMessage("recharger", z.object({ cle: z.string().max(30) }), (from, { cle }) => {
    action(from, cle, (a, e) => {
      if (!e.achetee || a.entretien !== "recharge") return;
      if (e.stock > REGLES.rechargeMin * 60 - 60) return void repondre(from, false, "Il est déjà plein.");
      e.stock = REGLES.rechargeMin * 60;
      return `Rechargé : il vend pendant ${REGLES.rechargeMin} minutes.`;
    });
  });

  ctx.onMessage("reparer", z.object({ cle: z.string().max(30) }), (from, { cle }) => {
    action(from, cle, (a, e) => {
      if (!e.achetee || a.entretien !== "panne") return;
      if (!e.panne) return void repondre(from, false, "Elle marche très bien.");
      e.panne = false;
      annoncer(`🔧 ${nom(from)} répare ${a.nom}.`, "info");
      return "Réparée : elle rapporte de nouveau.";
    });
  });

  // ---------------------------------------------------------------- le temps qui passe
  let depuis = 0;
  let depuisSauvegarde = 0;
  ctx.on("tick", ({ dt }) => {
    depuis += dt;
    depuisSauvegarde += dt;
    if (depuis < 1) return;
    depuis = 0;
    const quand = Date.now();
    for (const a of AFFAIRES) {
      const e = etats[a.cle]!;
      const panne = e.panne;
      tourner(a, quand);
      if (!panne && e.panne) annoncer(`☎️ ${a.nom} a été vandalisée : elle ne rapporte plus rien. Allez la réparer (E) !`, "alerte");
    }
    synchroniser();
    if (depuisSauvegarde >= 10) {
      depuisSauvegarde = 0;
      sauver();
    }
  });

  // Relance de prestige (plugin progression) : la compta repart de zéro, les affaires sont remises en vente.
  ctx.on("progression:relance", () => {
    for (const a of AFFAIRES) {
      etats[a.cle] = lireEtat(undefined, Date.now());
      arret[a.cle] = false;
      construire(a);
    }
    synchroniser();
    sauver();
  });
}
