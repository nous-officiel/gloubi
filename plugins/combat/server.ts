/**
 * Combat : des points de vie, des armes à ramasser, des tirs, des morts.
 *
 * - Chaque joueur a `vie` (100 pv) et `sac` (ses armes, ses munitions). Les poings sont toujours là.
 * - Le butin (`butin`) se ramasse en passant dessus : une arme (avec un chargeur), une trousse
 *   de soin, une boîte de munitions. Il réapparaît au bout de `retour` secondes.
 * - Le client envoie sa visée et sa gâchette (entrée `tir`) ; le serveur lance un rayon depuis
 *   la tête du tireur (la caméra vise à travers elle) et blesse le premier joueur touché.
 * - Une grosse chute fait mal (le parachute l'évite). À 0 pv : le sac tombe par terre, retour
 *   sur la Place, les mains vides.
 * - Le sac et les pv sont rangés sous le compte du joueur (`sac:<compte>`) : on les retrouve en
 *   revenant, sur n'importe quelle machine. Seule la mort les fait perdre (et la relance de prestige,
 *   qui remet tout à zéro). Un compte ne joue qu'à un endroit : c'est la dernière arrivée qui écrit.
 * - Zone sûre (`combat:zone`) : par défaut tout l'archipel (y > -40). On n'y tire pas, on n'y
 *   est pas blessé.
 *
 * Pour blesser ou soigner depuis un autre plugin : `ctx.emit("combat:degats", { id, montant })`.
 * Un monstre ou un boss : donne-lui `vie` (et un `body` pour qu'on puisse le viser) ; les tirs le
 * touchent, et à 0 pv `combat:ko` te prévient (rien d'autre : à toi de le faire disparaître).
 * Objets uniques (voir armes.ts) : explosions, série, ralentissement, onde ; atours (cape).
 */
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import type {} from "../render/types.js";
import { aplatir } from "../physics/planete.js";
import { ARMES, ATOURS, BOITE, PV_MAX, RAMASSE, RARETES, SOIN, ZONE_SURE_Y } from "./armes.js";
import { fusionnerSacs, relireSac, type SacSauve } from "./sauvegarde.js";
import "./types.js";

/** Chute : au-delà de cette vitesse d'impact (m/s), chaque m/s de plus coûte CHUTE_PV pv. */
const CHUTE_SEUIL = 17;
const CHUTE_PV = 5;
/** Vitesse verticale (m/s) au-delà de laquelle un déplacement est une téléportation. */
const VITESSE_TELEPORT = 80;
/** Ce qu'une chute peut gagner de vitesse vers le bas en un pas (m/s) ; au-delà (9 g), on a été téléporté. */
const ACCELERATION_MAX = 3;
/** Ce que lâche un mort reste tant de secondes par terre. */
const RESTE = 120;

/** Taille et halo de chaque objet à ramasser. */
const VITRINE: Record<string, { echelle: number; dy: number; couleur: string }> = {
  pistolet: { echelle: 0.45, dy: -0.2, couleur: "#7fd1ff" },
  mitraillette: { echelle: 0.42, dy: -0.2, couleur: "#c38bff" },
  arbalete: { echelle: 0.5, dy: -0.15, couleur: "#ffb347" },
  soin: { echelle: 0.6, dy: -0.25, couleur: "#6dff8a" },
  munitions: { echelle: 0.4, dy: -0.3, couleur: "#ffe66d" },
  baguette: { echelle: 0.9, dy: -0.1, couleur: RARETES.unique.couleur },
  violon: { echelle: 1.6, dy: -0.4, couleur: RARETES.unique.couleur },
};
/** Les objets uniques sans modèle 3D : une forme. */
const FORMES: Record<string, { kind: string; sx: number; sy: number; sz: number; color: string }> = {
  fusil: { kind: "cylinder", sx: 0.13, sy: 1.5, sz: 0.13, color: "#5d4a33" },
  diapason: { kind: "cone", sx: 0.25, sy: 0.9, sz: 0.5, color: "#d9d9e6" },
  cape: { kind: "cone", sx: 0.9, sy: 1, sz: 0.25, color: "#b3122e" },
};

type Degats = { id: string; montant: number; par?: string; cause?: string; arme?: string };

export default function setup(ctx: ServerContext) {
  // int32 : un boss à beaucoup de joueurs dépasse 32 767 pv. `nom` : celui d'une entité qui n'est pas un joueur (un boss…).
  const vies = ctx.defineComponent("vie", { pv: { type: "int32", default: PV_MAX }, max: { type: "int32", default: PV_MAX }, nom: "string" });
  const sacs = ctx.defineComponent("sac", { arme: "string", armes: "string", munitions: "int16", atours: "string" });
  const butins = ctx.defineComponent("butin", { sorte: "string", retour: "float32", attente: "float32" });
  ctx.defineInput("tir", { dx: "float32", dy: "float32", dz: "float32", feu: "boolean" });

  let temps = 0;
  const prochainTir = new Map<string, number>();
  const chute = new Map<string, { y: number; vy: number }>();
  const lache = new Map<string, number>(); // butin lâché par un mort -> heure de disparition
  const enAttente: Degats[] = [];
  /** Tirs réussis d'affilée sans être blessé (armes à `serie`). */
  const series = new Map<string, number>();
  /** Atours à rideau : intouchable jusqu'à, et prochain rideau possible à. */
  const rideaux = new Map<string, { jusqua: number; prochain: number }>();

  /** Compte de chaque joueur en jeu, et qui écrit pour chaque compte (la dernière arrivée). */
  const comptes = new Map<string, string>();
  const ecrivain = new Map<string, string>();
  /** Dernier sac écrit en base, par joueur (pour n'écrire que ce qui change). */
  const sauves = new Map<string, string>();
  const cleSac = (compte: string) => `sac:${compte}`;

  /** Range le sac et les pv du joueur sous son compte, s'ils ont changé. */
  function sauver(id: string) {
    const compte = comptes.get(id);
    const sac = sacs.get(id);
    const v = vies.get(id);
    if (!compte || !sac || !v || ecrivain.get(compte) !== id) return;
    const s: SacSauve = { arme: sac.arme, armes: sac.armes, munitions: sac.munitions, atours: sac.atours, pv: v.pv };
    const json = JSON.stringify(s);
    if (sauves.get(id) === json) return;
    sauves.set(id, json);
    ctx.store.set(cleSac(compte), s, { vite: true });
  }

  const T = () => ctx.component("transform")!;
  const nom = (id?: string) => (id ? (ctx.component("player")!.get(id)?.name ?? (vies.get(id)?.nom || "?")) : "");

  function sure(x: number, y: number, z: number): boolean {
    const q = { x, y, z, sure: aplatir({ x, y, z }).y > ZONE_SURE_Y }; // la hauteur, comptée à plat (sur la planète : l'altitude)
    ctx.emit("combat:zone", q);
    return q.sure;
  }

  /** Le joueur à qui appartient ce corps (sa tête, ou un membre de son pantin). */
  function proprietaire(id: string): string | undefined {
    if (ctx.component("player")!.has(id)) return id;
    const owner = ctx.component("peepPart")?.get(id)?.owner;
    return owner && ctx.component("player")!.has(owner) ? owner : undefined;
  }
  /** Ce qui encaisse un coup sur ce corps : un joueur, ou une entité qui porte `vie` (monstre, boss). */
  function cible(id: string): string | undefined {
    return proprietaire(id) ?? (vies.has(id) ? id : undefined);
  }
  function sonGroupe(id: string): string[] {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  }

  function spawn(id: string) {
    const t = T().get(id);
    const ou = { id, x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 };
    ctx.emit("combat:reapparition", ou);
    if (t) Object.assign(t, { x: ou.x, y: ou.y, z: ou.z, qx: 0, qy: 0, qz: 0, qw: 1 });
    chute.delete(id);
  }

  function poser(sorte: string, x: number, y: number, z: number, retour: number): string {
    const id = ctx.world.create();
    T().add(id, { x, y, z });
    butins.add(id, { sorte, retour, attente: 0 });
    return id;
  }

  function mourir(id: string, par: string | undefined, cause: string | undefined, arme: string | undefined) {
    const t = T().get(id);
    const sac = sacs.get(id);
    // Le sac tombe par terre, en petit tas.
    if (t && sac) {
      const objets = sac.armes ? sac.armes.split(",") : [];
      if (sac.atours) objets.push(...sac.atours.split(","));
      if (sac.munitions > 0) objets.push("munitions");
      objets.forEach((sorte, i) => {
        const a = (i / Math.max(1, objets.length)) * Math.PI * 2;
        lache.set(poser(sorte, t.x + Math.cos(a) * 0.9, t.y, t.z + Math.sin(a) * 0.9, 0), temps + RESTE);
      });
    }
    ctx.emit("player:died", { id, ...(par ? { by: par } : {}) });
    ctx.broadcast("mort", { qui: nom(id), par: par && par !== id ? nom(par) : "", cause: cause ?? "", arme: arme ? ARMES[arme]?.nom ?? arme : "" });
    ctx.sendTo(id, "toi", { par: par && par !== id ? nom(par) : "", cause: cause ?? "" });
    sacs.add(id, { arme: "", armes: "", munitions: 0, atours: "" });
    series.delete(id);
    rideaux.delete(id);
    const v = vies.get(id);
    if (v) v.pv = v.max;
    spawn(id);
  }

  // Tout le monde peut modifier les dégâts : on les applique au début du pas suivant, une fois
  // que chaque écouteur est passé.
  ctx.on("combat:degats", (d) => void enAttente.push(d));

  /** Ce que les atours (cape…) laissent passer d'un coup. */
  function protege(id: string, montant: number): number {
    const sac = sacs.get(id);
    if (!sac?.atours || montant <= 0) return montant;
    const r = rideaux.get(id);
    if (r && r.jusqua > temps) return 0; // le rideau est tombé : on ne nous voit plus
    for (const nom of sac.atours.split(",")) {
      const a = ATOURS[nom];
      if (!a) continue;
      montant *= 1 - a.protection;
      if (a.rideau > 0 && (!r || r.prochain <= temps)) rideaux.set(id, { jusqua: temps + a.rideau, prochain: temps + 5 });
    }
    return montant;
  }

  function appliquer(d: Degats) {
    const v = vies.get(d.id);
    const t = T().get(d.id);
    if (!v || !t || !Number.isFinite(d.montant) || d.montant === 0) return;
    if (v.pv <= 0) return; // déjà à terre (un boss que son plugin n'a pas encore relevé)
    if (d.montant > 0 && sure(t.x, t.y, t.z)) return;
    const joueur = ctx.component("player")!.has(d.id);
    const montant = joueur ? protege(d.id, d.montant) : d.montant;
    if (montant === 0) return;
    v.pv = Math.max(0, Math.min(v.max, Math.round(v.pv - montant)));
    if (montant > 0 && joueur) {
      series.delete(d.id);
      ctx.sendTo(d.id, "aie", { montant: Math.round(montant), cause: d.cause ?? "" });
    }
    if (d.par && d.par !== d.id && montant > 0) ctx.sendTo(d.par, "touche", { montant: Math.round(montant), mort: v.pv <= 0 });
    if (v.pv > 0) return;
    if (joueur) mourir(d.id, d.par, d.cause, d.arme);
    else ctx.emit("combat:ko", { id: d.id, ...(d.par ? { par: d.par } : {}), ...(d.cause ? { cause: d.cause } : {}), ...(d.arme ? { arme: d.arme } : {}) });
  }

  function tirer(id: string, dx: number, dy: number, dz: number) {
    const t = T().get(id)!;
    const sac = sacs.get(id);
    if (!sac) return;
    const nomArme = sac.arme in ARMES && (sac.arme === "" || sac.armes.split(",").includes(sac.arme)) ? sac.arme : "";
    const arme = ARMES[nomArme]!;
    if ((prochainTir.get(id) ?? 0) > temps) return;
    if (sure(t.x, t.y, t.z)) return;
    if (!arme.sansMunitions && sac.munitions <= 0) {
      prochainTir.set(id, temps + 0.4);
      ctx.sendTo(id, "vide", {});
      return;
    }
    prochainTir.set(id, temps + arme.cadence);
    if (!arme.sansMunitions) sac.munitions--;
    if (arme.onde) return onde(id, nomArme);
    // Dispersion : on écarte un peu la visée au hasard.
    const ecart = () => (Math.random() * 2 - 1) * arme.dispersion;
    let vx = dx + ecart();
    let vy = dy + ecart();
    let vz = dz + ecart();
    const n = Math.hypot(vx, vy, vz);
    vx /= n;
    vy /= n;
    vz /= n;
    const from = { x: t.x, y: t.y, z: t.z };
    const to = { x: t.x + vx * arme.portee, y: t.y + vy * arme.portee, z: t.z + vz * arme.portee };
    const q: { from: typeof from; to: typeof to; ignore: string[]; hit?: { id: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; distance: number } } = { from, to, ignore: sonGroupe(id) };
    ctx.emit("physics:raycast", q);
    const bout = q.hit ?? to;
    const victime = q.hit?.id ? cible(q.hit.id) : undefined;
    ctx.emit("combat:tir", { de: id, arme: nomArme, x: from.x, y: from.y, z: from.z, dx: vx, dy: vy, dz: vz, portee: arme.portee, touche: !!q.hit });
    ctx.broadcast("tir", { de: id, arme: nomArme, x: from.x, y: from.y, z: from.z, hx: bout.x, hy: bout.y, hz: bout.z, touche: victime ? 1 : q.hit ? 0.5 : 0 });
    // Série : chaque tir réussi d'affilée frappe un peu plus fort (jusqu'au prochain coup reçu).
    let degats = arme.degats;
    if (arme.serie) {
      const n = victime ? (series.get(id) ?? 0) + 1 : 0;
      series.set(id, n);
      degats *= 1 + arme.serie * Math.min(12, Math.max(0, n - 1));
    }
    if (arme.explosion && q.hit) {
      exploser(id, nomArme, bout, arme.explosion, degats, victime);
      if (victime) ctx.emit("combat:degats", { id: victime, montant: degats, par: id, cause: "tir", arme: nomArme });
    } else if (victime) {
      ctx.emit("combat:degats", { id: victime, montant: degats, par: id, cause: "tir", arme: nomArme });
    } else if (q.hit?.id) {
      // Un objet qui bouge (caisse, balle) : on le pousse un peu.
      const b = ctx.component("body")?.get(q.hit.id);
      if (b && b.mass > 0) ctx.emit("physics:impulse", { id: q.hit.id, x: vx * arme.degats * 0.02, y: vy * arme.degats * 0.02, z: vz * arme.degats * 0.02 });
    }
  }

  /** Tout ce qui a des pv autour du point d'impact (sauf le tireur et la cible directe) encaisse. */
  function exploser(de: string, arme: string, p: { x: number; y: number; z: number }, rayon: number, degats: number, deja?: string) {
    ctx.broadcast("explosion", { x: p.x, y: p.y, z: p.z, r: rayon, arme });
    for (const [vid] of vies.entries()) {
      if (vid === de || vid === deja) continue;
      const vt = T().get(vid);
      if (!vt) continue;
      const d = Math.hypot(vt.x - p.x, vt.y - p.y, vt.z - p.z);
      if (d > rayon) continue;
      ctx.emit("combat:degats", { id: vid, montant: degats * (1 - (0.5 * d) / rayon), par: de, cause: "explosion", arme });
    }
  }

  /** Une onde autour du porteur : soigne les joueurs, repousse et blesse le reste. */
  function onde(de: string, nomArme: string) {
    const arme = ARMES[nomArme]!;
    const t = T().get(de)!;
    const r = arme.onde ?? 0;
    ctx.broadcast("onde", { de, x: t.x, y: t.y, z: t.z, r, arme: nomArme });
    for (const [vid] of vies.entries()) {
      const vt = T().get(vid);
      if (!vt) continue;
      const dx = vt.x - t.x;
      const dz = vt.z - t.z;
      const d = Math.hypot(dx, vt.y - t.y, dz);
      if (d > r) continue;
      if (ctx.component("player")!.has(vid)) {
        if (arme.soigne) ctx.emit("combat:degats", { id: vid, montant: -arme.soigne, par: de, cause: "soin", arme: nomArme });
        continue;
      }
      ctx.emit("combat:degats", { id: vid, montant: arme.degats, par: de, cause: "onde", arme: nomArme });
      const n = Math.hypot(dx, dz) || 1;
      ctx.emit("physics:launch", { id: vid, x: (dx / n) * 9, y: 4, z: (dz / n) * 9 });
    }
  }

  /** Ramasser : renvoie false si l'objet ne sert à rien maintenant (pv déjà pleins). */
  function ramasser(id: string, sorte: string): boolean {
    const sac = sacs.get(id);
    const v = vies.get(id);
    if (!sac || !v) return false;
    if (sorte === "soin") {
      if (v.pv >= v.max) return false;
      v.pv = Math.min(v.max, v.pv + SOIN);
    } else if (sorte === "munitions") {
      sac.munitions = Math.min(999, sac.munitions + BOITE);
    } else if (ARMES[sorte]) {
      const armes = sac.armes ? sac.armes.split(",") : [];
      if (!armes.includes(sorte)) armes.push(sorte);
      sac.armes = armes.join(",");
      sac.munitions = Math.min(999, sac.munitions + ARMES[sorte]!.chargeur);
      if (sac.arme === "") sac.arme = sorte;
    } else if (ATOURS[sorte]) {
      const atours = sac.atours ? sac.atours.split(",") : [];
      if (atours.includes(sorte)) return false;
      atours.push(sorte);
      sac.atours = atours.join(",");
    } else {
      const q = { id, sorte, pris: false };
      ctx.emit("combat:ramasse", q);
      if (!q.pris) return false;
    }
    ctx.sendTo(id, "ramasse", { sorte });
    return true;
  }

  ctx.on("player:join", ({ id, compte }) => {
    // Ce qu'il avait en partant (ou à l'autre bout, s'il reprend sa partie sur une autre machine).
    const s = relireSac(ctx.store.get(cleSac(compte)), PV_MAX);
    vies.add(id, { pv: s.pv, max: PV_MAX });
    sacs.add(id, { arme: s.arme, armes: s.armes, munitions: s.munitions, atours: s.atours });
    comptes.set(id, compte);
    ecrivain.set(compte, id); // l'ancienne session, si elle traîne encore, n'écrit plus
    sauves.set(id, JSON.stringify(s));
  });
  // Un invité se connecte à un compte qui existait : son sac rejoint celui du compte.
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = ctx.store.get(cleSac(de));
    if (a !== undefined) {
      const b = ctx.store.get(cleSac(vers));
      ctx.store.set(cleSac(vers), b === undefined ? relireSac(a, PV_MAX) : fusionnerSacs(relireSac(a, PV_MAX), relireSac(b, PV_MAX)), { vite: true });
    }
    ctx.store.delete(cleSac(de), { vite: true });
  });
  // Relance de prestige : tout repart de zéro, le sac aussi (on revient les mains vides).
  ctx.on("progression:relance", () => {
    for (const k of ctx.store.keys("sac:")) ctx.store.delete(k, { vite: true });
    for (const [id, sac] of sacs.entries()) {
      if (!ctx.component("player")!.has(id)) continue;
      Object.assign(sac, { arme: "", armes: "", munitions: 0, atours: "" });
      const v = vies.get(id);
      if (v) v.pv = v.max;
      sauves.delete(id);
      sauver(id);
    }
  });
  ctx.on("player:leave", ({ id }) => {
    sauver(id);
    const compte = comptes.get(id);
    if (compte && ecrivain.get(compte) === id) ecrivain.delete(compte);
    comptes.delete(id);
    sauves.delete(id);
    prochainTir.delete(id);
    chute.delete(id);
    series.delete(id);
    rideaux.delete(id);
  });

  ctx.onMessage("choisir", z.object({ arme: z.string().max(32) }), (from, { arme }) => {
    const sac = sacs.get(from);
    if (sac && (arme === "" || sac.armes.split(",").includes(arme))) sac.arme = arme;
  });

  ctx.on("tick", ({ dt }) => {
    temps += dt;
    // 1. Dégâts du pas précédent (et des autres plugins).
    for (const d of enAttente.splice(0)) appliquer(d);

    for (const id of ctx.world.query("player", "transform", "vie")) {
      const t = T().get(id)!;
      // 2. Chutes : la vitesse d'impact, mesurée d'un pas à l'autre.
      const c = chute.get(id);
      // La hauteur, comptée le long du haut local (sur la planète : l'altitude, à plat).
      const y = aplatir({ x: t.x, y: t.y, z: t.z }).y;
      const vy = c ? (y - c.y) / dt : 0;
      // Au-delà de VITESSE_TELEPORT, ou si l'on descend d'un coup bien plus vite qu'au pas d'avant,
      // c'est une téléportation (retour sur la Place, salle de boss, gradins…), pas une chute :
      // on ne tombe jamais aussi vite ici (~55 m/s depuis l'archipel).
      const teleporte = c && (Math.abs(vy) >= VITESSE_TELEPORT || vy < c.vy - ACCELERATION_MAX);
      if (c && !teleporte) {
        if (c.vy < -CHUTE_SEUIL && vy > c.vy + CHUTE_SEUIL * 0.6) {
          enAttente.push({ id, montant: (-c.vy - CHUTE_SEUIL) * CHUTE_PV, cause: "chute" });
        }
        chute.set(id, { y, vy });
      } else chute.set(id, { y, vy: 0 });

      // 3. Tirs.
      const i = ctx.input("tir", id);
      if (i?.feu) {
        const n = Math.hypot(i.dx, i.dy, i.dz);
        if (n > 0.5) tirer(id, i.dx / n, i.dy / n, i.dz / n);
      }

      // 4. Ramassage.
      for (const [bid, b] of butins.entries()) {
        if (b.attente > 0) continue;
        const bt = T().get(bid);
        if (!bt || Math.hypot(bt.x - t.x, bt.y - t.y, bt.z - t.z) > RAMASSE) continue;
        if (!ramasser(id, b.sorte)) continue;
        if (b.retour > 0) b.attente = b.retour;
        else {
          lache.delete(bid);
          ctx.world.destroy(bid);
        }
      }
    }

    // 5. Le butin : visible quand il est là, invisible pendant qu'il revient.
    const modeles = ctx.component("modele");
    const formes = ctx.component("shape");
    for (const [bid, b] of butins.entries()) {
      if (b.attente > 0) {
        b.attente = Math.max(0, b.attente - dt);
        if (b.attente > 0) {
          modeles?.remove(bid);
          formes?.remove(bid);
          continue;
        }
      }
      const vitrine = VITRINE[b.sorte];
      if (vitrine && modeles && !modeles.has(bid)) {
        modeles.add(bid, { nom: b.sorte, echelle: vitrine.echelle, dy: vitrine.dy, tourne: 1.6 });
        formes?.add(bid, { kind: "torus", sx: 0.9, sy: 0.05, sz: 0.9, color: vitrine.couleur, glow: 0.9 });
      }
      const forme = FORMES[b.sorte];
      if (forme && formes && !formes.has(bid)) formes.add(bid, { ...forme, glow: 0.6 });
    }
    for (const [bid, fin] of lache) {
      if (fin < temps) {
        lache.delete(bid);
        ctx.world.destroy(bid);
      }
    }

    // 6. Les sacs qui ont changé (ramassage, tir, mort…) partent sous le compte de leur joueur.
    for (const id of comptes.keys()) sauver(id);
  });
}
