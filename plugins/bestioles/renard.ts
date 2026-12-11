/**
 * La Clignotte en vrai modèle : une renarde low-poly (assets/clignotte.glb, faite avec Meshy).
 * Le fichier n'a aucune animation, et le modèle est figé dans une drôle de pose (en plein élan,
 * l'avant levé, la tête tournée de côté) : on la remet d'abord sur ses quatre pattes, puis chaque
 * état ajoute ses gestes :
 *
 * - elle flâne : elle renifle, tourne la tête, remue la queue, une oreille frémit ; elle trotte ;
 * - elle fuit : au galop, couchée sur ses pattes, les oreilles plaquées, la queue en panache ;
 * - essoufflée : assise, la tête basse, les flancs qui se soulèvent vite ;
 * - endormie : couchée en rond, le museau sous la queue ;
 * - dans la bulle : roulée en boule.
 *
 * Repère : le modèle, tel que Babylon le charge, regarde vers +x (modeles.ts le tourne vers +z).
 * Autour des axes du modèle : z > 0 baisse le museau (et recule une patte), y > 0 tourne vers -z.
 */
import { cloche, compositeur, type Etat, type Pose as PoseOs, sat } from "./squelette.js";

export { REPOS, type Etat } from "./squelette.js";

export const OS = {
  bassin: "Bone_000",
  rein: "Bone_001",
  dos: "Bone_008",
  dos2: "Bone_007",
  garrot: "Bone_006",
  poitrail: "Bone_005",
  tete: "Bone_027",
  oreilleA: "Bone_028",
  oreilleB: "Bone_029",
  epauleA: "Bone_021",
  brasA: "Bone_020",
  avantBrasA: "Bone_019",
  piedAvA: "Bone_018",
  epauleB: "Bone_026",
  brasB: "Bone_025",
  avantBrasB: "Bone_024",
  piedAvB: "Bone_023",
  cuisseA: "Bone_012",
  jarretA: "Bone_011",
  piedArA: "Bone_010",
  cuisseB: "Bone_016",
  jarretB: "Bone_015",
  piedArB: "Bone_014",
  queue: "Bone_004",
  queue2: "Bone_003",
  queue3: "Bone_002",
} as const;
export type Os = keyof typeof OS;
export type Pose = PoseOs<Os>;

/** Hauteur du modèle debout tel qu'il sort du fichier (m, oreilles comprises), et celle de la renarde en jeu, à taille 1. */
export const HAUTEUR_MODELE = 1.41;
export const HAUTEUR = 0.65;
/** Une foulée complète (au trot), en m du modèle : les pattes ne glissent pas trop. */
export const FOULEE = 1.5;
/** Au galop, une foulée (un bond) couvre bien plus de terrain. */
export const FOULEE_FUITE = 3.6;
/** Le modèle regarde vers +x : un quart de tour pour qu'il regarde vers +z, comme les autres. */
export const LACET = -Math.PI / 2;

/** Compose la pose du moment. Pure : se teste et se règle sans moteur 3D. */
export function composer(e: Etat): Pose {
  const { os, ajoute } = compositeur<Os>();
  let bassin = 0;
  const t = e.t;
  const roule = sat(Math.max(e.dort, e.bulle));
  const debout = 1 - roule;
  const assise = e.aguets * debout;
  const galop = e.fuite * debout * (1 - assise);
  const trot = e.marche * debout * (1 - assise) * (1 - galop);
  const calme = debout * (1 - assise) * (1 - galop);

  // Calme (flâne, trotte) : elle tourne la tête, renifle le sol de temps en temps, remue la queue,
  // une oreille frémit.
  const regard = 0.35 * Math.sin(t * 0.53) + 0.15 * Math.sin(t * 1.7 + 2);
  const renifle = cloche(((t / 5.3) % 1) * 3.2);
  ajoute("tete", 0, regard * (1 - trot * 0.6), 0.55 * renifle * (1 - trot), calme);
  ajoute("garrot", 0, 0.25 * regard * (1 - trot), 0.15 * renifle * (1 - trot), calme);
  ajoute("queue", 0, 0.35 * Math.sin(t * 2.1), -0.1 * Math.sin(t * 1.1), calme);
  ajoute("queue2", 0, 0.3 * Math.sin(t * 2.1 - 0.8), 0, calme);
  const fremit = cloche(((t / 3.7) % 1) * 9);
  ajoute("oreilleA", 0.4 * fremit, 0, 0, calme);
  bassin += 0.006 * Math.sin(t * 2.4) * calme;

  // Le trot : les pattes en diagonale (avant gauche avec arrière droite), le dos qui roule à peine.
  if (trot > 0) {
    const s = Math.sin(e.pas);
    const leve = (p: number) => Math.max(0, Math.sin(p + 1.4));
    ajoute("epauleA", 0, 0, -0.45 * s, trot);
    ajoute("avantBrasA", 0, 0, 1.1 * leve(e.pas), trot);
    ajoute("epauleB", 0, 0, 0.45 * s, trot);
    ajoute("avantBrasB", 0, 0, 1.1 * leve(e.pas + Math.PI), trot);
    ajoute("cuisseA", 0, 0, -0.4 * s, trot);
    ajoute("jarretA", 0, 0, -0.7 * leve(e.pas), trot);
    ajoute("cuisseB", 0, 0, 0.4 * s, trot);
    ajoute("jarretB", 0, 0, -0.7 * leve(e.pas + Math.PI), trot);
    ajoute("rein", 0.04 * s, 0, 0, trot);
    ajoute("garrot", -0.04 * s, 0, 0, trot);
    ajoute("tete", 0, 0, -0.05 + 0.04 * Math.cos(2 * e.pas), trot);
    ajoute("queue", 0, 0.2 * s, -0.15, trot);
    bassin += 0.02 * Math.abs(Math.cos(e.pas)) * trot;
  }

  // Le galop (bonds) : les pattes avant ensemble, puis les arrière ; le dos se plie et se détend,
  // les oreilles plaquées, la queue à l'horizontale.
  if (galop > 0) {
    const p = e.pas;
    const s = Math.sin(p);
    ajoute("epauleA", 0, 0, -0.9 * s, galop);
    ajoute("epauleB", 0, 0, -0.9 * Math.sin(p - 0.35), galop);
    ajoute("avantBrasA", 0, 0, 1.2 * Math.max(0, Math.sin(p + 1.6)), galop);
    ajoute("avantBrasB", 0, 0, 1.2 * Math.max(0, Math.sin(p + 1.25)), galop);
    ajoute("cuisseA", 0, 0, 0.8 * s, galop);
    ajoute("cuisseB", 0, 0, 0.8 * Math.sin(p - 0.35), galop);
    ajoute("jarretA", 0, 0, -0.8 * Math.max(0, Math.sin(p - 1.4)), galop);
    ajoute("jarretB", 0, 0, -0.8 * Math.max(0, Math.sin(p - 1.75)), galop);
    ajoute("bassin", 0, 0, 0.12 * s, galop);
    ajoute("rein", 0, 0, -0.12 * s, galop);
    ajoute("garrot", 0, 0, -0.1 * s, galop);
    ajoute("tete", 0, 0, 0.12 * s - 0.05, galop);
    ajoute("oreilleA", 0, 0, 0.9, galop);
    ajoute("oreilleB", 0, 0, 0.9, galop);
    ajoute("queue", 0, 0.1 * Math.sin(p * 0.5), -0.35 + 0.15 * s, galop);
    bassin += (0.08 * Math.max(0, Math.sin(p + 0.8)) - 0.03) * galop;
  }

  // Essoufflée : assise sur son derrière, les pattes avant tendues, la tête basse, les flancs qui
  // se soulèvent vite.
  if (assise > 0) {
    const halete = Math.sin(t * 16);
    ajoute("bassin", 0, 0, -0.3, assise);
    ajoute("cuisseA", 0, 0, -0.75, assise);
    ajoute("cuisseB", 0, 0, -0.75, assise);
    ajoute("jarretA", 0, 0, 1.5, assise);
    ajoute("jarretB", 0, 0, 1.5, assise);
    ajoute("piedArA", 0, 0, -0.4, assise);
    ajoute("piedArB", 0, 0, -0.4, assise);
    ajoute("epauleA", 0, 0, 0.2, assise);
    ajoute("epauleB", 0, 0, 0.2, assise);
    ajoute("garrot", 0, 0, 0.12 + 0.03 * halete, assise);
    ajoute("tete", 0, 0.3 * Math.sin(t * 0.9), 0.3 + 0.05 * halete, assise);
    ajoute("queue", 0, 0.5, 0.45, assise);
    ajoute("queue2", 0, 0.5, 0.2, assise);
    bassin += (-0.27 + 0.006 * halete) * assise;
  }

  // Couchée en rond (endormie, ou dans la bulle) : le dos courbé en croissant, les pattes repliées
  // dessous, le museau posé sous la queue ; elle respire lentement.
  if (roule > 0) {
    const lent = Math.sin(t * 1.2);
    const courbe = 0.42 + 0.02 * lent;
    for (const o of ["rein", "dos", "dos2", "garrot"] as const) ajoute(o, 0, courbe, 0, roule);
    ajoute("tete", 0, 1.0, 0.45, roule);
    ajoute("epauleA", 0, 0, -1.2, roule);
    ajoute("epauleB", 0, 0, -1.2, roule);
    ajoute("avantBrasA", 0, 0, 2.0, roule);
    ajoute("avantBrasB", 0, 0, 2.0, roule);
    ajoute("cuisseA", 0, 0, -1.2, roule);
    ajoute("cuisseB", 0, 0, -1.2, roule);
    ajoute("jarretA", 0, 0, 1.9, roule);
    ajoute("jarretB", 0, 0, 1.9, roule);
    ajoute("queue", 0, -1.0, 0.25, roule);
    ajoute("queue2", 0, -0.8, 0, roule);
    ajoute("queue3", 0, -0.6, 0, roule);
    ajoute("oreilleA", 0, 0, 0.5, roule);
    ajoute("oreilleB", 0, 0, 0.5, roule);
    bassin += -0.42 * roule;
  }

  return { os, bassin };
}
