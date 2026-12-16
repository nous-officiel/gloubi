/**
 * La grande bataille : un mode de jeu façon 14-18, vu du dessus par celui qui le lance.
 *
 * - Un joueur appuie sur B (message « lancer ») : compte à rebours, puis tous les joueurs présents
 *   sont téléportés dans le champ de bataille, répartis en deux camps (les Bleus — uniforme
 *   français bleu horizon — et les Gris — feldgrau allemand —, teinte aussi du pantin du peep) et
 *   mélangés à des soldats pnj. Le lanceur garde l'œil au-dessus du champ (le client passe la
 *   caméra en vue de dessus) : c'est lui qui voit la partie comme une stratégie. Les autres
 *   joueurs jouent en troisième personne, comme d'habitude. Si le lanceur part, un autre joueur
 *   prend la vue du dessus.
 * - Le champ est « hors du monde » (physics/planete.ts : une poche plate, pesanteur -Y, on ne
 *   peut y arriver qu'en y étant téléporté). Le plugin combat y laisse tirer et blesser pendant
 *   la bataille (`combat:zone`), et un joueur mort reprend sa place dans sa tranchée
 *   (`combat:reapparition`). Les soldats portent `vie` : à 0 pv, `combat:ko` prévient ici.
 * - Les soldats pnj sortent de leurs tranchées, avancent en zigzag vers la ligne d'en face,
 *   s'arrêtent pour tirer sur ce qu'ils voient (ligne de vue vérifiée par rayon), et reviennent
 *   par vagues quand ils tombent. Chaque soldat ou joueur abattu compte une perte pour son camp.
 * - Au bout de DUREE : le camp qui a perdu le moins de monde gagne, tout le monde revient sur la
 *   Place, les soldats disparaissent ; le champ reste en place pour la prochaine bataille.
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
  BALLE,
  BLEUS,
  CAMPS,
  DUREE,
  DECOMPTE,
  dansLeChamp,
  GRIS,
  LONG,
  LARG,
  ORIGINE,
  PV_SOLDAT,
  RATAGE,
  REFLEXION,
  repartir,
  SOLDATS_PAR_CAMP,
  TIR,
  tranchee,
  VAGUE,
  bilan,
  ennemi,
  type Camp,
} from "./regles.js";
import "./types.js";

interface Vec {
  x: number;
  y: number;
  z: number;
}

const campDe = (nom: string): Camp => (nom === BLEUS.nom ? BLEUS : GRIS);

export default function setup(ctx: ServerContext) {
  const T = () => ctx.component("transform")!;
  const parties = ctx.defineComponent("partie", { phase: "string", chrono: "float32", lanceur: "string" });
  const campsC = ctx.defineComponent("camp", { nom: "string" });
  ctx.on("world:ready", () => {
    const id = ctx.world.create();
    parties.add(id, { phase: "place", chrono: 0, lanceur: "" });
  });

  let phase: "place" | "decompte" | "bataille" = "place";
  let temps = 0;
  let chrono = 0;
  /** Le joueur qui voit la partie du dessus (celui qui a lancé, ou son successeur). */
  let lanceur = "";
  /** La dernière seconde entière écrite dans le composant (on ne synchronise que les changements). */
  let ecrit = -1;
  const camps = new Map<string, "bleus" | "gris">();
  const pertes = { bleus: 0, gris: 0 };
  /** La couleur du peep de chaque joueur avant la bataille (l'uniforme est rendu à la fin). */
  const couleurs = new Map<string, string>();

  function maj() {
    for (const [, p] of parties.entries()) {
      if (p.phase !== phase) p.phase = phase;
      if (p.lanceur !== lanceur) p.lanceur = lanceur;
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

  /** Une tranchée : plancher, parapet de sacs de sable (avec des créneaux), dossier de planches. */
  function trancheeDecors(camp: Camp) {
    const z = camp.z;
    const versEnnemi = Math.sign(0 - z) || 1;
    bloc(0, 0.02, z, LARG - 10, 0.08, 2.6, "#6d5335", { solide: false });
    for (let x = -LARG / 2 + 4; x <= LARG / 2 - 4; x += 3.2) {
      if (Math.random() < 0.3) continue; // un créneau : on peut monter tirer
      const jz = jzDe(x, z);
      bloc(x + (Math.random() - 0.5), 0.55, jz + versEnnemi * 1.4, 2.6, 1.1, 0.9, "#a08f66", { rot: (Math.random() - 0.5) * 0.3 });
      if (Math.random() < 0.45) bloc(x + (Math.random() - 0.5), 0.3, jz - versEnnemi * 1.6, 2.6, 0.6, 0.35, "#7a5f3f", { rot: (Math.random() - 0.5) * 0.4 });
    }
    for (let x = -LARG / 2 + 5; x <= LARG / 2 - 5; x += 6) {
      bloc(x, 1, jzDe(x, z) - versEnnemi * 2.4, 0.22, 2.2, 0.22, "#4d3a28", { kind: "cylinder", rot: (Math.random() - 0.5) * 0.3 });
    }
    // Le drapeau du camp, au centre.
    bloc(0, 3.2, z, 0.14, 6.4, 0.14, "#3d3226", { kind: "cylinder" });
    bloc(versEnnemi * 1.1, 5.6, z, 0.1, 1.2, 2.2, camp.couleur, { solide: false, glow: 0.25 });
  }

  function construireChamp() {
    if (construit) return;
    construit = true;
    // Le sol de boue, un peu plus grand que le champ.
    bloc(0, -0.5, 0, LARG + 30, 1, LONG + 30, "#6a5a40");
    // Les trous d'obus du no man's land (décor : on se cachera quand même dedans, à flanc).
    for (let i = 0; i < 16; i++) {
      const x = (Math.random() - 0.5) * (LARG - 12);
      const z = (Math.random() - 0.5) * (LONG - 40);
      bloc(x, 0.04, z, 2 + Math.random() * 3.5, 0.3, 2 + Math.random() * 3.5, "#4c3f2c", { kind: "ellipsoid", solide: false });
    }
    // Les barbelés : trois lignes clairsemées (décor : on passe, mais on n'est pas des chars).
    for (const z of [-13, 0, 13]) {
      for (let x = -LARG / 2 + 3; x <= LARG / 2 - 3; x += 6) {
        bloc(x, 0.6, z + Math.sin(x * 0.2) * 1.5, 0.1, 1.2, 0.1, "#3d3226", { kind: "cylinder", solide: false });
      }
      for (const h of [0.5, 0.95]) bloc(0, h, z, LARG - 6, 0.04, 0.04, "#2f2b26", { solide: false });
    }
    // Arbres morts et murs en ruine.
    for (let i = 0; i < 7; i++) {
      const x = (Math.random() - 0.5) * (LARG - 14);
      const z = (Math.random() - 0.5) * (LONG - 44);
      bloc(x, 1.6, z, 0.35, 5 + Math.random() * 3, 0.35, "#4d3a28", { kind: "cylinder", solide: false, pente: (Math.random() - 0.5) * 0.5 });
    }
    for (let i = 0; i < 4; i++) {
      const x = (Math.random() - 0.5) * (LARG - 20);
      const z = (Math.random() - 0.5) * (LONG - 50);
      bloc(x, 1, z, 5 + Math.random() * 4, 2 + Math.random(), 0.5, "#8a8172", { rot: Math.random() * Math.PI });
    }
    trancheeDecors(BLEUS);
    trancheeDecors(GRIS);
    // De quoi s'équiper dans chaque tranchée.
    for (const camp of CAMPS) {
      const z = camp.z;
      butin(-6, z, "mitraillette");
      butin(6, z, "pistolet");
      butin(-12, z, "munitions");
      butin(12, z, "munitions");
      butin(0, z, "soin");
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

  // --- Les soldats pnj ---------------------------------------------------------------------------

  interface Soldat {
    camp: Camp;
    /** Secondes avant sa prochaine décision (décalées : ils ne réfléchissent pas tous au même pas). */
    decision: number;
    prochainTir: number;
    zigzag: number;
  }
  const soldats = new Map<string, Soldat>();
  /** Les pertes à remplacer : chaque camp renvoie du monde toutes les VAGUE secondes. */
  const file: Array<{ camp: Camp; a: number }> = [];

  function soldat(camp: Camp) {
    const id = ctx.world.create();
    const pos = tranchee(camp, Math.floor(Math.random() * 12), 12);
    teleporter(id, pos);
    ctx.component("shape")?.add(id, { kind: "ellipsoid", sx: 0.85, sy: 1.7, sz: 0.65, color: camp.couleur });
    ctx.component("body")?.add(id, { shape: "capsule", sx: 0.6, sy: 1.3, sz: 0.6, mass: 1.2, lockRotation: true });
    ctx.component("move")?.add(id, { x: 0, y: 0, z: 0, speed: 2.4 + Math.random() * 1.2 });
    ctx.component("vie")?.add(id, { pv: PV_SOLDAT, max: PV_SOLDAT, nom: camp.nom === BLEUS.nom ? "Poilu" : "Feldgrau" });
    campsC.add(id, { nom: camp.nom });
    soldats.set(id, { camp, decision: Math.random() * REFLEXION, prochainTir: 0, zigzag: Math.random() * Math.PI * 2 });
  }

  /** Ce qui entoure un corps (lui et les membres de son pantin) : à ignorer dans les rayons. */
  function groupe(id: string): string[] {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  }

  function vueLibre(de: Vec, vers: Vec, ignore: string[]): boolean {
    const q: { from: Vec; to: Vec; ignore: string[]; hit?: { distance: number } } = { from: de, to: vers, ignore };
    ctx.emit("physics:raycast", q as never);
    return !q.hit;
  }

  /** L'ennemi le plus proche du soldat (joueur ou soldat du camp d'en face). */
  function ennemiProche(s: Soldat, t: Vec): { id: string; p: Vec; d: number } | undefined {
    const e = ennemi(s.camp);
    let best: { id: string; p: Vec; d: number } | undefined;
    const consider = (id: string, p: Vec) => {
      const d = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
      if (!best || d < best.d) best = { id, p, d };
    };
    for (const id of ctx.world.query("player", "camp")) {
      if (campsC.get(id)?.nom !== e.nom) continue;
      const p = T().get(id);
      if (p) consider(id, p);
    }
    for (const [sid, so] of soldats) {
      if (so.camp.nom !== e.nom) continue;
      const p = T().get(sid);
      if (p) consider(sid, p);
    }
    return best;
  }

  function tirer(s: Soldat, id: string, t: Vec, cibleId: string, ct: Vec) {
    s.prochainTir = temps + 1.3 + Math.random() * 1.4;
    const rater = Math.random() < RATAGE;
    const de = { x: t.x, y: t.y + 1, z: t.z };
    const bout = rater
      ? { x: ct.x + (Math.random() - 0.5) * 5, y: ct.y, z: ct.z + (Math.random() - 0.5) * 5 }
      : { x: ct.x, y: ct.y, z: ct.z };
    ctx.broadcast("tir-pnj", { de: id, x: de.x, y: de.y, z: de.z, hx: bout.x, hy: bout.y, hz: bout.z });
    if (!rater) {
      const [bas, haut] = BALLE;
      ctx.emit("combat:degats", { id: cibleId, montant: bas! + Math.random() * (haut! - bas!), par: id, cause: "tir", arme: "fusil" });
    }
  }

  function animer(dt: number) {
    const moves = ctx.component("move");
    for (const [id, s] of soldats) {
      s.decision -= dt;
      if (s.decision > 0) continue;
      s.decision = REFLEXION;
      const t = T().get(id);
      const m = moves?.get(id);
      if (!t || !m) continue;
      const vue = ennemiProche(s, t);
      const de = { x: t.x, y: t.y + 1, z: t.z };
      if (vue && vue.d < TIR && vueLibre(de, { x: vue.p.x, y: vue.p.y + 0.8, z: vue.p.z }, [...groupe(id), ...groupe(vue.id)])) {
        m.x = 0;
        m.y = 0;
        m.z = 0;
        if (temps >= s.prochainTir) tirer(s, id, t, vue.id, vue.p);
      } else {
        // Pas de tir : on avance vers la tranchée d'en face, en zigzag ; arrivé là, on patrouille
        // le long de la ligne. Parfois on s'arrête (on se met à couvert).
        if (Math.random() < 0.12) {
          m.x = 0;
          m.y = 0;
          m.z = 0;
          continue;
        }
        const zCible = ORIGINE.z + ennemi(s.camp).z;
        const proche = Math.abs(t.z - zCible) < 5;
        const dx = proche ? Math.cos(s.zigzag + temps * 0.25) : (Math.random() - 0.5) * 0.8;
        const dz = proche ? Math.sin(s.zigzag + temps * 0.25) * 0.3 : Math.sign(zCible - t.z);
        const n = Math.hypot(dx, dz) || 1;
        m.x = dx / n;
        m.y = 0;
        m.z = dz / n;
      }
    }
  }

  // --- La partie ---------------------------------------------------------------------------------

  function habiller(id: string, camp: Camp) {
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
    phase = "bataille";
    chrono = DUREE;
    pertes.bleus = 0;
    pertes.gris = 0;
    camps.clear();
    const presents = [...ctx.world.query("player", "transform")];
    const parCamp = new Map<string, string[]>();
    for (const [id, camp] of repartir(presents)) {
      camps.set(id, camp.nom);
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
      for (let i = 0; i < SOLDATS_PAR_CAMP; i++) soldat(camp);
    }
    ctx.emit("strategie:debut", { joueurs: presents.length });
    ctx.emit("chat:annonce", {
      texte: lanceur
        ? "⚔️ C'est parti ! Bleus et Gris en uniforme dans les tranchées : avance au clavier, tire à la souris. Celui qui a lancé la bataille voit le champ du dessus."
        : "⚔️ C'est parti ! Bleus et Gris en uniforme dans les tranchées : avance au clavier, tire à la souris.",
    });
    maj();
  }

  function fin() {
    const vainqueur = bilan(pertes);
    phase = "place";
    chrono = 0;
    ctx.emit("strategie:fin", { vainqueur, pertesBleues: pertes.bleus, pertesGrises: pertes.gris });
    const texte = vainqueur
      ? `⚔️ Bataille terminée : victoire des ${vainqueur === "bleus" ? "Bleus" : "Gris"} ! Pertes — bleues ${pertes.bleus}, grises ${pertes.gris}.`
      : `⚔️ Bataille terminée : match nul ! Pertes — bleues ${pertes.bleus}, grises ${pertes.gris}.`;
    ctx.emit("chat:annonce", { texte });
    for (const id of camps.keys()) {
      teleporter(id, { x: (Math.random() - 0.5) * 6, y: 3, z: (Math.random() - 0.5) * 6 });
      campsC.remove(id);
      deshabiller(id);
    }
    camps.clear();
    couleurs.clear();
    lanceur = "";
    for (const id of soldats.keys()) ctx.world.destroy(id);
    soldats.clear();
    file.length = 0;
    pertes.bleus = 0;
    pertes.gris = 0;
    maj();
  }

  ctx.onMessage("lancer", z.object({}), (from) => {
    if (phase !== "place") return;
    construireChamp();
    phase = "decompte";
    chrono = DECOMPTE;
    lanceur = from;
    ctx.emit("chat:annonce", { texte: "⚔️ La grande bataille est lancée : tous les joueurs présents sont téléportés au front dans 8 secondes !" });
    maj();
  });

  ctx.on("tick", ({ dt }) => {
    temps += dt;
    if (phase === "decompte") {
      chrono -= dt;
      if (chrono <= 0) debut();
      else maj();
    } else if (phase === "bataille") {
      animer(dt);
      for (let i = file.length - 1; i >= 0; i--) {
        if (file[i]!.a <= temps) {
          const v = file.splice(i, 1)[0]!;
          soldat(v.camp);
        }
      }
      chrono -= dt;
      if (chrono <= 0) fin();
      else maj();
    }
  });

  // Le plugin combat demande si l'on peut tirer ou blesser ici : pendant la bataille, oui, dans le champ.
  ctx.on("combat:zone", (q) => {
    if (phase === "bataille" && dansLeChamp(q.x, q.y, q.z)) q.sure = false;
  });

  // Un joueur abattu reprend sa place dans sa tranchée (au lieu de revenir sur la Place).
  ctx.on("combat:reapparition", (o) => {
    const nom = camps.get(o.id);
    if (!nom) return;
    const p = tranchee(campDe(nom), Math.floor(Math.random() * 12), 12);
    o.x = ORIGINE.x + p.x;
    o.y = ORIGINE.y + p.y;
    o.z = ORIGINE.z + p.z;
  });

  // Un soldat est tombé : une perte pour son camp, et il reviendra avec la prochaine vague.
  ctx.on("combat:ko", ({ id }) => {
    const s = soldats.get(id);
    if (!s) return;
    soldats.delete(id);
    pertes[s.camp.nom]++;
    ctx.world.destroy(id);
    file.push({ camp: s.camp, a: temps + VAGUE });
  });

  ctx.on("player:died", ({ id }) => {
    const nom = camps.get(id);
    if (nom) pertes[nom]++;
  });

  ctx.on("player:leave", ({ id }) => {
    camps.delete(id);
    couleurs.delete(id);
    // L'œil au-dessus du champ passe à un autre joueur, pour que la vue de dessus ne se perde pas.
    if (id === lanceur) {
      lanceur = [...camps.keys()][0] ?? "";
      if (lanceur) ctx.emit("chat:annonce", { texte: "⚔️ Celui qui voyait la bataille du dessus est parti : un autre joueur prend la vue stratégique." });
      maj();
    }
  });

  // Le bouton de l'Île Céleste a relancé la partie : pas de bataille qui traîne.
  ctx.on("progression:relance", () => {
    if (phase !== "place") fin();
  });
}
