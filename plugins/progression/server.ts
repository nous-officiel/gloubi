/**
 * Progression : les objectifs de la carte, communs à tous, et le bouton de prestige.
 *
 *  - Au démarrage (et à chaque relance), on demande aux plugins leurs objectifs
 *    (`progression:declarer`). Ils signalent leurs progrès avec `progression:avance`.
 *  - Tout est gardé en base : un objectif fini l'est pour toute la carte.
 *  - À 100 %, un gros bouton rouge sort du socle de l'Île Céleste. Rester 3 s dessus relance la
 *    partie : objectifs à zéro, prestige + 1, et le monde devient plus dur (`difficulte`).
 *    Chaque plugin efface son propre état de partie en écoutant `progression:relance`
 *    (marmite, livre comptable, prêts, paie, records…) : décidé avec Simon le 10 décembre 2026.
 *
 * Ce que le prestige rend plus dur, ici : les dégâts reçus par les joueurs (+25 % par prestige).
 * Ailleurs : chaque plugin lit `progression:difficulte` (le boss : ses points de vie) ou le
 * prestige passé à `progression:declarer` (des cibles plus hautes).
 */
import type { ServerContext } from "@gloubi/server/context";
import { ILES } from "../archipel/lieux.js";
import type {} from "../boss/types.js";
import type {} from "../combat/types.js";
import type {} from "../render/types.js";
import { avancer, complet, degatsJoueurs, dejaAtteint, difficulte, duree, propre, relancer, relire, vue, type Sauvegarde } from "./regles.js";
import type { Etat, Objectif } from "./types.js";
import "./types.js";

const CLE = "partie";
/** Le bouton, sur l'Île Céleste (dessus de l'île : y = ILES.celeste.y), à l'écart des cristaux et des arbres. */
export const BOUTON = { x: ILES.celeste.x + 0.3, y: ILES.celeste.y, z: ILES.celeste.z - 4.6, rayon: 1.15 };
/** Secondes à rester sur le bouton pour relancer. */
export const APPUI_S = 3;

export default function setup(ctx: ServerContext) {
  const comp = ctx.defineComponent("progression", { prestige: "uint16", difficulte: { type: "float32", default: 1 }, faits: "uint16", total: "uint16" });
  const T = () => ctx.component("transform")!;

  const partie: Sauvegarde = relire(ctx.store.get(CLE), Date.now());
  let objectifs: Array<Required<Objectif>> = [];
  const parId = new Map<string, Required<Objectif>>();
  let resume = ""; // l'entité qui porte le composant progression
  let pret = false;
  let sale = true;
  let depuisSync = 0;

  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";
  const etat = (): Etat => vue(partie, objectifs);
  const sauver = () => ctx.store.set(CLE, partie);

  /** Demande la liste aux plugins (cibles selon le prestige du moment). */
  function declarer() {
    const d = { prestige: partie.prestige, difficulte: difficulte(partie.prestige), objectifs: [] as Objectif[] };
    ctx.emit("progression:declarer", d);
    objectifs = [];
    parId.clear();
    for (const brut of d.objectifs) {
      const o = propre(brut);
      if (!o || parId.has(o.id)) continue;
      objectifs.push(o);
      parId.set(o.id, o);
    }
    // Une cible qui a baissé depuis la dernière fois : déjà atteinte.
    for (const o of objectifs) if (dejaAtteint(partie, o)) avancer(partie, o, {}, Date.now());
    ctx.log(`${objectifs.length} objectif(s), prestige ${partie.prestige}`);
  }

  function majResume() {
    const e = etat();
    const c = comp.get(resume);
    if (c) Object.assign(c, { prestige: e.prestige, difficulte: e.difficulte, faits: e.faits, total: e.total });
    majSocle(e);
    sale = true;
  }

  // --- Le socle et le bouton, sur l'Île Céleste --------------------------------------------------------
  let panneau = "";
  let bouton = "";
  /** Temps passé sur le bouton, par joueur. */
  const appuis = new Map<string, number>();

  function poser(p: { x: number; y: number; z: number; kind: string; sx: number; sy: number; sz?: number; color: string; glow?: number; corps?: boolean }) {
    const id = ctx.world.create();
    T().add(id, { x: p.x, y: p.y, z: p.z });
    ctx.component("shape")?.add(id, { kind: p.kind, sx: p.sx, sy: p.sy, sz: p.sz ?? p.sx, color: p.color, glow: p.glow ?? 0 });
    if (p.corps) ctx.component("body")?.add(id, { shape: p.kind, sx: p.sx, sy: p.sy, sz: p.sz ?? p.sx, mass: 0 });
    return id;
  }

  function construireSocle() {
    const { x, y, z } = BOUTON;
    // Une dalle de pierre au ras du sol (on roule dessus), cerclée d'or.
    poser({ x, y: y + 0.04, z, kind: "cylinder", sx: 3.4, sy: 0.08, color: "#d9d4e8" });
    poser({ x, y: y + 0.05, z, kind: "torus", sx: 3.3, sy: 0.12, color: "#e0b04a", glow: 0.4 });
    // Le pupitre derrière, avec son panneau.
    poser({ x, y: y + 1.1, z: z - 2.3, kind: "box", sx: 1.6, sy: 2.2, sz: 0.4, color: "#5b4a8e", corps: true });
    poser({ x, y: y + 2.35, z: z - 2.3, kind: "box", sx: 1.9, sy: 0.3, sz: 0.6, color: "#e0b04a", glow: 0.3 });
    panneau = ctx.world.create();
    T().add(panneau, { x, y: y + 3.6, z: z - 2.3 });
    ctx.component("etiquette")?.add(panneau, { texte: "", taille: 0.7, couleur: "#ffe9a8" });
  }

  function majSocle(e: Etat) {
    if (!pret) return;
    const et = ctx.component("etiquette")?.get(panneau);
    const enAppui = Math.max(0, ...appuis.values());
    const texte = e.bouton
      ? enAppui > 0
        ? `Relance dans ${Math.ceil(APPUI_S - enAppui)}…`
        : `✦ PRESTIGE ${e.prestige + 1} ✦  monte sur le bouton`
      : `Prestige ${e.prestige} · objectifs ${e.faits}/${e.total} (${e.total ? Math.floor((100 * e.faits) / e.total) : 0} %)`;
    if (et && et.texte !== texte) et.texte = texte;
    if (e.bouton && !bouton) sortirBouton();
    if (!e.bouton && bouton) rentrerBouton();
  }

  let boitier = "";
  function sortirBouton() {
    boitier = poser({ x: BOUTON.x, y: BOUTON.y + 0.12, z: BOUTON.z, kind: "cylinder", sx: 2.7, sy: 0.24, color: "#2b2b33" });
    bouton = poser({ x: BOUTON.x, y: BOUTON.y + 0.3, z: BOUTON.z, kind: "cylinder", sx: 2.1, sy: 0.3, color: "#c8102e", glow: 0.25 });
    ctx.component("lumiere")?.add(bouton, { couleur: "#ff3355", portee: 9, intensite: 1.6, dy: 1.5, nuit: false, vacille: false });
    ctx.broadcast("bouton", {});
  }

  function rentrerBouton() {
    ctx.world.destroy(bouton);
    ctx.world.destroy(boitier);
    bouton = boitier = "";
    appuis.clear();
  }

  function relance(id: string) {
    const par = nomDe(id);
    const ancienne = partie.debut;
    relancer(partie, par, Date.now());
    declarer();
    rentrerBouton();
    sauver();
    ctx.emit("progression:relance", { prestige: partie.prestige, par });
    // Tout le monde revient sur la Place (sauf ceux enfermés avec un boss : on ne casse pas leur combat).
    for (const pid of ctx.world.query("player", "transform")) {
      if (ctx.component("enSalle")?.has(pid)) continue;
      Object.assign(T().get(pid)!, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
    }
    ctx.broadcast("relance", { prestige: partie.prestige, par, duree: duree(Date.now() - ancienne) });
    ctx.log(`relance par ${par} : prestige ${partie.prestige}`);
    majResume();
  }

  // --- Événements ---------------------------------------------------------------------------------
  ctx.on("world:ready", () => {
    resume = ctx.world.create();
    comp.add(resume, {});
    construireSocle();
    pret = true;
    declarer();
    sauver();
    majResume();
  });

  ctx.on("progression:avance", (p) => {
    const o = parId.get(p?.id);
    if (!o) return;
    const avant = partie.suivis[o.id]?.valeur ?? 0;
    const fini = avancer(partie, o, p, Date.now());
    if (!fini && (partie.suivis[o.id]?.valeur ?? 0) === avant) return;
    sauver();
    if (fini) {
      const par = partie.suivis[o.id]!.par;
      ctx.emit("progression:fait", { id: o.id, titre: o.titre, par });
      const e = etat();
      ctx.broadcast("fait", { id: o.id, titre: o.titre, par, faits: e.faits, total: e.total });
      if (complet(e.faits, e.total)) ctx.broadcast("complet", { prestige: partie.prestige });
    }
    majResume();
  });

  ctx.on("progression:difficulte", (d) => {
    d.facteur = difficulte(partie.prestige);
    d.prestige = partie.prestige;
  });

  // Plus de prestige : les joueurs encaissent plus (le plugin combat applique au pas suivant).
  ctx.on("combat:degats", (d) => {
    if (partie.prestige > 0 && d.montant > 0 && ctx.component("player")?.has(d.id)) d.montant *= degatsJoueurs(partie.prestige);
  });

  ctx.on("player:join", ({ id }) => ctx.sendTo(id, "etat", etat()));
  ctx.on("player:leave", ({ id }) => void appuis.delete(id));

  ctx.on("tick", ({ dt }) => {
    if (!pret) return;
    // Le bouton : qui est dessus ?
    if (bouton) {
      const bt = T().get(bouton);
      let dessus = false;
      for (const id of ctx.world.query("player", "transform")) {
        const t = T().get(id)!;
        if (Math.hypot(t.x - BOUTON.x, t.z - BOUTON.z) < BOUTON.rayon && t.y > BOUTON.y - 0.5 && t.y < BOUTON.y + 2.5) {
          const a = (appuis.get(id) ?? 0) + dt;
          appuis.set(id, a);
          dessus = true;
          if (a >= APPUI_S) return relance(id);
        } else appuis.delete(id);
      }
      if (bt) bt.y = BOUTON.y + (dessus ? 0.18 : 0.3); // il s'enfonce
      const s = ctx.component("shape")?.get(bouton);
      if (s) s.glow = dessus ? 0.6 : 0.25;
      majSocle(etat());
    }
    depuisSync += dt;
    if (sale && depuisSync >= 1) {
      depuisSync = 0;
      sale = false;
      ctx.broadcast("etat", etat());
    }
  });
}
