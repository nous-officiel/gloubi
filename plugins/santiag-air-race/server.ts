import type { ServerContext } from "@gloubi/server/context";
import type {} from "../movement/types.js";
import type {} from "../physics/types.js";
import "./types.js";

/**
 * Santiag Air Race : une santiag volante (oui, la botte) et un circuit de portes
 * gonflées façon Red Bull Air Race au-dessus de l'archipel. On monte près du
 * tremplin (E), Espace fait grimper, relâché on plane, Maj booste, E descend.
 *
 * Le vol ne réinvente pas la physique : il pilote ce que `physics` sait déjà faire
 * — la direction vient du plugin `movement` (`move.x/z` à VITESSE), et l'altitude
 * d'un servo de pesanteur : chaque pas, on écrit dans `body.gravity` le facteur qui
 * ramène la vitesse verticale vers la consigne (GRIMPE Espace tenu, PLANE sinon).
 * `body.gravity` est répliqué et prédit côté client : tout le monde voit la même chose.
 *
 * Le chrono part au passage de la porte 1, l'arrivée est la dernière porte ; le
 * record de chaque joueur est gardé en `ctx.store` (durable).
 */

/** Le tremplin de départ, en bord de Place (l'archipel est centré sur (0, 0), y = 0). */
export const TREMPLIN = { x: 16, z: 8 };
const RAYON_MONTE = 7; // distance max au tremplin pour monter (m)
const HAUTEUR_MONTE = 6; // et il faut être près du sol

const VITESSE = 20; // m/s de croisière
const BOOST = 34; // m/s Maj tenu
const GRIMPE = 7.5; // vitesse verticale visée, Espace tenu (m/s)
const PLANE = -5.5; // vitesse verticale visée, Espace relâché (m/s)
const CHUTE_MAX = 8; // `move.fall` : freine toute descente plus rapide (et tient le parachute du voisin tranquille)
const GRAVITE = 9.81;
const G_MAX = 1.4; // butée du servo (× 9,81 m/s²)

const RAYON_PORTE = 13; // rayon de validation d'une porte (m)
const ECART_PYLONES = 16; // largeur de la porte (m)
const HAUTEUR_PYLONE = 18; // m

/**
 * Le circuit, en boucle autour de l'archipel : montées, plongées, slalom entre
 * la Tour du Vertige (z ≈ 56), les Champignons (x ≈ 58) et le Flipper (x ≈ -58).
 * La dernière porte est la ligne d'arrivée, tout près du tremplin.
 */
export const PARCOURS: [number, number, number][] = [
  [26, 10, 20],
  [46, 16, -8],
  [34, 26, -44],
  [2, 18, -58],
  [-32, 26, -36],
  [-54, 14, 0],
  [-28, 26, 32],
  [2, 34, 46],
  [14, 16, 26],
];
const TOTAL = PARCOURS.length;

const ORANGE = "#ff5a1f";
const CREME = "#f5f0e6";
const CUIR = "#7a4522";

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;
const CHEVALE = ["En selle sur la santiag ! Passe la porte 1 pour lancer le chrono.",
  "Santiag attachée ! La porte 1 lance le chrono.",
  "Caw ! C'est parti : porte 1 pour lancer le chrono."];

export default function setup(ctx: ServerContext) {
  const montes = ctx.defineComponent("santiagMonte", { cavalier: "string" });
  ctx.defineInput("santiag", { monte: "boolean", boost: "boolean" });

  const transforms = ctx.component("transform");
  const moves = ctx.component("move");
  const bodies = ctx.component("body");
  const shapes = ctx.component("shape");

  /** L'état de course de chaque cavalier (id de session). */
  interface Course {
    /** Prochaine porte (index dans PARCOURS). */
    next: number;
    /** Date (ms) du lancement du chrono, ou null avant la porte 1. */
    depart: number | null;
    /** Dernier y vu, pour estimer la vitesse verticale du servo. */
    prevY: number;
  }
  const courses = new Map<string, Course>();

  /** Compte (identifiant stable du cœur) de chaque joueur en jeu : le record le suit, pas le pseudo. */
  const comptes = new Map<string, string>();
  const recordCle = (id: string) => `santiag:record:${comptes.get(id) ?? id}`;

  /** L'entité santiag d'un cavalier, s'il en a une. */
  const monteDe = (id: string) => [...montes.entries()].find(([, m]) => m.cavalier === id);

  const demonter = (entity: string, id: string, texte: string) => {
    ctx.world.destroy(entity);
    courses.delete(id);
    const m = moves?.get(id);
    if (m) {
      m.speed = 5;
      m.fall = 0;
    }
    const b = bodies?.get(id);
    if (b) b.gravity = 1;
    ctx.sendTo(id, "santiag:démonte", {});
    ctx.sendTo(id, "santiag:info", { texte });
  };

  // ---------- le décor : tremplin + pylônes des portes ----------

  ctx.on("world:ready", () => {
    if (!transforms || !shapes) return;

    const put = (init: { x: number; y: number; z: number }, shape: { kind: "box" | "cylinder" | "cone"; sx: number; sy: number; sz?: number; color: string }) => {
      const id = ctx.world.create();
      transforms.add(id, init);
      shapes.add(id, { kind: shape.kind, sx: shape.sx, sy: shape.sy, sz: shape.sz ?? shape.sx, color: shape.color });
      return id;
    };

    // Le tremplin : une botte géante posée en bord de Place, dont on monte.
    put({ x: TREMPLIN.x, y: 0.35, z: TREMPLIN.z }, { kind: "box", sx: 3.4, sy: 0.7, sz: 2.2, color: CUIR });
    put({ x: TREMPLIN.x + 1.6, y: 1.5, z: TREMPLIN.z }, { kind: "box", sx: 0.6, sy: 2.4, sz: 2.2, color: "#5a3115" });
    put({ x: TREMPLIN.x - 2.2, y: 1.2, z: TREMPLIN.z }, { kind: "cone", sx: 0.5, sy: 1.6, color: ORANGE });

    // Les portes : deux pylônes gonflés de part et d'autre du point à franchir,
    // perpendiculaires à la direction du circuit (les pylônes penchent un peu,
    // comme les vrais — gonflés à bloc).
    const cote = (i: number) => {
      const avant = PARCOURS[(i + 1) % TOTAL]!;
      const derriere: [number, number, number] = i === 0 ? [TREMPLIN.x, 0, TREMPLIN.z] : PARCOURS[i - 1]!;
      const dx = avant[0] - derriere[0];
      const dz = avant[2] - derriere[2];
      const len = Math.hypot(dx, dz) || 1;
      return { sx: -dz / len, sz: dx / len }; // perpendiculaire horizontale à la trajectoire
    };
    PARCOURS.forEach(([x, y, z], i) => {
      const { sx, sz } = cote(i);
      for (const sens of [-1, 1]) {
        const px = x + sx * (ECART_PYLONES / 2) * sens;
        const pz = z + sz * (ECART_PYLONES / 2) * sens;
        put({ x: px, y, z: pz }, { kind: "cylinder", sx: 1.4, sy: HAUTEUR_PYLONE, color: ORANGE });
        put({ x: px, y: y + HAUTEUR_PYLONE / 2 - 1.2, z: pz }, { kind: "cylinder", sx: 1.45, sy: 2.2, color: CREME });
      }
    });
  });

  ctx.on("player:join", ({ id, name, compte }) => {
    comptes.set(id, compte);
    // Avant les comptes, le record était rangé par pseudo : le premier compte qui arrive avec ce pseudo le reprend.
    const ancien = ctx.store.get<number>(`santiag:record:${name}`);
    if (ancien !== undefined && ctx.store.get<number>(recordCle(id)) === undefined) {
      ctx.store.set(recordCle(id), ancien);
      ctx.store.delete(`santiag:record:${name}`);
    }
    ctx.sendTo(id, "santiag:circuit", { tremplin: TREMPLIN, portes: PARCOURS });
  });

  // Un invité rejoint son compte : on garde le meilleur des deux records.
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = ctx.store.get<number>(`santiag:record:${de}`);
    const b = ctx.store.get<number>(`santiag:record:${vers}`);
    if (a !== undefined && (b === undefined || a < b)) ctx.store.set(`santiag:record:${vers}`, a);
    ctx.store.delete(`santiag:record:${de}`);
  });

  ctx.on("player:leave", ({ id }) => {
    comptes.delete(id);
    courses.delete(id);
    const propre = monteDe(id);
    if (propre) ctx.world.destroy(propre[0]);
  });

  ctx.on("tick", ({ dt }) => {
    if (!transforms || !moves) return;
    const now = Date.now();

    // Monter, près du tremplin (E). Descendre : E en vol.
    for (const [id, t] of transforms.entries()) {
      if (!ctx.component("player")?.has(id)) continue;
      const input = ctx.input("santiag", id);
      if (!input?.monte) continue;
      const propre = monteDe(id);
      if (propre) {
        demonter(propre[0], id, "Pied à terre ! La santiag s'envole sans toi.");
        continue;
      }
      // Près du tremplin, et à sa hauteur : pas 950 m plus bas, aux antipodes (le Caillou du Bout du
      // Monde est pile sous l'archipel, de l'autre côté de la planète).
      const pres = Math.hypot(t.x - TREMPLIN.x, t.z - TREMPLIN.z) <= RAYON_MONTE && t.y <= HAUTEUR_MONTE && t.y >= -HAUTEUR_MONTE;
      if (!pres) continue;
      const m = moves.get(id);
      if (!m) continue;
      montes.add(ctx.world.create(), { cavalier: id });
      m.speed = VITESSE;
      m.fall = CHUTE_MAX;
      const b = bodies?.get(id);
      if (b) b.gravity = 0;
      courses.set(id, { next: 0, depart: null, prevY: t.y });
      ctx.sendTo(id, "santiag:monte", {});
      ctx.sendTo(id, "santiag:info", { texte: pick(CHEVALE) });
    }

    // Voler : vitesse, servo d'altitude, et validation des portes.
    for (const [entity, monte] of montes.entries()) {
      const id = monte.cavalier;
      const t = transforms.get(id);
      const m = moves.get(id);
      const e = courses.get(id);
      if (!t || !m || !e) continue;
      const input = ctx.input("santiag", id);
      m.speed = input?.boost ? BOOST : VITESSE;
      m.fall = CHUTE_MAX;

      // Le servo d'altitude : le facteur de pesanteur qui ramène vy vers la consigne.
      let vy = (t.y - e.prevY) / dt;
      if (!Number.isFinite(vy)) vy = 0;
      vy = Math.max(-40, Math.min(40, vy));
      e.prevY = t.y;
      const mi = ctx.input("move", id);
      const cible = mi?.jump ? GRIMPE : PLANE;
      const b = bodies?.get(id);
      if (b) {
        const g = (cible - vy) / (GRAVITE * Math.max(dt, 1e-3));
        b.gravity = Math.max(-G_MAX, Math.min(G_MAX, Number.isFinite(g) ? g : 0));
      }

      // Les portes : la suivante dans l'ordre valide dès qu'on la frôle.
      const porte = PARCOURS[e.next]!;
      const d = Math.hypot(t.x - porte[0], t.y - porte[1], t.z - porte[2]);
      if (d <= RAYON_PORTE) {
        if (e.next === 0) {
          if (e.depart === null) {
            e.depart = now;
            e.next = 1;
            ctx.sendTo(id, "santiag:porte", { passe: 1, total: TOTAL });
          }
        } else if (e.next === TOTAL - 1) {
          const temps = now - (e.depart ?? now);
          e.depart = null;
          e.next = 0;
          const cle = recordCle(id);
          const record = ctx.store.get<number>(cle) ?? 0;
          const battu = record === 0 || temps < record;
          if (battu) ctx.store.set(cle, temps);
          ctx.broadcast("santiag:tour", {
            nom: ctx.component("player")?.get(id)?.name ?? "quelqu'un",
            temps,
            record: battu ? temps : record,
            battu,
          });
        } else {
          e.next += 1;
          ctx.sendTo(id, "santiag:porte", { passe: e.next, total: TOTAL });
        }
      }
    }
  });
}
