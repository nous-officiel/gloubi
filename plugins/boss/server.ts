/**
 * Boss : le socle commun à tous les boss (les espèces sont dans leurs propres plugins : maestro…).
 *
 * - Chaque espèce a son bâtiment sur l'Île Sauvage (son hall) avec un pupitre. Un joueur s'y met
 *   et maintient E (il « dirige ») pendant DUREE_JAUGE secondes ; s'il lâche, s'en va ou meurt,
 *   tout est à refaire. Au bout : les portes se ferment sur tous ceux qui sont dans le hall.
 * - Ils sont emmenés dans une salle à eux (une copie par groupe : plusieurs combats à la fois).
 *   Le multiplicateur du boss est fixé là, d'après leur nombre (regles.ts), et ne bouge plus.
 * - Mort dans la salle : on devient un fantôme dans les gradins. Le public encourage : chaque
 *   fantôme ajoute BONUS_PUBLIC aux dégâts des vivants. Des miettes magiques (lâchées par le boss)
 *   ressuscitent un fantôme.
 * - Plus personne debout pendant RELACHE secondes : relâche, le boss se rassoit (tout est remis à zéro).
 * - Victoire : un butin proportionnel au multiplicateur, les fantômes reviennent, puis retour au hall.
 * - Une sortie de secours dans chaque salle (et dans les gradins) ramène au hall.
 *
 * Une espèce : `ctx.emit("boss:espece", { id, espece })` (voir types.ts et plugins/maestro).
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../combat/types.js";
import { hauteur, MER } from "../ile-sauvage/terrain.js";
import { type Pose, repere, type Repere as RepereP } from "../physics/planete.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import type {} from "../render/types.js";
import { affiche, BALCON, butin, DEMI, HALL, multiplicateur, SCENE } from "./regles.js";
import type { Espece, Representation } from "./types.js";
import "./types.js";

/** Secondes à diriger l'orchestre avant que les portes se ferment. */
export const DUREE_JAUGE = 12;
/** Secondes sans joueur debout avant la relâche. */
export const RELACHE = 30;
/** Secondes après une victoire avant de rendre la salle. */
export const RAPPEL = 60;
/** Salles (combats simultanés) par espèce. */
export const SALLES = 3;
/** Secondes sur une sortie de secours pour sortir. */
export const SORTIE_S = 2;
/** Bonus de dégâts des vivants, par fantôme dans les gradins. */
export const BONUS_PUBLIC = 0.15;

type Vec = { x: number; y: number; z: number };
interface Repere {
  x: number;
  y: number;
  z: number;
  rot: number;
}
interface Bloc {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
  kind?: string;
  glow?: number;
  /** false : décor qu'on traverse. "invisible" : un mur qu'on ne voit pas. */
  solide?: boolean | "invisible";
  pente?: number;
}

interface Hall {
  espece: string;
  e: Espece;
  o: Repere;
  pupitre: string;
  sortie: Vec;
  chef?: string;
  salles: Array<Rep | undefined>;
  origines: Vec[];
  construites: boolean[];
  /** Numéro de sa première salle : les salles sont numérotées pour tout le jeu (base + i). */
  base: number;
}

interface Rep extends Representation {
  hall: Hall;
  /** Place dans hall.salles ; `salle` = hall.base + index. */
  index: number;
  salle: number;
  boss: string;
  centre: Vec;
  temps: number;
  etat: Record<string, unknown>;
  vivantsSet: Set<string>;
  fantomesSet: Set<string>;
  g: number;
  vide: number;
  /** Après la victoire : secondes avant de rendre la salle. */
  rappel?: number;
  /** Entités à détruire à la fin (miettes, butin). */
  objets: Set<string>;
  /** Tous ceux qui sont entrés (pour la fin, et le record). */
  noms: string[];
}

type Stats = { victoires: number; record: number; par: string };

export default function setup(ctx: ServerContext) {
  const bossC = ctx.defineComponent("boss", {
    espece: "string",
    nom: "string",
    mult: { type: "float32", default: 1 },
    phase: "string",
    message: "string",
    teinte: "string",
    haut: { type: "float32", default: 4 },
    salle: "int16",
  });
  const enSalle = ctx.defineComponent("enSalle", { salle: "int16", fantome: "boolean" });
  const pupitres = ctx.defineComponent("pupitre", {
    espece: "string",
    nom: "string",
    chef: "string",
    jauge: "float32",
    joueurs: "int16",
    mult: { type: "float32", default: 1 },
    message: "string",
    rayon: { type: "float32", default: 2.2 },
    record: "string",
  });
  const sorties = ctx.defineComponent("sortie", { salle: "int16", rayon: { type: "float32", default: 1.6 } });
  const etiquettes = ctx.defineComponent("etiquette", { texte: "string", taille: { type: "float32", default: 1 }, couleur: { type: "string", default: "#ffffff" } });

  const T = () => ctx.component("transform")!;
  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "?";
  const halls = new Map<string, Hall>();
  /** Boss -> représentation ; joueur -> représentation. */
  const parBoss = new Map<string, Rep>();
  const parJoueur = new Map<string, Rep>();
  const agite = new Set<string>();
  const surSortie = new Map<string, number>();
  /** Le y du sol de l'île, sur sa carte plate (les bâtiments y sont construits, puis posés sur la planète). */
  const sol = (x: number, z: number) => MER + hauteur(x, z) - 0.05;
  /**
   * Chaque bâtiment est construit à plat autour de son origine `o`, puis posé d'un bloc sur la
   * planète (physics/planete.ts). Les salles de spectacle sont « hors du monde » : rien n'y change.
   */
  const reperes = new WeakMap<Repere, RepereP>();
  const rp = (o: Repere) => {
    let r = reperes.get(o);
    if (!r) reperes.set(o, (r = repere({ x: o.x, y: o.y, z: o.z })));
    return r;
  };
  const sansRotation = { qx: 0, qy: 0, qz: 0, qw: 1 };

  // --- Construire --------------------------------------------------------------------------------

  function quat(rot: number, pente = 0) {
    const q = Quaternion.RotationYawPitchRoll(rot, pente, 0);
    return { qx: q.x, qy: q.y, qz: q.z, qw: q.w };
  }
  /** Repère local -> monde (la porte du bâtiment regarde vers +z local). */
  function monde(o: Repere, x: number, y: number, z: number): Vec {
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    return { x: o.x + x * c + z * s, y: o.y + y, z: o.z - x * s + z * c };
  }
  function local(o: Repere, p: Vec): Vec {
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const dx = p.x - o.x;
    const dz = p.z - o.z;
    return { x: dx * c - dz * s, y: p.y - o.y, z: dx * s + dz * c };
  }
  function bloc(o: Repere, b: Bloc): string {
    const id = ctx.world.create();
    T().add(id, rp(o).versPlanete({ ...monde(o, b.x, b.y, b.z), ...quat(o.rot, b.pente ?? 0) }));
    if (b.solide !== "invisible") {
      ctx.component("shape")?.add(id, { kind: b.kind ?? "box", sx: b.sx, sy: b.sy, sz: b.sz, color: b.color, glow: b.glow ?? 0 });
    }
    if (b.solide !== false && b.kind !== "cone") {
      const forme = b.kind === "sphere" || b.kind === "cylinder" ? b.kind : "box";
      ctx.component("body")?.add(id, { shape: forme, sx: b.sx, sy: b.sy, sz: b.sz, mass: 0 });
    }
    return id;
  }
  function etiquette(o: Repere, x: number, y: number, z: number, texte: string, taille: number, couleur = "#ffffff"): string {
    const id = ctx.world.create();
    T().add(id, rp(o).versPlanete({ ...monde(o, x, y, z), ...quat(o.rot) }));
    etiquettes.add(id, { texte, taille, couleur });
    return id;
  }
  function objet(p: Vec, sorte: string, retour: number, o?: Repere): string {
    const id = ctx.world.create();
    T().add(id, o ? rp(o).versPlanete({ ...p, ...sansRotation }) : p);
    ctx.component("butin")?.add(id, { sorte, retour, attente: 0 });
    return id;
  }

  /** Le hall d'une espèce, posé sur l'île (sur un socle qui rattrape la pente). */
  function construireHall(id: string, e: Espece): Hall {
    const { w, d, h } = HALL;
    const r0: Repere = { x: e.lieu.x, y: 0, z: e.lieu.z, rot: e.lieu.rot };
    // Le sol du hall : au-dessus du terrain partout sous le bâtiment et sous son portique.
    let haut = -Infinity;
    let bas = Infinity;
    for (let lx = -w / 2 - 1; lx <= w / 2 + 1; lx += 2) {
      for (let lz = -d / 2 - 1; lz <= d / 2 + 4; lz += 2) {
        const p = monde(r0, lx, 0, lz);
        const y = sol(p.x, p.z);
        haut = Math.max(haut, y);
        bas = Math.min(bas, y);
      }
    }
    const o: Repere = { ...r0, y: haut + 0.4 };
    const marbre = "#efe9df";
    const mur = e.lieu.couleur;
    const or = e.lieu.accent;
    // Socle et dallage.
    const hs = o.y - bas + 1.5;
    bloc(o, { x: 0, y: -hs / 2, z: 1.5, sx: w + 3, sy: hs, sz: d + 6, color: "#b9ab97" });
    bloc(o, { x: 0, y: -0.15, z: 1.5, sx: w + 2.4, sy: 0.3, sz: d + 5.4, color: marbre });
    // Rampe d'accès devant la porte, si le terrain est plus bas.
    const devant = monde(o, 0, 0, d / 2 + 4.2);
    const montee = o.y - sol(devant.x, devant.z);
    if (montee > 0.3) {
      const long = Math.max(3, montee / Math.tan((16 * Math.PI) / 180));
      const pente = Math.atan2(montee, long);
      const l = Math.hypot(long, montee);
      bloc(o, { x: 0, y: -montee / 2 - 0.25, z: d / 2 + 4.2 + long / 2, sx: 7, sy: 0.5, sz: l + 0.6, color: "#cfc4b2", pente });
    }
    // Murs, avec une grande porte devant.
    const ep = 0.4;
    bloc(o, { x: 0, y: h / 2, z: -d / 2, sx: w, sy: h, sz: ep, color: mur });
    bloc(o, { x: -w / 2, y: h / 2, z: 0, sx: ep, sy: h, sz: d, color: mur });
    bloc(o, { x: w / 2, y: h / 2, z: 0, sx: ep, sy: h, sz: d, color: mur });
    const porte = 6;
    const cote = (w - porte) / 2;
    bloc(o, { x: -(porte / 2 + cote / 2), y: h / 2, z: d / 2, sx: cote, sy: h, sz: ep, color: mur });
    bloc(o, { x: porte / 2 + cote / 2, y: h / 2, z: d / 2, sx: cote, sy: h, sz: ep, color: mur });
    bloc(o, { x: 0, y: (h + 5) / 2, z: d / 2, sx: porte, sy: h - 5, sz: ep, color: mur });
    // Toit et portique à colonnes, coupole dorée.
    bloc(o, { x: 0, y: h + 0.3, z: 1.6, sx: w + 1.2, sy: 0.6, sz: d + 4.4, color: marbre });
    bloc(o, { x: 0, y: h + 1.1, z: 1.6, sx: w - 2, sy: 1, sz: d + 2.4, color: or, solide: false, glow: 0.15 });
    bloc(o, { x: 0, y: h + 1.6, z: -1, sx: 11, sy: 7, sz: 11, color: or, kind: "sphere", solide: false, glow: 0.25 });
    for (const x of [-10.5, -6.5, 6.5, 10.5]) bloc(o, { x, y: h / 2, z: d / 2 + 2.8, sx: 1, sy: h, sz: 1, color: marbre, kind: "cylinder" });
    etiquette(o, 0, h - 1.6, d / 2 + 3.4, e.lieu.nom.toUpperCase(), 2.2, or);
    // Intérieur : scène, rideaux, lustres, tapis rouge jusqu'au pupitre.
    bloc(o, { x: 0, y: 0.4, z: -d / 2 + 2.5, sx: w - 4, sy: 0.8, sz: 4.6, color: "#6b3e26" });
    bloc(o, { x: 0, y: 4.6, z: -d / 2 + 0.4, sx: w - 5, sy: 7.6, sz: 0.3, color: "#a3172f", solide: false, glow: 0.12 });
    bloc(o, { x: 0, y: 0.02, z: 3, sx: 3.4, sy: 0.04, sz: d - 5, color: "#b3122e", solide: false });
    for (const z of [-3, 4]) bloc(o, { x: 0, y: h - 1.6, z, sx: 1.6, sy: 1.6, sz: 1.6, color: "#fff2c4", kind: "sphere", solide: false, glow: 1 });
    for (const x of [-w / 2 + 0.4, w / 2 - 0.4]) {
      for (const z of [-5, 0, 5]) bloc(o, { x, y: 4.5, z, sx: 0.2, sy: 0.9, sz: 0.5, color: "#ffd27a", solide: false, glow: 1 });
    }
    // Le pupitre, au pied de la scène.
    const pz = -d / 2 + 6.5;
    bloc(o, { x: 0, y: 0.55, z: pz, sx: 0.25, sy: 1.1, sz: 0.25, color: "#2b2b2b", kind: "cylinder" });
    bloc(o, { x: 0, y: 1.2, z: pz, sx: 1.1, sy: 0.08, sz: 0.8, color: "#2b2b2b", pente: -0.5, solide: false });
    const pupitre = ctx.world.create();
    T().add(pupitre, rp(o).versPlanete({ ...monde(o, 0, 1.6, pz), ...sansRotation }));
    pupitres.add(pupitre, { espece: id, nom: e.nom, rayon: 2.4 });
    ctx.component("shape")?.add(pupitre, { kind: "cylinder", sx: 0.05, sy: 0.7, sz: 0.05, color: "#ffffff", glow: 0.8 });
    // De quoi se préparer.
    for (const [x, z, s] of [[-9, 6, "munitions"], [9, 6, "munitions"], [-9, 2, "soin"], [9, 2, "munitions"]] as const) {
      objet(monde(o, x, 0.6, z), s, 40, o);
    }
    const sortie = monde(o, 0, 1.2, d / 2 + 6);
    const origines = Array.from({ length: SALLES }, (_, i) => ({ x: 1200 + halls.size * 400, y: -100, z: -150 + i * 100 }));
    return { espece: id, e, o, pupitre, sortie, salles: [], origines, construites: [], base: halls.size * SALLES };
  }

  /** La salle de spectacle n° `i` d'un hall (construite à sa première représentation). */
  function construireSalle(hall: Hall, i: number) {
    if (hall.construites[i]) return;
    hall.construites[i] = true;
    const o: Repere = { ...hall.origines[i]!, rot: 0 };
    const { x: X, z: Z, h: H } = DEMI;
    const mur = "#3b1d2e";
    const or = hall.e.lieu.accent;
    bloc(o, { x: 0, y: -0.5, z: 0, sx: 2 * X + 2, sy: 1, sz: 2 * Z + 2, color: "#5a3a26" });
    bloc(o, { x: 0, y: H + 0.5, z: 0, sx: 2 * X + 2, sy: 1, sz: 2 * Z + 2, color: "#2a1420" });
    bloc(o, { x: -X - 0.5, y: H / 2, z: 0, sx: 1, sy: H + 2, sz: 2 * Z + 2, color: mur });
    bloc(o, { x: X + 0.5, y: H / 2, z: 0, sx: 1, sy: H + 2, sz: 2 * Z + 2, color: mur });
    bloc(o, { x: 0, y: H / 2, z: -Z - 0.5, sx: 2 * X + 2, sy: H + 2, sz: 1, color: mur });
    bloc(o, { x: 0, y: H / 2, z: Z + 0.5, sx: 2 * X + 2, sy: H + 2, sz: 1, color: mur });
    // Scène et rideau.
    bloc(o, { x: 0, y: SCENE.y / 2, z: (SCENE.z - Z) / 2, sx: 26, sy: SCENE.y, sz: Z + SCENE.z, color: "#7a4a2c" });
    bloc(o, { x: 0, y: 7, z: -Z + 0.3, sx: 30, sy: 12, sz: 0.4, color: "#a3172f", solide: false, glow: 0.15 });
    bloc(o, { x: 0, y: 12.5, z: -Z + 0.6, sx: 31, sy: 1.6, sz: 0.6, color: or, solide: false, glow: 0.35 });
    // Gradins (balcon) au-dessus de l'entrée, fermés par une rambarde qu'on ne traverse pas.
    const prof = Z - BALCON.z;
    bloc(o, { x: 0, y: BALCON.y - 0.5, z: BALCON.z + prof / 2, sx: 2 * X, sy: 1, sz: prof, color: "#6b2238" });
    bloc(o, { x: 0, y: BALCON.y + 1.8, z: BALCON.z, sx: 2 * X, sy: 3.6, sz: 0.3, color: "#000000", solide: "invisible" });
    bloc(o, { x: 0, y: BALCON.y + 1, z: BALCON.z, sx: 2 * X, sy: 0.12, sz: 0.12, color: or, solide: false, glow: 0.8 });
    for (let x = -X + 2; x <= X - 2; x += 4) bloc(o, { x, y: BALCON.y + 0.5, z: BALCON.z, sx: 0.12, sy: 1, sz: 0.12, color: or, solide: false, glow: 0.5 });
    // Lustres, appliques.
    for (const x of [-10, 0, 10]) {
      bloc(o, { x, y: H - 1.2, z: -1, sx: 0.08, sy: 2.4, sz: 0.08, color: "#222222", kind: "cylinder", solide: false });
      bloc(o, { x, y: H - 2.6, z: -1, sx: 1.8, sy: 1.8, sz: 1.8, color: "#fff2c4", kind: "sphere", solide: false, glow: 1 });
    }
    for (const x of [-X + 0.2, X - 0.2]) {
      for (const z of [-9, -2, 5]) bloc(o, { x, y: 6, z, sx: 0.2, sy: 1, sz: 0.5, color: "#ffd27a", solide: false, glow: 1 });
    }
    // Sorties de secours : par terre près de l'entrée, et dans les gradins.
    for (const p of [{ x: X - 3, y: 0.06, z: 7 }, { x: -X + 3, y: BALCON.y + 0.06, z: (BALCON.z + Z) / 2 }]) {
      const s = ctx.world.create();
      T().add(s, monde(o, p.x, p.y, p.z));
      sorties.add(s, { salle: hall.base + i, rayon: 1.6 });
      ctx.component("shape")?.add(s, { kind: "torus", sx: 2.6, sy: 0.15, sz: 2.6, color: "#3dff7a", glow: 1 });
      etiquette(o, p.x, p.y + 2.4, p.z, "SORTIE", 0.9, "#3dff7a");
    }
    // Munitions et soins qui reviennent.
    for (const [x, z, s, r] of [[-15, -3, "munitions", 15], [15, -3, "munitions", 15], [-15, 4, "munitions", 15], [15, 4, "soin", 30], [-6, 8, "soin", 30]] as const) {
      objet(monde(o, x, 0.6, z), s, r);
    }
  }

  // --- Représentations ---------------------------------------------------------------------------

  const enfants = (id: string) => {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  };
  function pesanteur(id: string, gr: number) {
    for (const e of enfants(id)) {
      const b = ctx.component("body")?.get(e);
      if (b && b.gravity !== gr) b.gravity = gr;
    }
  }
  function teleporter(id: string, p: Vec | Pose) {
    const t = T().get(id);
    if (t) Object.assign(t, { qx: 0, qy: 0, qz: 0, qw: 1, ...p });
  }
  const hasard = (a: number) => (Math.random() - 0.5) * 2 * a;
  function versLeHall(hall: Hall, id: string) {
    teleporter(id, rp(hall.o).versPlanete({ x: hall.sortie.x + hasard(2.5), y: hall.sortie.y, z: hall.sortie.z + hasard(1), ...sansRotation }));
  }
  function dansLesGradins(rep: Rep): Vec {
    // Loin de la sortie des gradins (côté -x), pour ne pas sortir sans le vouloir.
    return { x: rep.centre.x + 2 + Math.random() * (DEMI.x - 5), y: rep.centre.y + BALCON.y + 1.4, z: rep.centre.z + (BALCON.z + DEMI.z) / 2 + hasard(1) };
  }
  function quitter(id: string) {
    const rep = parJoueur.get(id);
    if (!rep) return;
    rep.vivantsSet.delete(id);
    rep.fantomesSet.delete(id);
    parJoueur.delete(id);
    enSalle.remove(id);
    pesanteur(id, 1);
    surSortie.delete(id);
  }

  function lever(hall: Hall, joueurs: string[]) {
    const libre = hall.salles.findIndex((s) => !s);
    const index = libre < 0 ? hall.salles.length : libre;
    const salle = hall.base + index;
    construireSalle(hall, index);
    const centre = hall.origines[index]!;
    // Le prestige (plugin progression) rend le boss plus coriace : ses pv, pas son multiplicateur.
    const difficulte = { facteur: 1, prestige: 0 };
    ctx.emit("progression:difficulte", difficulte);
    const mult = multiplicateur(joueurs.length);
    const e = hall.e;
    const pv = Math.round(e.pv * mult * Math.max(1, difficulte.facteur));
    const boss = ctx.world.create();
    T().add(boss, { x: centre.x, y: centre.y + SCENE.y + e.corps.hauteur / 2, z: centre.z + SCENE.z - 3 });
    ctx.component("vie")?.add(boss, { pv, max: pv, nom: e.nom });
    bossC.add(boss, { espece: hall.espece, nom: e.nom, mult, phase: "", message: "", teinte: "", haut: e.corps.hauteur, salle });
    ctx.component("body")?.add(boss, { shape: "capsule", sx: e.corps.diametre, sy: e.corps.hauteur, sz: e.corps.diametre, mass: 0, kinematic: true });
    const rep: Rep = {
      hall,
      index,
      salle,
      boss,
      mult,
      centre,
      demi: DEMI,
      temps: 0,
      etat: {},
      vivantsSet: new Set(joueurs),
      fantomesSet: new Set(),
      g: 1,
      vide: 0,
      objets: new Set(),
      noms: joueurs.map(nomDe),
      vivants: () => [...rep.vivantsSet],
      fantomes: () => [...rep.fantomesSet],
      dire: (texte) => {
        const b = bossC.get(boss);
        if (b) b.message = texte;
      },
      gravite: (gr) => void (rep.g = gr),
      miettes: () => {
        const p = { x: centre.x + hasard(DEMI.x - 4), y: centre.y + 0.7, z: centre.z + hasard(4) + 1 };
        const id = objet(p, "miettes", 0);
        ctx.component("shape")?.add(id, { kind: "ellipsoid", sx: 0.9, sy: 0.35, sz: 0.6, color: "#ffcf6b", glow: 0.9 });
        rep.objets.add(id);
      },
      annonce: (texte, sous = "") => {
        for (const id of [...rep.vivantsSet, ...rep.fantomesSet]) ctx.sendTo(id, "annonce", { texte, sous });
      },
    };
    hall.salles[index] = rep;
    parBoss.set(boss, rep);
    joueurs.forEach((id, k) => {
      parJoueur.set(id, rep);
      enSalle.add(id, { salle, fantome: false });
      const n = joueurs.length;
      teleporter(id, { x: centre.x + (n === 1 ? 0 : -8 + (16 * k) / (n - 1)), y: centre.y + 1.5, z: centre.z + 6 + (k % 2) });
    });
    e.debut(rep);
    rep.annonce(`${e.nom}`, `${joueurs.length} joueur${joueurs.length > 1 ? "s" : ""} · puissance ${affiche(mult)}`);
    ctx.broadcast("nouvelle", { texte: `${e.lieu.nom} : ${joueurs.map(nomDe).join(", ")} affronte${joueurs.length > 1 ? "nt" : ""} ${e.nom} (${affiche(mult)})` });
    ctx.log(`${e.nom} : salle ${salle}, ${joueurs.length} joueur(s), ${affiche(mult)}`);
  }

  /** Rendre la salle : tout le monde revient au hall, le boss et ce qu'il a laissé disparaissent. */
  function terminer(rep: Rep) {
    try {
      rep.hall.e.fin?.(rep);
    } finally {
      for (const id of [...rep.vivantsSet, ...rep.fantomesSet]) {
        quitter(id);
        versLeHall(rep.hall, id);
      }
      for (const id of rep.objets) ctx.world.destroy(id);
      parBoss.delete(rep.boss);
      ctx.world.destroy(rep.boss);
      rep.hall.salles[rep.index] = undefined;
    }
  }

  function victoire(rep: Rep) {
    const e = rep.hall.e;
    const t = T().get(rep.boss);
    const objets = butin(rep.mult, e.uniques);
    const c = { x: t?.x ?? rep.centre.x, y: rep.centre.y + 0.8, z: Math.max(rep.centre.z + SCENE.z + 2, (t?.z ?? rep.centre.z) + 2) };
    objets.forEach((s, k) => {
      const a = (k / objets.length) * Math.PI * 2;
      const r = 2 + (k % 3) * 1.3;
      rep.objets.add(objet({ x: c.x + Math.cos(a) * r, y: c.y, z: c.z + Math.sin(a) * r }, s, 0));
    });
    // Les fantômes redescendent ramasser leur part.
    for (const id of [...rep.fantomesSet]) ressusciter(rep, id, { x: c.x + hasard(4), y: c.y + 1, z: c.z + 5 });
    rep.rappel = RAPPEL;
    rep.g = 1;
    const b = bossC.get(rep.boss);
    if (b) b.phase = "vaincu";
    ctx.component("body")?.remove(rep.boss);
    ctx.component("vie")?.remove(rep.boss);
    rep.annonce("Bravo !", `${e.nom} est vaincu à ${affiche(rep.mult)} : le butin est sur scène. Retour au hall dans ${RAPPEL} s.`);
    ctx.broadcast("nouvelle", { texte: `${rep.noms.join(", ")} ${rep.noms.length > 1 ? "ont" : "a"} vaincu ${e.nom} à ${affiche(rep.mult)} !` });
    ctx.emit("boss:vaincu", { espece: rep.hall.espece, mult: rep.mult, joueurs: [...rep.vivantsSet] });
    ctx.emit("progression:avance", { id: `${rep.hall.espece}:vaincre`, valeur: 1, par: rep.noms.join(", ") });
    // Le record de l'espèce (une écriture par victoire : rare).
    const cle = `stats:${rep.hall.espece}`;
    const s = ctx.store.get<Stats>(cle) ?? { victoires: 0, record: 0, par: "" };
    s.victoires++;
    if (rep.mult > s.record) {
      s.record = rep.mult;
      s.par = rep.noms.join(", ");
    }
    ctx.store.set(cle, s);
    record(rep.hall);
  }

  function record(hall: Hall) {
    const s = ctx.store.get<Stats>(`stats:${hall.espece}`);
    const p = pupitres.get(hall.pupitre);
    if (p && s) p.record = `${s.victoires} victoire${s.victoires > 1 ? "s" : ""} · record ${affiche(s.record)} (${s.par})`;
  }

  function ressusciter(rep: Rep, id: string, p: Vec) {
    rep.fantomesSet.delete(id);
    rep.vivantsSet.add(id);
    const s = enSalle.get(id);
    if (s) s.fantome = false;
    const v = ctx.component("vie")?.get(id);
    if (v) v.pv = v.max;
    teleporter(id, p);
  }

  // --- Événements --------------------------------------------------------------------------------

  // Les espèces se déclarent pendant leur setup ; on ne peut bâtir qu'une fois le monde prêt.
  const especes = new Map<string, Espece>();
  let pret = false;
  const batir = (id: string, espece: Espece) => {
    if (halls.has(id)) return;
    const hall = construireHall(id, espece);
    halls.set(id, hall);
    record(hall);
    ctx.log(`${espece.nom} : ${espece.lieu.nom} en (${Math.round(espece.lieu.x)}, ${Math.round(espece.lieu.z)})`);
  };
  ctx.on("boss:espece", ({ id, espece }) => {
    especes.set(id, espece);
    if (pret) batir(id, espece);
  });
  ctx.on("world:ready", () => {
    pret = true;
    for (const [id, e] of especes) batir(id, e);
  });
  // Relance de prestige : victoires et records repartent de zéro.
  ctx.on("progression:relance", () => {
    for (const hall of halls.values()) {
      ctx.store.delete(`stats:${hall.espece}`);
      const p = pupitres.get(hall.pupitre);
      if (p) p.record = "";
    }
  });
  // Un objectif par espèce (plugin progression) : la vaincre, toute la carte en profite.
  ctx.on("progression:declarer", (d) => {
    for (const [id, e] of especes) {
      d.objectifs.push({ id: `${id}:vaincre`, titre: `Vaincre ${e.nom}`, detail: `${e.lieu.nom}, sur l'Île Sauvage : maintenir E au pupitre pour lever le rideau.`, dessin: e.dessin });
    }
  });

  ctx.onMessage("diriger", z.object({ agite: z.boolean() }), (from, { agite: a }) => {
    if (a) agite.add(from);
    else agite.delete(from);
  });

  ctx.on("player:leave", ({ id }) => {
    agite.delete(id);
    quitter(id);
  });

  // Mort dans une salle : direction les gradins.
  ctx.on("combat:reapparition", (r) => {
    const rep = parJoueur.get(r.id);
    if (!rep || rep.rappel !== undefined) return;
    rep.vivantsSet.delete(r.id);
    rep.fantomesSet.add(r.id);
    const s = enSalle.get(r.id);
    if (s) s.fantome = true;
    pesanteur(r.id, 1);
    Object.assign(r, dansLesGradins(rep));
    ctx.sendTo(r.id, "annonce", { texte: "Dans les gradins", sous: `Ton public encourage les autres (+${Math.round(BONUS_PUBLIC * 100)} % de dégâts). Des miettes magiques peuvent te ramener.` });
  });

  // Les fantômes ne blessent ni ne sont blessés ; pas de tirs entre partenaires ; le public chauffe la salle.
  ctx.on("combat:degats", (d) => {
    if (!(d.montant > 0)) return;
    const cible = parJoueur.get(d.id);
    const auteur = d.par ? parJoueur.get(d.par) : undefined;
    if (cible?.fantomesSet.has(d.id)) d.montant = 0;
    else if (auteur?.fantomesSet.has(d.par!)) d.montant = 0;
    else if (cible && auteur && cible === auteur && d.id !== d.par) d.montant = 0;
    const rep = parBoss.get(d.id);
    if (rep && auteur === rep && d.montant > 0) d.montant *= 1 + BONUS_PUBLIC * rep.fantomesSet.size;
  });

  ctx.on("combat:ko", ({ id }) => {
    const rep = parBoss.get(id);
    if (!rep || rep.rappel !== undefined) return;
    if (rep.hall.e.ko(rep)) victoire(rep);
  });

  // Les miettes magiques : ressuscitent le premier fantôme de la salle.
  ctx.on("combat:ramasse", (q) => {
    if (q.sorte !== "miettes") return;
    const rep = parJoueur.get(q.id);
    if (!rep || !rep.vivantsSet.has(q.id)) return;
    const fantome = rep.fantomes()[0];
    if (!fantome) return;
    const t = T().get(q.id)!;
    ressusciter(rep, fantome, { x: t.x + hasard(1.5), y: t.y + 1, z: t.z + hasard(1.5) });
    rep.annonce(`${nomDe(fantome)} revient !`, `grâce aux miettes de ${nomDe(q.id)}`);
    q.pris = true;
  });

  // --- Chaque pas --------------------------------------------------------------------------------

  ctx.on("tick", ({ dt }) => {
    const joueurs = ctx.world.query("player", "transform");

    for (const hall of halls.values()) {
      const p = pupitres.get(hall.pupitre);
      const pt = T().get(hall.pupitre);
      if (!p || !pt) continue;
      // Qui est dans le hall ?
      const dedans = joueurs.filter((id) => {
        if (parJoueur.has(id)) return false;
        const w = T().get(id)!;
        const l = local(hall.o, rp(hall.o).versPlat({ x: w.x, y: w.y, z: w.z }));
        return Math.abs(l.x) < HALL.w / 2 && Math.abs(l.z) < HALL.d / 2 && l.y > -1 && l.y < HALL.h;
      });
      p.joueurs = dedans.length;
      p.mult = multiplicateur(Math.max(1, dedans.length));
      // Le chef d'orchestre : maintient E au pupitre.
      // Comparés à plat, dans le hall (sur la planète, il penche).
      const ptp = rp(hall.o).versPlat({ x: pt.x, y: pt.y, z: pt.z });
      const pres = (id: string) => {
        const w = T().get(id);
        const t = w && rp(hall.o).versPlat({ x: w.x, y: w.y, z: w.z });
        return !!t && Math.hypot(t.x - ptp.x, t.z - ptp.z) < p.rayon && Math.abs(t.y - ptp.y) < 2.5;
      };
      if (hall.chef && !(agite.has(hall.chef) && pres(hall.chef) && dedans.includes(hall.chef))) hall.chef = undefined;
      hall.chef ??= dedans.find((id) => agite.has(id) && pres(id));
      if (hall.chef) {
        p.chef = nomDe(hall.chef);
        p.jauge = Math.min(1, p.jauge + dt / DUREE_JAUGE);
        p.message = `${p.chef} dirige l'orchestre… les portes se ferment dans ${Math.ceil((1 - p.jauge) * DUREE_JAUGE)} s`;
        if (p.jauge >= 1) {
          if (hall.salles.filter(Boolean).length >= SALLES) {
            p.message = "Toutes les salles jouent déjà : attendez la fin d'une représentation.";
          } else {
            lever(hall, dedans);
            agite.delete(hall.chef);
          }
          hall.chef = undefined;
          p.jauge = 0;
        }
      } else {
        p.chef = "";
        p.jauge = Math.max(0, p.jauge - dt * 0.5);
        const enCours = hall.salles.filter(Boolean).length;
        p.message = `Maintiens E au pupitre pour réveiller ${hall.e.nom}${enCours ? ` · ${enCours} représentation${enCours > 1 ? "s" : ""} en cours` : ""}`;
      }
    }

    // Les représentations.
    for (const rep of [...parBoss.values()]) {
      rep.temps += dt;
      if (rep.vivantsSet.size + rep.fantomesSet.size === 0) {
        terminer(rep);
        continue;
      }
      if (rep.rappel !== undefined) {
        rep.rappel -= dt;
        if (rep.rappel <= 0) terminer(rep);
        continue;
      }
      rep.hall.e.tick(rep, dt);
      if (!parBoss.has(rep.boss)) continue;
      for (const id of rep.vivantsSet) pesanteur(id, rep.g);
      if (rep.vivantsSet.size === 0) {
        if (rep.vide === 0) rep.annonce("Plus personne debout", `Relâche dans ${RELACHE} s si personne ne revient.`);
        rep.vide += dt;
        if (rep.vide >= RELACHE) {
          rep.annonce("Relâche", `${rep.hall.e.nom} se rassoit. Retour au hall.`);
          terminer(rep);
        }
      } else rep.vide = 0;
    }

    // Sorties de secours.
    for (const [sid, s] of sorties.entries()) {
      const st = T().get(sid);
      if (!st) continue;
      for (const [id, rep] of parJoueur) {
        if (rep.salle !== s.salle) continue;
        const t = T().get(id);
        if (!t || Math.hypot(t.x - st.x, t.z - st.z) > s.rayon || Math.abs(t.y - st.y) > 2) continue;
        const n = (surSortie.get(id) ?? 0) + dt;
        surSortie.set(id, n);
        if (n >= SORTIE_S) {
          quitter(id);
          versLeHall(rep.hall, id);
          ctx.sendTo(id, "annonce", { texte: "Sorti·e", sous: "Tu as quitté la représentation." });
        }
      }
    }
    for (const id of surSortie.keys()) {
      const rep = parJoueur.get(id);
      const t = T().get(id);
      const sur = !!rep && !!t && [...sorties.entries()].some(([sid, s]) => {
        const st = T().get(sid);
        return s.salle === rep.salle && !!st && Math.hypot(t.x - st.x, t.z - st.z) <= s.rayon && Math.abs(t.y - st.y) <= 2;
      });
      if (!sur) surSortie.delete(id);
    }
  });
}
