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
 * - Zone sûre (`combat:zone`) : par défaut tout l'archipel (y > -40). On n'y tire pas, on n'y
 *   est pas blessé.
 *
 * Pour blesser ou soigner depuis un autre plugin : `ctx.emit("combat:degats", { id, montant })`.
 */
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { ARMES, BOITE, PV_MAX, RAMASSE, SOIN, ZONE_SURE_Y } from "./armes.js";
import "./types.js";

/** Chute : au-delà de cette vitesse d'impact (m/s), chaque m/s de plus coûte CHUTE_PV pv. */
const CHUTE_SEUIL = 17;
const CHUTE_PV = 5;
/** Ce que lâche un mort reste tant de secondes par terre. */
const RESTE = 120;

/** Taille et halo de chaque objet à ramasser. */
const VITRINE: Record<string, { echelle: number; dy: number; couleur: string }> = {
  pistolet: { echelle: 0.45, dy: -0.2, couleur: "#7fd1ff" },
  mitraillette: { echelle: 0.42, dy: -0.2, couleur: "#c38bff" },
  arbalete: { echelle: 0.5, dy: -0.15, couleur: "#ffb347" },
  soin: { echelle: 0.6, dy: -0.25, couleur: "#6dff8a" },
  munitions: { echelle: 0.4, dy: -0.3, couleur: "#ffe66d" },
};

type Degats = { id: string; montant: number; par?: string; cause?: string; arme?: string };

export default function setup(ctx: ServerContext) {
  const vies = ctx.defineComponent("vie", { pv: { type: "int16", default: PV_MAX }, max: { type: "int16", default: PV_MAX } });
  const sacs = ctx.defineComponent("sac", { arme: "string", armes: "string", munitions: "int16" });
  const butins = ctx.defineComponent("butin", { sorte: "string", retour: "float32", attente: "float32" });
  ctx.defineInput("tir", { dx: "float32", dy: "float32", dz: "float32", feu: "boolean" });

  let temps = 0;
  const prochainTir = new Map<string, number>();
  const chute = new Map<string, { y: number; vy: number }>();
  const lache = new Map<string, number>(); // butin lâché par un mort -> heure de disparition
  const enAttente: Degats[] = [];

  const T = () => ctx.component("transform")!;
  const nom = (id?: string) => (id ? (ctx.component("player")!.get(id)?.name ?? "?") : "");

  function sure(x: number, y: number, z: number): boolean {
    const q = { x, y, z, sure: y > ZONE_SURE_Y };
    ctx.emit("combat:zone", q);
    return q.sure;
  }

  /** Le joueur à qui appartient ce corps (sa tête, ou un membre de son pantin). */
  function proprietaire(id: string): string | undefined {
    if (ctx.component("player")!.has(id)) return id;
    const owner = ctx.component("peepPart")?.get(id)?.owner;
    return owner && ctx.component("player")!.has(owner) ? owner : undefined;
  }
  function sonGroupe(id: string): string[] {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  }

  function spawn(id: string) {
    const t = T().get(id);
    if (t) Object.assign(t, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6, qx: 0, qy: 0, qz: 0, qw: 1 });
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
      if (sac.munitions > 0) objets.push("munitions");
      objets.forEach((sorte, i) => {
        const a = (i / Math.max(1, objets.length)) * Math.PI * 2;
        lache.set(poser(sorte, t.x + Math.cos(a) * 0.9, t.y, t.z + Math.sin(a) * 0.9, 0), temps + RESTE);
      });
    }
    ctx.emit("player:died", { id, ...(par ? { by: par } : {}) });
    ctx.broadcast("mort", { qui: nom(id), par: par && par !== id ? nom(par) : "", cause: cause ?? "", arme: arme ? ARMES[arme]?.nom ?? arme : "" });
    ctx.sendTo(id, "toi", { par: par && par !== id ? nom(par) : "", cause: cause ?? "" });
    sacs.add(id, { arme: "", armes: "", munitions: 0 });
    const v = vies.get(id);
    if (v) v.pv = v.max;
    spawn(id);
  }

  // Tout le monde peut modifier les dégâts : on les applique au début du pas suivant, une fois
  // que chaque écouteur est passé.
  ctx.on("combat:degats", (d) => void enAttente.push(d));

  function appliquer(d: Degats) {
    const v = vies.get(d.id);
    const t = T().get(d.id);
    if (!v || !t || !Number.isFinite(d.montant) || d.montant === 0) return;
    if (d.montant > 0 && sure(t.x, t.y, t.z)) return;
    v.pv = Math.max(0, Math.min(v.max, Math.round(v.pv - d.montant)));
    if (d.montant > 0) ctx.sendTo(d.id, "aie", { montant: Math.round(d.montant), cause: d.cause ?? "" });
    if (d.par && d.par !== d.id && d.montant > 0) ctx.sendTo(d.par, "touche", { montant: Math.round(d.montant), mort: v.pv <= 0 });
    if (v.pv <= 0) mourir(d.id, d.par, d.cause, d.arme);
  }

  function tirer(id: string, dx: number, dy: number, dz: number) {
    const t = T().get(id)!;
    const sac = sacs.get(id);
    if (!sac) return;
    const nomArme = sac.arme in ARMES && (sac.arme === "" || sac.armes.split(",").includes(sac.arme)) ? sac.arme : "";
    const arme = ARMES[nomArme]!;
    if ((prochainTir.get(id) ?? 0) > temps) return;
    if (sure(t.x, t.y, t.z)) return;
    if (nomArme && sac.munitions <= 0) {
      prochainTir.set(id, temps + 0.4);
      ctx.sendTo(id, "vide", {});
      return;
    }
    prochainTir.set(id, temps + arme.cadence);
    if (nomArme) sac.munitions--;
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
    const victime = q.hit?.id ? proprietaire(q.hit.id) : undefined;
    ctx.broadcast("tir", { de: id, arme: nomArme, x: from.x, y: from.y, z: from.z, hx: bout.x, hy: bout.y, hz: bout.z, touche: victime ? 1 : q.hit ? 0.5 : 0 });
    if (victime) {
      ctx.emit("combat:degats", { id: victime, montant: arme.degats, par: id, cause: "tir", arme: nomArme });
    } else if (q.hit?.id) {
      // Un objet qui bouge (caisse, balle) : on le pousse un peu.
      const b = ctx.component("body")?.get(q.hit.id);
      if (b && b.mass > 0) ctx.emit("physics:impulse", { id: q.hit.id, x: vx * arme.degats * 0.02, y: vy * arme.degats * 0.02, z: vz * arme.degats * 0.02 });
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
    } else return false;
    ctx.sendTo(id, "ramasse", { sorte });
    return true;
  }

  ctx.on("player:join", ({ id }) => {
    vies.add(id, { pv: PV_MAX, max: PV_MAX });
    sacs.add(id, { arme: "", armes: "", munitions: 0 });
  });
  ctx.on("player:leave", ({ id }) => {
    prochainTir.delete(id);
    chute.delete(id);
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
      const vy = c ? (t.y - c.y) / dt : 0;
      if (c && Math.abs(vy) < 150) {
        if (c.vy < -CHUTE_SEUIL && vy > c.vy + CHUTE_SEUIL * 0.6) {
          enAttente.push({ id, montant: (-c.vy - CHUTE_SEUIL) * CHUTE_PV, cause: "chute" });
        }
        chute.set(id, { y: t.y, vy });
      } else chute.set(id, { y: t.y, vy: 0 });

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
    }
    for (const [bid, fin] of lache) {
      if (fin < temps) {
        lache.delete(bid);
        ctx.world.destroy(bid);
      }
    }
  });
}
