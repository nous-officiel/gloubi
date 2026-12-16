/**
 * La grande bataille : un meneur de jeu contre tous les autres, façon 14-18.
 *
 * - Un joueur appuie sur Y (message « lancer ») : compte à rebours, puis tous les joueurs présents
 *   sont téléportés dans le champ de bataille. Chacun tire un camp au hasard (les Bleus — uniforme
 *   français bleu horizon — ou les Gris — feldgrau allemand —, teinte aussi du pantin du peep) et
 *   part de sa propre tranchée. Le lanceur devient le **meneur** : il n'est pas un coureur, il
 *   flotte au-dessus du champ (pesanteur 0), voit tout du dessus (le client passe la caméra en vue
 *   de兹dessus) et doit **empêcher les coureurs d'atteindre la tranchée d'en face**.
 * - Les coureurs, en troisième personne, doivent **traverser le no man's land** sous les balles,
 *   en ramassant les armes posées dans leur tranchée pour abattre les vagues d'en face.
 *   Arrivé dans la tranchée d'en face, un coureur est téléporté à la tribune : spectateur en vue
 *   libre de la fin de la partie. **La partie est finie quand tous les coureurs ont traversé** (ou
 *   au bout de DUREE : le front a tenu, le meneur gagne).
 * - Les outils du meneur (au curseur, côté client) : **salve de bombes** au clic (un cercle rouge
 *   marque le point d'impact BOMBE.delai secondes avant l'explosion, qui blesse et projette tout
 *   ce qui a des pv autour, et creuse un cratère), **vagues de soldats** (touche J : des
 *   Stosstrupp casqués, fusil au poing, qui traquent les coureurs), et **mitrailleuses** (touche K :
 *   trépied, bouclier et canon ; elles tirent toutes seules sur le coureur le plus proche ; les
 *   coureurs peuvent les détruire, elles portent `vie`).
 * - Le terrain : de la boue striée, des cratères, des ceintures de barbelés, des arbres
 *   déchiquetés, des ruines, des colonnes de fumée à l'horizon, et deux tranchées à passerelles,
 *   marches de tir, sacs de sable crénelés, parois de planches et échelles.
 * - L'arsenal au fond de chaque tranchée (ARSENAL) : fusils Lebel, mitraillette, pistolet,
 *   munitions et soin — les coureurs tirent (touches 1, 2, 3 pour changer d'arme).
 * - Le champ est « hors du monde » (physics/planete.ts : une poche plate, on ne peut y arriver
 *   qu'en y étant téléporté). Le plugin combat y laisse tirer et blesser pendant la bataille
 *   (`combat:zone`), et un coureur mort reprend sa place dans sa tranchée (`combat:reapparition`).
 *
 * Les règles et mesures sont dans regles.ts (fonctions pures, testées sans serveur).
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../combat/types.js";
import type {} from "../movement/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import {
  ARSENAL,
  BALLE,
  BLEUS,
  BOMBE,
  BOMBE_EVERY,
  CICATRICES,
  DUREE,
  DECOMPTE,
  dansLeChamp,
  GRIS,
  HAUTEUR_MENEUR,
  LONG,
  LARG,
  MITR_BALLE,
  MITR_EVERY,
  MITR_MAX,
  MITR_PORT,
  MITR_PV,
  ORIGINE,
  PV_SOLDAT,
  RATAGE,
  REFLEXION,
  repartir,
  SOLDATS_MAX,
  TIR,
  tranchee,
  tribune,
  VAGUE_EVERY,
  VAGUE_N,
  VUE,
  estArrive,
  type Camp as CampT,
} from "./regles.js";
import "./types.js";

interface Vec {
  x: number;
  y: number;
  z: number;
}

const campDe = (nom: string): CampT => (nom === BLEUS.nom ? BLEUS : GRIS);
const local = (x: number, z: number) => ({ x: x - ORIGINE.x, z: z - ORIGINE.z });
const auChamp = (v: { x: number; z: number }) => ({ x: Math.max(-LARG / 2 + 2, Math.min(LARG / 2 - 2, v.x)), z: Math.max(-LONG / 2 + 2, Math.min(LONG / 2 - 2, v.z)) });

export default function setup(ctx: ServerContext) {
  const CAMPS = [BLEUS, GRIS];
  const T = () => ctx.component("transform")!;
  const parties = ctx.defineComponent("partie", { phase: "string", chrono: "float32", lanceur: "string", coureurs: "int8", arrives: "int8" });
  const campsC = ctx.defineComponent("camp", { nom: "string" });
  ctx.on("world:ready", () => {
    const id = ctx.world.create();
    parties.add(id, { phase: "place", chrono: 0, lanceur: "", coureurs: 0, arrives: 0 });
  });

  let phase: "place" | "decompte" | "bataille" = "place";
  let temps = 0;
  let chrono = 0;
  /** Le meneur : celui qui voit du dessus et défend (celui qui a lancé, ou son successeur). */
  let meneur = "";
  /** La dernière seconde entière écrite dans le composant (on ne synchronise que les changements). */
  let ecrit = -1;
  /** Les coureurs pas encore arrivés, et le total du début de partie. */
  const camps = new Map<string, CampT>();
  let total = 0;
  /** Ceux qui ont traversé : spectateurs sur la tribune. */
  const arrives = new Set<string>();
  /** La couleur du peep de chaque coureur avant la bataille (l'uniforme est rendu à la fin). */
  const couleurs = new Map<string, string>();

  function maj() {
    for (const [, p] of parties.entries()) {
      if (p.phase !== phase) p.phase = phase;
      if (p.lanceur !== meneur) p.lanceur = meneur;
      const arrive = arrives.size;
      if (p.arrives !== arrive) p.arrives = arrive;
      if (p.coureurs !== total) p.coureurs = total;
      const seconde = Math.max(0, Math.ceil(chrono));
      if (seconde !== ecrit) {
        ecrit = seconde;
        p.chrono = seconde;
      }
    }
  }

  function teleporter(id: string, p: Vec) {
    const t = T().get(id);
    if (t) Object.assign(t, { x: ORIGINE.x + p.x, y: ORIGINE.y + p.y, z: ORIGINE.z + p.z, qx: 0, qy: 0, qz: 0, qw: 1 });
  }

  /** Ce qui entoure un corps (lui et les membres de son pantin) : à ignorer dans les rayons. */
  function groupe(id: string): string[] {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  }

  /** La pesanteur d'un joueur et de son pantin (le meneur flotte, 0). */
  function pesanteur(id: string, gr: number) {
    for (const e of groupe(id)) {
      const b = ctx.component("body")?.get(e);
      if (b && b.gravity !== gr) b.gravity = gr;
    }
  }

  function vueLibre(de: Vec, vers: Vec, ignore: string[]): boolean {
    const q: { from: Vec; to: Vec; ignore: string[]; hit?: { distance: number } } = { from: de, to: vers, ignore };
    ctx.emit("physics:raycast", q as never);
    return !q.hit;
  }

  // --- Le champ de bataille ----------------------------------------------------------------------

  let construit = false;

  /** Le fond de tranchée suit une faible ondulation (les sacs de sable aussi). */
  const jzDe = (x: number, z: number) => z + Math.sin(x * 0.13) * 2;

  /** Un bloc du champ : une forme (sauf mur invisible), souvent solide, aux coordonnées locales. */
  function bloc(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, o: { kind?: string; solide?: boolean | "invisible"; glow?: number; rot?: number; pente?: number } = {}): string {
    const id = ctx.world.create();
    const q = Quaternion.RotationYawPitchRoll(o.rot ?? 0, o.pente ?? 0, 0);
    T().add(id, { x: ORIGINE.x + x, y, z: ORIGINE.z + z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
    if (o.solide !== "invisible") {
      ctx.component("shape")?.add(id, { kind: o.kind ?? "box", sx, sy, sz, color, glow: o.glow ?? 0 });
    }
    if (o.solide !== false) {
      const forme = o.kind === "cylinder" || o.kind === "sphere" ? o.kind : "box";
      ctx.component("body")?.add(id, { shape: forme, sx, sy, sz, mass: 0 });
    }
    return id;
  }

  /** Un élément couché (fils de fer, passerelles, troncs, canons) : direction `rot`, longueur `long`. */
  function couche(x: number, y: number, z: number, long: number, ep: number, color: string, rot: number, o: { solide?: boolean | "invisible"; pente?: number } = {}): string {
    return bloc(x, y, z, ep, long, ep, color, { kind: "cylinder", rot, pente: o.pente ?? Math.PI / 2, solide: o.solide });
  }

  function lumiere(x: number, y: number, z: number) {
    bloc(x, y - 2, z, 0.12, 4, 0.12, "#3d3226", { kind: "cylinder" });
    const id = bloc(x, y, z, 0.3, 0.3, 0.3, "#ffd9a0", { kind: "sphere", glow: 1, solide: false });
    ctx.component("lumiere")?.add(id, { couleur: "#ffe0b0", portee: 38, intensite: 1.3 });
  }

  function butin(x: number, z: number, sorte: string, y = 1) {
    const id = ctx.world.create();
    T().add(id, { x: ORIGINE.x + x, y: ORIGINE.y + y, z: ORIGINE.z + z, qx: 0, qy: 0, qz: 0, qw: 1 });
    ctx.component("butin")?.add(id, { sorte, retour: 45, attente: 0 });
  }

  /** Un cratère d'obus : un bourrelet de terre, un fond sombre, parfois de la boue liquide. */
  function crater(x: number, z: number, r: number): string[] {
    const ids = [
      bloc(x, 0.3, z, r * 2.3, 0.5, r * 2.3, "#5d4c33", { kind: "torus", solide: false }),
      bloc(x, 0.04, z, r * 2, 0.1, r * 2, "#382e20", { kind: "ellipsoid", solide: false }),
    ];
    if (Math.random() < 0.35) ids.push(bloc(x + (Math.random() - 0.5) * r, 0.07, z + (Math.random() - 0.5) * r, r * 1.1, 0.12, r * 1.1, "#2e3a32", { kind: "ellipsoid", solide: false, glow: 0.05 }));
    return ids;
  }

  /** Une ceinture de barbelés : piquets en X, trois fils de travers, et des rouleaux sur le flanc. */
  function barbeles(z: number, de: number, a: number) {
    for (let x = de; x <= a; x += 4.5) {
      const wob = Math.sin(x * 0.35) * 0.8;
      for (const s of [-1, 1]) {
        bloc(x, 0.7, z + wob, 0.14, 1.6, 0.14, "#4d3a28", { kind: "cylinder", pente: s * 0.4, solide: false });
      }
    }
    const mil = (de + a) / 2;
    for (const [h, ep] of [[0.45, 0.045], [0.85, 0.045], [1.2, 0.055]] as const) {
      couche(mil, h, z + Math.sin(mil * 0.35) * 0.4, a - de, ep, "#33302b", Math.PI / 2, { solide: false });
    }
    for (let x = de + 1; x < a; x += 2.6) {
      bloc(x, 0.55, z + Math.sin(x * 0.35) * 0.8, 1.35, 0.045, 1.35, "#33302b", { kind: "torus", pente: Math.PI / 2 + (Math.random() - 0.5) * 0.3, solide: false });
    }
  }

  /** Un arbre déchiqueté : un tronc penché, une pointe éclatée, des moignons de branches. */
  function arbreMort(x: number, z: number) {
    const h = 4.5 + Math.random() * 3.5;
    const pen = (Math.random() - 0.5) * 0.3;
    const rot = Math.random() * Math.PI * 2;
    bloc(x, h / 2, z, 0.44, h, 0.44, "#4a3826", { kind: "cylinder", rot, pente: pen });
    bloc(x, h + 0.5, z, 0.52, 1.1, 0.52, "#3d2e1f", { kind: "cone", rot, pente: -pen * 2, solide: false });
    for (let i = 0; i < 2; i++) {
      const rotB = Math.random() * Math.PI * 2;
      const hb = h * (0.45 + Math.random() * 0.3);
      couche(x + Math.sin(rotB) * 0.3, hb, z + Math.cos(rotB) * 0.3, 1 + Math.random() * 0.8, 0.13, "#3d2e1f", rotB, { solide: false, pente: Math.PI / 2 + (Math.random() - 0.5) * 0.7 });
    }
  }

  /** Une souche et son pointe cassée, un tronc tombé en travers de la boue. */
  function souche(x: number, z: number) {
    bloc(x, 0.4, z, 0.55, 0.8, 0.55, "#4a3826", { kind: "cylinder", rot: Math.random() * 3 });
    bloc(x, 1, z, 0.5, 0.6, 0.5, "#3d2e1f", { kind: "cone", solide: false, rot: Math.random() * 3 });
  }

  function troncCouche(x: number, z: number) {
    const long = 5 + Math.random() * 3;
    couche(x, 0.35, z, long, 0.5, "#4a3826", Math.random() * Math.PI * 2);
    bloc(x + (Math.random() - 0.5) * long * 0.4, 0.3, z + (Math.random() - 0.5) * 1.5, 0.7, 0.6, 0.7, "#5d4c33", { kind: "ellipsoid", solide: false });
  }

  /** Un mur en ruine : des pans, un trou béant, des gravats au pied. */
  function ruine(x: number, z: number) {
    const rot = Math.random() * Math.PI;
    const haut = 1.6 + Math.random() * 1.4;
    const long = 5 + Math.random() * 4;
    const dx = Math.sin(rot);
    const dz = Math.cos(rot);
    bloc(x - dx * long * 0.3, haut / 2, z - dz * long * 0.3, long * 0.45, haut, 0.55, "#8a8172", { rot: rot + Math.PI / 2 });
    bloc(x + dx * long * 0.35, (haut / 2) * 0.7, z + dz * long * 0.35, long * 0.3, haut * 0.7, 0.55, "#7d7466", { rot: rot + Math.PI / 2 });
    for (let i = 0; i < 5; i++) {
      const d = (Math.random() - 0.5) * long;
      bloc(x + dx * d + (Math.random() - 0.5), 0.25, z + dz * d + (Math.random() - 0.5), 0.4 + Math.random() * 0.6, 0.3 + Math.random() * 0.3, 0.4 + Math.random() * 0.6, "#6d655a", { solide: false, rot: Math.random() * 3 });
    }
  }

  /** Une colonne de fumée à l'horizon : le bombardement continue ailleurs. */
  function colonneFumee(x: number, z: number) {
    for (let i = 0; i < 6; i++) {
      const r = 2 + i * 1.3;
      bloc(x + (Math.random() - 0.5) * i, 1.5 + i * 3.4, z + (Math.random() - 0.5) * i, r, r * 1.2, r, i % 2 ? "#4a4640" : "#5a564f", { kind: "ellipsoid", solide: false });
    }
  }

  /** Une tranchée : passerelle de planches, marche de tir, parapet de sacs crénelé, parois gazonnées de planches, échelles. */
  function trancheeDecors(camp: CampT) {
    const z = camp.z;
    const versEnnemi = Math.sign(0 - z) || 1;
    for (let x = -LARG / 2 + 4; x <= LARG / 2 - 4; x += 1.4) {
      if (Math.random() < 0.12) continue;
      bloc(x + (Math.random() - 0.5) * 0.2, 0.05, jzDe(x, z), 1.2, 0.08, 2.2, "#6d5335", { solide: false, rot: (Math.random() - 0.5) * 0.15 });
    }
    // La marche de tir, côté ennemi : on monte dessus pour tirer au-dessus du parapet.
    bloc(0, 0.22, jzDe(0, z) + versEnnemi * 0.8, LARG - 10, 0.44, 1, "#6a5a40");
    // Le parapet : des sacs de sable individuels, crénelés.
    for (let x = -LARG / 2 + 4; x <= LARG / 2 - 4; x += 1.2) {
      if (Math.random() < 0.25) continue; // un créneau : on peut monter tirer
      const jz = jzDe(x, z) + versEnnemi * 1.5;
      const deux = Math.random() < 0.5;
      bloc(x + (Math.random() - 0.5) * 0.4, 0.28, jz + (Math.random() - 0.5) * 0.3, 1, 0.44, 0.6, "#a08f66", { rot: (Math.random() - 0.5) * 0.35, pente: (Math.random() - 0.5) * 0.12 });
      if (deux) bloc(x + (Math.random() - 0.5) * 0.4, 0.68, jz + (Math.random() - 0.5) * 0.35, 0.95, 0.42, 0.55, "#96855e", { solide: false, rot: (Math.random() - 0.5) * 0.4 });
    }
    // Les parois doublées de planches, avec leurs poteaux.
    for (let x = -LARG / 2 + 4; x <= LARG / 2 - 4; x += 1.8) {
      bloc(x, 0.55, jzDe(x, z) + versEnnemi * 1.1, 0.55, 1.1, 0.09, "#5d4a33", { solide: false, rot: (Math.random() - 0.5) * 0.2 });
      if (Math.random() < 0.5) bloc(x + 0.9, 0.7, jzDe(x, z) + versEnnemi * 1.3, 0.16, 1.5, 0.16, "#4d3a28", { kind: "cylinder", solide: false });
    }
    // Des échelles pour sortir vite (et une, cassée).
    for (let x = -LARG / 2 + 8; x <= LARG / 2 - 8; x += 14) {
      const jz = jzDe(x, z) - versEnnemi * 1.6;
      const pen = -versEnnemi * 0.22;
      const cassee = Math.random() < 0.25;
      for (const s of [-0.32, 0.32]) {
        bloc(x + s, 1, jz, 0.08, 2.3, 0.08, "#5d4a33", { kind: "cylinder", pente: pen, solide: false });
      }
      for (const h of cassee ? [0.6, 1.2] : [0.6, 1.2, 1.8]) {
        bloc(x, h, jz + versEnnemi * h * 0.22, 0.75, 0.06, 0.06, "#5d4a33", { solide: false });
      }
    }
    // Le drapeau du camp, au centre.
    bloc(0, 3.2, z, 0.14, 6.4, 0.14, "#3d3226", { kind: "cylinder" });
    bloc(versEnnemi * 1.1, 5.6, z, 0.1, 1.2, 2.2, camp.couleur, { solide: false, glow: 0.25 });
  }

  /** La tribune des spectateurs, au-dessus du bord ouest du champ. */
  function tribuneDecors() {
    const t = { x: -(LARG / 2 + 9), y: 26, z: 0, demi: 30 };
    bloc(t.x, t.y - 0.4, t.z, 9, 0.8, 2 * t.demi, "#6d5335");
    for (let i = 1; i <= 4; i++) {
      bloc(t.x - i * 1.6, t.y - 0.2 + i * 0.9, t.z, 1.8, 0.4, 2 * t.demi, "#7a5f3f");
    }
    // Un toit, des poteaux, et des garde-corps invisibles (pas de plongeon dans le no man's land).
    for (const z of [-t.demi + 2, 0, t.demi - 2]) bloc(t.x - 3, t.y + 4, z, 0.3, 8, 0.3, "#4d3a28", { kind: "cylinder" });
    bloc(t.x - 3, t.y + 8.2, t.z, 12, 0.4, 2 * t.demi, "#3f3a30", { solide: false });
    for (const [x, sx] of [[t.x + 4.4, 0.2], [t.x - 8.4, 0.2]] as const) {
      bloc(x, t.y + 1.5, t.z, sx, 4, 2 * t.demi, "#000000", { solide: "invisible" });
    }
    bloc(t.x - 2, t.y + 1.5, t.z - t.demi, 12, 4, 0.2, "#000000", { solide: "invisible" });
    bloc(t.x - 2, t.y + 1.5, t.z + t.demi, 12, 4, 0.2, "#000000", { solide: "invisible" });
    lumiere(t.x, t.y + 7, 0);
  }

  function construireChamp() {
    if (construit) return;
    construit = true;
    // Le sol de boue, strié de plaques plus sombres (la pluie, les pas).
    bloc(0, -0.5, 0, LARG + 30, 1, LONG + 30, "#6a5a40");
    for (let i = 0; i < 40; i++) {
      const x = (Math.random() - 0.5) * (LARG + 20);
      const z = (Math.random() - 0.5) * (LONG + 20);
      bloc(x, 0.03, z, 2 + Math.random() * 5, 0.08, 2 + Math.random() * 5, "#5d4c36", { kind: "ellipsoid", solide: false });
    }
    // Les trous d'obus du no man's land (décor : on se cachera quand même dedans, à flanc).
    for (let i = 0; i < 18; i++) {
      crater((Math.random() - 0.5) * (LARG - 8), (Math.random() - 0.5) * (LONG - 26), 1.5 + Math.random() * 2.5);
    }
    // Les ceintures de barbelés : trois lignes au centre, une devant chaque tranchée.
    for (const z of [-14, 0, 14]) barbeles(z, -LARG / 2 + 3, LARG / 2 - 3);
    barbeles(-20.5, -LARG / 2 + 2, LARG / 2 - 2);
    barbeles(20.5, -LARG / 2 + 2, LARG / 2 - 2);
    // Arbres déchiquetés, souches, troncs tombés.
    for (let i = 0; i < 8; i++) arbreMort((Math.random() - 0.5) * (LARG - 12), (Math.random() - 0.5) * (LONG - 40));
    for (let i = 0; i < 6; i++) souche((Math.random() - 0.5) * (LARG - 10), (Math.random() - 0.5) * (LONG - 34));
    for (let i = 0; i < 4; i++) troncCouche((Math.random() - 0.5) * (LARG - 14), (Math.random() - 0.5) * (LONG - 44));
    // Murs en ruine et gravats, colonnes de fumée à l'horizon.
    for (let i = 0; i < 4; i++) ruine((Math.random() - 0.5) * (LARG - 16), (Math.random() - 0.5) * (LONG - 46));
    colonneFumee(-(LARG / 2 + 11), -LONG / 4);
    colonneFumee(LARG / 2 + 10, LONG / 3);
    // Des caisses de ravitaillement et des obus non explosés, éparpillés.
    for (let i = 0; i < 10; i++) {
      const x = (Math.random() - 0.5) * (LARG - 14);
      const z = (Math.random() - 0.5) * (LONG - 40);
      bloc(x, 0.35, z, 1 + Math.random() * 0.8, 0.7, 0.7, "#5d4a33", { rot: Math.random() * 3 });
      if (Math.random() < 0.5) couche(x + 1.5, 0.14, z + 1, 1.1, 0.18, "#33302b", Math.random() * 3, { solide: false });
    }
    trancheeDecors(BLEUS);
    trancheeDecors(GRIS);
    tribuneDecors();
    // L'arsenal au fond de chaque tranchée : deux fusils, une mitraillette, un pistolet, des munitions, un soin.
    for (const camp of CAMPS) {
      ARSENAL.forEach((sorte, i) => butin(-14 + i * 4, camp.z + (i % 2 ? 0.6 : -0.6), sorte));
    }
    // Quelques lampadaires de campagne : le champ est « hors du monde », le ciel n'y monte pas.
    for (const [x, z] of [[-LARG / 3, -LONG / 3], [LARG / 3, -LONG / 3], [-LARG / 3, LONG / 3], [LARG / 3, LONG / 3], [0, -22], [0, 22]] as const) {
      lumiere(x, 5.5, z);
    }
    // Les bords du champ : des talus invisibles, personne ne part en promenade.
    for (const [x, z, sx, sz] of [
      [0, LONG / 2 + 6, LARG + 12, 1],
      [0, -(LONG / 2 + 6), LARG + 12, 1],
      [LARG / 2 + 6, 0, 1, LONG + 12],
      [-(LARG / 2 + 6), 0, 1, LONG + 12],
    ] as const) {
      bloc(x, 4, z, sx, 8, sz, "#000000", { solide: "invisible" });
    }
    ctx.log("mode-strategie : champ de bataille construit");
  }

  // --- Les soldats du meneur ---------------------------------------------------------------------

  interface Soldat {
    /** Secondes avant sa prochaine décision (décalées : ils ne réfléchissent pas tous au même pas). */
    decision: number;
    prochainTir: number;
    /** Le point du no man's land qu'il traque. */
    poste: { x: number; z: number };
    /** La direction à laquelle il regarde (son casque et son fusil la suivent). */
    yaw: number;
  }
  const soldats = new Map<string, Soldat>();
  /** L'équipement suivi de chaque soldat : le casque, et le fusil qu'il tient devant lui. */
  const tenues = new Map<string, { dome: string; brim: string; fusil: string }>();

  function soldat(x: number, z: number) {
    const id = ctx.world.create();
    teleporter(id, { x, y: 1.5, z });
    ctx.component("shape")?.add(id, { kind: "ellipsoid", sx: 0.85, sy: 1.7, sz: 0.65, color: GRIS.couleur });
    ctx.component("body")?.add(id, { shape: "capsule", sx: 0.6, sy: 1.3, sz: 0.6, mass: 1.2, lockRotation: true });
    ctx.component("move")?.add(id, { x: 0, y: 0, z: 0, speed: 3 + Math.random() * 1.2 });
    ctx.component("vie")?.add(id, { pv: PV_SOLDAT, max: PV_SOLDAT, nom: "Stosstrupp" });
    tenues.set(id, {
      dome: bloc(0, 2.25, 0, 0.72, 0.5, 0.8, "#4c5044", { kind: "ellipsoid", solide: false }),
      brim: bloc(0, 2.02, 0, 0.85, 0.09, 0.95, "#3d4037", { kind: "torus", solide: false }),
      fusil: couche(0, 1.65, 0.55, 1.5, 0.09, "#3d2e1f", 0, { solide: false }),
    });
    soldats.set(id, { decision: Math.random() * REFLEXION, prochainTir: 0, poste: { x, z }, yaw: 0 });
  }

  /** Le casque et le fusil d'un soldat suivent sa position et sa direction. */
  function suivreTenue(id: string, s: Soldat) {
    const t = T().get(id);
    const tenue = tenues.get(id);
    if (!t || !tenue) return;
    const q = Quaternion.RotationYawPitchRoll(s.yaw, 0, 0);
    const pose = { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
    for (const [eid, dx, dy, dz] of [
      [tenue.dome, 0, 0.75, 0],
      [tenue.brim, 0, 0.52, 0],
      [tenue.fusil, Math.sin(s.yaw) * 0.55, 0.15, Math.cos(s.yaw) * 0.55],
    ] as const) {
      const et = T().get(eid);
      if (et) Object.assign(et, { x: pose.x + dx, y: pose.y + dy, z: pose.z + dz, qx: pose.qx, qy: pose.qy, qz: pose.qz, qw: pose.qw });
    }
  }

  /** Le coureur le plus proche d'un point (les spectateurs et le meneur ne comptent pas). */
  function coureurProche(t: Vec): { id: string; p: Vec; d: number } | undefined {
    let best: { id: string; p: Vec; d: number } | undefined;
    for (const id of camps.keys()) {
      const p = T().get(id);
      if (!p) continue;
      const d = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
      if (!best || d < best.d) best = { id, p, d };
    }
    return best;
  }

  function tirerSur(id: string, de: Vec, cibleId: string, ct: Vec, balle: readonly [number, number], delai: number) {
    const rater = Math.random() < RATAGE;
    const bout = rater
      ? { x: ct.x + (Math.random() - 0.5) * 5, y: ct.y, z: ct.z + (Math.random() - 0.5) * 5 }
      : { x: ct.x, y: ct.y, z: ct.z };
    ctx.broadcast("tir-pnj", { de: id, x: de.x, y: de.y, z: de.z, hx: bout.x, hy: bout.y, hz: bout.z, touche: !rater });
    if (!rater) {
      const [bas, haut] = balle;
      ctx.emit("combat:degats", { id: cibleId, montant: bas! + Math.random() * (haut! - bas!), par: id, cause: "tir", arme: "fusil" });
    }
    return temps + delai + Math.random() * delai;
  }

  function animer(dt: number) {
    const moves = ctx.component("move");
    for (const [id, s] of soldats) {
      suivreTenue(id, s);
      s.decision -= dt;
      if (s.decision > 0) continue;
      s.decision = REFLEXION;
      const t = T().get(id);
      const m = moves?.get(id);
      if (!t || !m) continue;
      const vue = coureurProche(t);
      const de = { x: t.x, y: t.y + 1, z: t.z };
      if (vue && vue.d < TIR && vueLibre(de, { x: vue.p.x, y: vue.p.y + 0.8, z: vue.p.z }, [...groupe(id), ...groupe(vue.id)])) {
        // Un coureur en vue : on s'arrête, on lui fait face et on tire.
        m.x = 0;
        m.y = 0;
        m.z = 0;
        s.yaw = Math.atan2(vue.p.x - t.x, vue.p.z - t.z);
        if (temps >= s.prochainTir) s.prochainTir = tirerSur(id, de, vue.id, vue.p, BALLE, 1.3);
      } else {
        // Sinon on traque : vers le coureur le plus proche s'il est repéré, sinon vers son poste
        // (un point du no man's land, re-tiré une fois atteint).
        const but = vue && vue.d < VUE ? { x: vue.p.x - ORIGINE.x, z: vue.p.z - ORIGINE.z } : s.poste;
        if (!vue || vue.d >= VUE) {
          if (Math.hypot(t.x - ORIGINE.x - s.poste.x, t.z - ORIGINE.z - s.poste.z) < 2) {
            s.poste = { x: (Math.random() - 0.5) * (LARG - 12), z: (Math.random() - 0.5) * 28 };
          }
        }
        if (Math.random() < 0.1) {
          m.x = 0;
          m.y = 0;
          m.z = 0;
          continue;
        }
        const dx = but.x - (t.x - ORIGINE.x) + (Math.random() - 0.5) * 0.6;
        const dz = but.z - (t.z - ORIGINE.z) + (Math.random() - 0.5) * 0.6;
        const n = Math.hypot(dx, dz) || 1;
        m.x = dx / n;
        m.y = 0;
        m.z = dz / n;
        s.yaw = Math.atan2(dx, dz);
      }
    }
  }

  // --- Les mitrailleuses ---------------------------------------------------------------------------

  interface Mitrailleuse {
    prochainTir: number;
  }
  const mitrailleuses = new Map<string, Mitrailleuse>();

  function mitrailleuse(x: number, z: number) {
    const id = ctx.world.create();
    teleporter(id, { x, y: 1.1, z });
    ctx.component("shape")?.add(id, { kind: "cylinder", sx: 0.7, sy: 0.9, sz: 0.7, color: "#2f2b26" });
    ctx.component("body")?.add(id, { shape: "cylinder", sx: 0.7, sy: 0.9, sz: 0.7, mass: 0 });
    ctx.component("vie")?.add(id, { pv: MITR_PV, max: MITR_PV, nom: "Mitrailleuse" });
    // Le trépied, le canon pointé vers le no man's land, le bouclier et la caisse de munitions.
    const rot = Math.atan2(-x, -z);
    for (const s of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) {
      couche(x + Math.sin(s) * 0.5, 0.45, z + Math.cos(s) * 0.5, 1.3, 0.09, "#4d3a28", s, { solide: false, pente: Math.PI / 2 - 0.7 });
    }
    couche(x + Math.sin(rot) * 0.8, 1.35, z + Math.cos(rot) * 0.8, 1.6, 0.14, "#2f2b26", rot, { solide: false, pente: Math.PI / 2 - 0.12 });
    bloc(x - Math.sin(rot) * 0.45, 1.25, z - Math.cos(rot) * 0.45, 1.1, 0.9, 0.07, "#5d5648", { solide: false, rot });
    bloc(x + (Math.random() - 0.5), 0.35, z + (Math.random() - 0.5), 0.8, 0.6, 0.5, "#5d4a33", { solide: false, rot: Math.random() * 3 });
    mitrailleuses.set(id, { prochainTir: 0 });
  }

  function mitrailler(dt: number) {
    for (const [id, m] of mitrailleuses) {
      if ((m.prochainTir -= dt) > 0) continue;
      const t = T().get(id);
      if (!t) continue;
      const vue = coureurProche(t);
      if (!vue || vue.d > MITR_PORT) {
        m.prochainTir = 0.3;
        continue;
      }
      const de = { x: t.x, y: t.y + 0.9, z: t.z };
      if (!vueLibre(de, { x: vue.p.x, y: vue.p.y + 0.8, z: vue.p.z }, [id, ...groupe(vue.id)])) {
        m.prochainTir = 0.3;
        continue;
      }
      m.prochainTir = tirerSur(id, de, vue.id, vue.p, MITR_BALLE, MITR_EVERY);
    }
  }

  // --- Les bombes ----------------------------------------------------------------------------------

  /** Les salves en attente : le point d'impact est marqué BOMBE.delai secondes avant d'exploser. */
  const bombes: Array<{ x: number; z: number; a: number; marque: string }> = [];
  let derniereBombe = -100;
  /** Les cratères laissés sur le champ par les explosions (les plus vieux s'effacent). */
  const cicatrices: string[] = [];

  function bombe(x: number, z: number) {
    const marque = ctx.world.create();
    T().add(marque, { x: ORIGINE.x + x, y: ORIGINE.y + 0.15, z: ORIGINE.z + z, qx: 0, qy: 0, qz: 0, qw: 1 });
    ctx.component("shape")?.add(marque, { kind: "torus", sx: BOMBE.rayon * 2, sy: 0.12, sz: BOMBE.rayon * 2, color: "#ff3b2f", glow: 1 });
    bombes.push({ x, z, a: temps + BOMBE.delai, marque });
  }

  function exploser() {
    for (let i = bombes.length - 1; i >= 0; i--) {
      const b = bombes[i]!;
      if (b.a > temps) continue;
      bombes.splice(i, 1);
      ctx.world.destroy(b.marque);
      const p = { x: ORIGINE.x + b.x, y: ORIGINE.y + 1, z: ORIGINE.z + b.z };
      ctx.broadcast("boum", { x: p.x, y: p.y, z: p.z, r: BOMBE.rayon });
      cicatrices.push(...crater(b.x, b.z, BOMBE.rayon * 0.55));
      while (cicatrices.length > CICATRICES * 2) ctx.world.destroy(cicatrices.shift()!);
      for (const [vid] of ctx.component("vie")?.entries() ?? []) {
        if (arrives.has(vid)) continue;
        const vt = T().get(vid);
        if (!vt) continue;
        const d = Math.hypot(vt.x - p.x, vt.y - p.y, vt.z - p.z);
        if (d > BOMBE.rayon) continue;
        ctx.emit("combat:degats", { id: vid, montant: BOMBE.degats * (1 - (0.7 * d) / BOMBE.rayon), par: meneur || undefined, cause: "obus" });
        const n = Math.hypot(vt.x - p.x, vt.z - p.z) || 1;
        if (ctx.component("body")?.get(vid)?.mass) {
          ctx.emit("physics:impulse", { id: vid, x: ((vt.x - p.x) / n) * 8 * (1 - d / BOMBE.rayon), y: 6, z: ((vt.z - p.z) / n) * 8 * (1 - d / BOMBE.rayon) });
        }
      }
    }
  }

  // --- La partie -----------------------------------------------------------------------------------

  function habiller(id: string, camp: CampT) {
    const peep = ctx.component("peep")?.get(id);
    if (!peep) return;
    if (!couleurs.has(id)) couleurs.set(id, peep.color);
    peep.color = camp.couleur;
  }

  function deshabiller(id: string) {
    const peep = ctx.component("peep")?.get(id);
    const couleur = couleurs.get(id);
    if (peep && couleur) peep.color = couleur;
    couleurs.delete(id);
  }

  function debut() {
    const presents = [...ctx.world.query("player", "transform")];
    const coureursIds = presents.filter((id) => id !== meneur);
    if (coureursIds.length === 0) {
      ctx.emit("chat:annonce", { texte: "⚔️ Personne d'autre n'est là pour traverser le no man's land : bataille annulée." });
      phase = "place";
      chrono = 0;
      maj();
      return;
    }
    phase = "bataille";
    chrono = DUREE;
    camps.clear();
    arrives.clear();
    total = coureursIds.length;
    const parCamp = new Map<string, string[]>();
    for (const [id, camp] of repartir(coureursIds)) {
      camps.set(id, camp);
      campsC.add(id, { nom: camp.nom });
      habiller(id, camp);
      const v = ctx.component("vie")?.get(id);
      if (v) v.pv = v.max;
      const liste = parCamp.get(camp.nom) ?? [];
      liste.push(id);
      parCamp.set(camp.nom, liste);
    }
    for (const camp of CAMPS) {
      const liste = parCamp.get(camp.nom) ?? [];
      liste.forEach((id, rang) => teleporter(id, tranchee(camp, rang, liste.length)));
    }
    // Le meneur flotte au-dessus du champ, hors de portée des balles (et de la pesanteur).
    if (meneur) {
      campsC.remove(meneur);
      teleporter(meneur, { x: 0, y: HAUTEUR_MENEUR, z: 0 });
      pesanteur(meneur, 0);
    }
    ctx.emit("strategie:debut", { coureurs: total });
    ctx.emit("chat:annonce", {
      texte: "⚔️ C'est parti ! Bleus et Gris en uniforme : traversez le no man's land et atteignez la tranchée d'en face. Le meneur, lui, voit tout du dessus et défend le front.",
    });
    maj();
  }

  function fin(coureursGagnent: boolean) {
    phase = "place";
    chrono = 0;
    ctx.emit("strategie:fin", { coureursGagnent, arrives: arrives.size, coureurs: total });
    const texte = coureursGagnent
      ? `⚔️ La tranchée d'en face est tombée : victoire des coureurs (${arrives.size}/${total} arrivés) !`
      : `⚔️ Le front a tenu : victoire du meneur ! Seuls ${arrives.size}/${total} coureurs avaient traversé.`;
    ctx.emit("chat:annonce", { texte });
    for (const id of [...camps.keys(), ...arrives]) {
      teleporter(id, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
      campsC.remove(id);
      deshabiller(id);
    }
    camps.clear();
    arrives.clear();
    couleurs.clear();
    if (meneur) {
      teleporter(meneur, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
      pesanteur(meneur, 1);
    }
    meneur = "";
    total = 0;
    for (const id of soldats.keys()) ctx.world.destroy(id);
    for (const t of tenues.values()) for (const eid of [t.dome, t.brim, t.fusil]) ctx.world.destroy(eid);
    soldats.clear();
    tenues.clear();
    for (const id of mitrailleuses.keys()) ctx.world.destroy(id);
    mitrailleuses.clear();
    for (const b of bombes) ctx.world.destroy(b.marque);
    bombes.length = 0;
    maj();
  }

  ctx.onMessage("lancer", z.object({}), (from) => {
    if (phase !== "place") return;
    construireChamp();
    phase = "decompte";
    chrono = DECOMPTE;
    meneur = from;
    ctx.emit("chat:annonce", { texte: "⚔️ La grande bataille est lancée : les joueurs présents partent au front dans 8 secondes. Ceux qui traversent deviennent spectateurs !" });
    maj();
  });

  // Les outils du meneur, au curseur : salve de bombes, vague de soldats, mitrailleuse.
  ctx.onMessage("bombe", z.object({ x: z.number(), z: z.number() }), (from, m) => {
    if (phase !== "bataille" || from !== meneur || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return;
    if (temps - derniereBombe < BOMBE_EVERY) return;
    derniereBombe = temps;
    const p = auChamp(local(m.x, m.z));
    bombe(p.x, p.z);
  });

  ctx.onMessage("vague", z.object({ x: z.number(), z: z.number() }), (from, m) => {
    if (phase !== "bataille" || from !== meneur || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return;
    if (soldats.size >= SOLDATS_MAX) return;
    const p = auChamp(local(m.x, m.z));
    for (let i = 0; i < VAGUE_N && soldats.size < SOLDATS_MAX; i++) {
      soldat(p.x + (Math.random() - 0.5) * 8, p.z + (Math.random() - 0.5) * 8);
    }
    ctx.emit("chat:annonce", { texte: "⚔️ Le meneur lance une vague de soldats !" });
  });

  ctx.onMessage("mitrailleuse", z.object({ x: z.number(), z: z.number() }), (from, m) => {
    if (phase !== "bataille" || from !== meneur || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return;
    if (mitrailleuses.size >= MITR_MAX) return;
    const p = auChamp(local(m.x, m.z));
    mitrailleuse(p.x, p.z);
    ctx.emit("chat:annonce", { texte: "⚔️ Le meneur a placé une mitrailleuse !" });
  });

  ctx.on("tick", ({ dt }) => {
    temps += dt;
    if (phase === "decompte") {
      chrono -= dt;
      if (chrono <= 0) debut();
      else maj();
      return;
    }
    if (phase !== "bataille") return;
    animer(dt);
    mitrailler(dt);
    exploser();
    // Le meneur reste à poste : pas de déplacement, il regarde et donne les ordres.
    const m = ctx.component("move")?.get(meneur);
    if (m) {
      m.x = 0;
      m.y = 0;
      m.z = 0;
    }
    // Un coureur qui touche le fond de la tranchée d'en face passe à la tribune.
    for (const [id, camp] of camps) {
      const t = T().get(id);
      if (!t) continue;
      if (!estArrive(t.x, t.y, t.z, camp)) continue;
      camps.delete(id);
      arrives.add(id);
      campsC.remove(id);
      teleporter(id, tribune());
      const nom = ctx.component("player")?.get(id)?.name ?? "Un coureur";
      ctx.emit("chat:annonce", { texte: `⚔️ ${nom} a atteint la tranchée d'en face ! (${arrives.size}/${total})` });
    }
    if (total > 0 && camps.size === 0) {
      fin(true);
      return;
    }
    chrono -= dt;
    if (chrono <= 0) fin(false);
    else maj();
  });

  // Le plugin combat demande si l'on peut tirer ou blesser ici : pendant la bataille, oui, dans le champ.
  ctx.on("combat:zone", (q) => {
    if (phase === "bataille" && dansLeChamp(q.x, q.y, q.z)) q.sure = false;
  });

  // Un coureur abattu reprend sa place dans sa tranchée de départ (au lieu de revenir sur la Place).
  ctx.on("combat:reapparition", (o) => {
    const camp = camps.get(o.id);
    if (!camp) return;
    const p = tranchee(camp, Math.floor(Math.random() * 12), 12);
    o.x = ORIGINE.x + p.x;
    o.y = ORIGINE.y + p.y;
    o.z = ORIGINE.z + p.z;
  });

  // Un soldat ou une mitrailleuse est tombé : son plugin décide (ici : il disparaît, tenue comprise).
  ctx.on("combat:ko", ({ id }) => {
    const tenue = tenues.get(id);
    if (tenue) {
      for (const eid of [tenue.dome, tenue.brim, tenue.fusil]) ctx.world.destroy(eid);
      tenues.delete(id);
    }
    if (soldats.delete(id) || mitrailleuses.delete(id)) ctx.world.destroy(id);
  });

  ctx.on("player:leave", ({ id }) => {
    const etaitMeneur = id === meneur;
    camps.delete(id);
    arrives.delete(id);
    couleurs.delete(id);
    if (etaitMeneur) {
      // L'œil au-dessus du champ passe à un autre joueur, pour que la défense ne se perde pas.
      meneur = [...ctx.world.query("player", "transform")].find((pid) => pid !== id) ?? "";
      if (meneur) {
        if (camps.delete(meneur) || arrives.delete(meneur)) total = Math.max(0, total - 1);
        campsC.remove(meneur);
        teleporter(meneur, { x: 0, y: HAUTEUR_MENEUR, z: 0 });
        pesanteur(meneur, 0);
        ctx.emit("chat:annonce", { texte: "⚔️ Le meneur est parti : un autre joueur prend la vue du dessus et défend le front." });
      }
      maj();
      return;
    }
    if (phase === "bataille" && total > 0) {
      total = Math.max(0, total - 1);
      if (camps.size === 0) {
        // Plus personne en course : la partie s'arrête (victoire des coureurs si certains étaient passés).
        fin(arrives.size > 0);
        return;
      }
    }
    maj();
  });

  // Le bouton de l'Île Céleste a relancé la partie : pas de bataille qui traîne.
  ctx.on("progression:relance", () => {
    if (phase !== "place") fin(false);
  });
}
