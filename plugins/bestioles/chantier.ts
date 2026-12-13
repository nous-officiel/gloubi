/**
 * Les chantiers du Limaçon, côté serveur : bâtir un ouvrage (murs.ts en donne le plan), le faire
 * tenir un temps, le faire tomber (le temps, les coups, un ouvrage de trop).
 *
 * Chaque pan est une entité : `transform`, un `body` immobile (la physique l'oppose aux joueurs,
 * aux tirs, à l'arc des bulles ; les clients le simulent aussi, pour la prédiction), `mur` (ce que
 * les clients dessinent) et `vie` si le plugin combat est là (on le casse en tirant dessus).
 *
 * Garde-fous : on ne mure personne (ni joueur ni bestiole dans un pan), on ne bâtit que sur un
 * sol à peu près plat, deux ouvrages par bâtisseur, et tout tombe au bout de vingt secondes.
 */
import type { ServerContext } from "@gloubi/server/context";
import type { GameEvents } from "@gloubi/shared";
import type {} from "../combat/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type { Vec } from "../physics/planete.js";
import { ABRI_M, dansLeRepere, DUREE_MUR, DUREE_MURET, EFFRITE_S, EPAISSEUR, mureBestiole, mureJoueur, orientation, type Ouvrage, OUVRAGES_MAX, poser, type Refus } from "./murs.js";
import "./types.js";

/** En zone sûre (la Place : on n'y casse rien), un mur ne tient que ça (s) : pas de quoi boucher une porte. */
const DUREE_ZONE_SURE = 8;

interface Mur {
  id: string;
  par: string;
  fin: number;
  centre: Vec;
  haut: Vec;
  cap: number;
  largeur: number;
}
interface Chantier {
  pans: string[];
  ne: number;
}

export interface Outils {
  /** Les corps à ne pas murer : les joueurs (position de leur centre). */
  joueurs(): Array<Vec & { id: string }>;
  /** Les bestioles sauvages (elles ne sont pas dans la physique) : position de leurs pieds, taille. */
  betes(): Iterable<Vec & { id: string; taille: number }>;
}

export function chantiers(ctx: ServerContext, o: Outils) {
  const murs = ctx.defineComponent("mur", { par: "string", coupe: "int8", effrite: "boolean" });
  const T = () => ctx.component("transform")!;
  const tous = new Map<string, Mur>();
  const parBatisseur = new Map<string, Chantier[]>();

  /** Ce que le rayon du sol traverse : les joueurs et leurs pantins. */
  function vivants(): string[] {
    const ids: string[] = [];
    for (const [id] of ctx.component("player")!.entries()) ids.push(id);
    for (const [id] of ctx.component("peepPart")?.entries() ?? []) ids.push(id);
    return ids;
  }

  /**
   * Bâtit un ouvrage au point `point`, tourné comme `devant` (la direction du regard du bâtisseur,
   * dans le monde). Rend les pans, ou la raison du refus (rien n'est alors bâti).
   */
  function batir(par: string, ouvrage: Ouvrage, point: Vec, devant: Vec, now: number): { pans: string[] } | { refus: Refus } {
    const ignore = vivants();
    const bodies = ctx.component("body");
    const poses = poser(ouvrage, point, devant, (de, a) => {
      // (La physique absente, en test : le sol est là où l'on vise.)
      if (!bodies) return { x: (de.x + a.x) / 2, y: (de.y + a.y) / 2, z: (de.z + a.z) / 2, nx: de.x - a.x, ny: de.y - a.y, nz: de.z - a.z };
      const r: GameEvents["physics:raycast"] = { from: de, to: a, ignore };
      ctx.emit("physics:raycast", r);
      if (!r.hit) return undefined;
      // Pas sur une caisse qui roule, ni sur un autre mur.
      const dessous = r.hit.id ? bodies.get(r.hit.id) : undefined;
      return { ...r.hit, ferme: !(r.hit.id && (tous.has(r.hit.id) || (dessous && (dessous.mass > 0 || dessous.kinematic)))) };
    });
    if ("refus" in poses) return poses;
    for (const j of o.joueurs()) if (mureJoueur(poses, j)) return { refus: "quelquun" };
    for (const b of o.betes()) if (b.id !== par && mureBestiole(poses, b, b.taille)) return { refus: "bestiole" };
    // Un ouvrage de trop : le plus vieux tombe.
    const miens = parBatisseur.get(par) ?? [];
    while (miens.length >= OUVRAGES_MAX) for (const id of miens.shift()!.pans) tomber(id, "remplace");
    const zone = { x: point.x, y: point.y, z: point.z, sure: false };
    ctx.emit("combat:zone", zone);
    const duree = ouvrage === "muret" ? DUREE_MURET : zone.sure ? DUREE_ZONE_SURE : DUREE_MUR;
    const pans: string[] = [];
    for (const p of poses) {
      const id = ctx.world.create();
      const q = orientation(p.haut, p.cap);
      T().add(id, { ...p.centre, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      bodies?.add(id, { shape: "box", sx: p.pan.largeur, sy: p.pan.hauteur, sz: EPAISSEUR, mass: 0 });
      ctx.component("vie")?.add(id, { pv: p.pan.pv, max: p.pan.pv, nom: "Un mur de parpaings" });
      murs.add(id, { par, coupe: p.pan.coupe, effrite: false });
      tous.set(id, { id, par, fin: now + duree * 1000, centre: p.centre, haut: p.haut, cap: p.cap, largeur: p.pan.largeur });
      pans.push(id);
    }
    miens.push({ pans, ne: now });
    parBatisseur.set(par, miens);
    ctx.emit("bestioles:mur", { par, pans });
    return { pans };
  }

  function tomber(id: string, cause: string) {
    const m = tous.get(id);
    if (!m) return;
    tous.delete(id);
    const miens = parBatisseur.get(m.par);
    if (miens) {
      for (const ch of miens) ch.pans = ch.pans.filter((p) => p !== id);
      const reste = miens.filter((ch) => ch.pans.length > 0);
      if (reste.length) parBatisseur.set(m.par, reste);
      else parBatisseur.delete(m.par);
    }
    // Les clients jouent l'écroulement en voyant le composant disparaître ; la cause colore la scène.
    ctx.broadcast("mur-tombe", { id, cause });
    ctx.emit("bestioles:mur-tombe", { id, par: m.par, cause });
    ctx.world.destroy(id);
  }

  ctx.on("combat:ko", ({ id }) => tomber(id, "coups"));

  return {
    batir,
    /** À chaque pas : les murs qui s'effritent, ceux dont le temps est passé. */
    tick(now: number) {
      for (const m of [...tous.values()]) {
        if (now >= m.fin) tomber(m.id, "temps");
        else if (now >= m.fin - EFFRITE_S * 1000) {
          const c = murs.get(m.id);
          if (c && !c.effrite) c.effrite = true;
        }
      }
    },
    /** Ce joueur est-il à l'abri d'un de ses murs (à moins de ABRI_M) ? */
    aLAbri(id: string, p: Vec): boolean {
      for (const ch of parBatisseur.get(id) ?? []) {
        for (const pid of ch.pans) {
          const m = tous.get(pid);
          if (!m) continue;
          const l = dansLeRepere(p, m);
          const dx = Math.max(0, Math.abs(l.x) - m.largeur / 2);
          if (Math.hypot(dx, l.y, l.z) < ABRI_M) return true;
        }
      }
      return false;
    },
    /** Combien d'ouvrages ce bâtisseur a debout. */
    nombre: (par: string) => parBatisseur.get(par)?.length ?? 0,
    /** Fait tomber les ouvrages d'un bâtisseur (ou tous). */
    raser(par?: string) {
      for (const m of [...tous.values()]) if (!par || m.par === par) tomber(m.id, "remplace");
    },
  };
}
