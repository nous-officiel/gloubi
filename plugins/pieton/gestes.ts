/**
 * Les gestes du piéton. Le modèle (assets/pieton.glb, fait avec Meshy) n'a aucune animation : on
 * pose son squelette à la main, os par os, d'après ce que fait le joueur (client.ts le déduit de
 * son mouvement) :
 *
 * - au repos : il respire, se dandine d'un pied sur l'autre, regarde autour de lui ;
 * - il marche, il court : petites jambes qui moulinent, bras en balancier, le gros corps qui roule
 *   d'un côté sur l'autre et se penche en avant ;
 * - il saute : bras jetés en l'air, jambes repliées, le corps s'étire ;
 * - il tombe : bras écartés qui battent, jambes qui pédalent ;
 * - il atterrit : il s'écrase sur ses jambes puis se redresse ;
 * - sous le parachute : pendu par les bras, les jambes qui ballottent.
 *
 * Repère : le modèle regarde vers +z, y en haut, sa gauche est vers +x. Autour des axes du modèle :
 * - x > 0 penche en avant, recule une jambe ou un bras qui pend ;
 * - y > 0 tourne vers sa gauche ;
 * - z > 0 incline vers sa gauche (lève le bras gauche « A » sur le côté ; z < 0 lève le droit « B »).
 */
import { compositeur, type Pose as PoseOs, sat } from "../bestioles/squelette.js";

/** Les os, par rôle. « A » : le membre du côté +x (sa gauche), « B » : l'autre. */
export type Os =
  | "bassin" | "ventre" | "torse" | "cou" | "tete"
  | "epauleA" | "brasA" | "avantBrasA" | "mainA"
  | "epauleB" | "brasB" | "avantBrasB" | "mainB"
  | "cuisseA" | "tibiaA" | "piedA"
  | "cuisseB" | "tibiaB" | "piedB";

const B = (n: number) => `Bone_${String(n).padStart(3, "0")}`;

/** Les os du rig automatique de Meshy (« SmartRig », 19 os). */
export const OS: Record<Os, string> = {
  bassin: B(0), ventre: B(2), torse: B(1), cou: B(18), tete: B(17),
  epauleA: B(16), brasA: B(15), avantBrasA: B(14), mainA: B(13),
  epauleB: B(12), brasB: B(11), avantBrasB: B(10), mainB: B(9),
  cuisseA: B(5), tibiaA: B(4), piedA: B(3),
  cuisseB: B(8), tibiaB: B(7), piedB: B(6),
};

/** Ce que fait le piéton ; chaque poids va de 0 à 1 (client.ts fait les fondus). */
export interface Etat {
  /** Le temps (s), pour respirer, regarder, battre des bras. */
  t: number;
  /** Il avance (0 à 1) ; `pas` : où il en est de sa foulée (radians) ; `course` : 0 = il marche, 1 = il court à fond. */
  marche: number;
  pas: number;
  course: number;
  /** En l'air (0 à 1), et dans quel sens : `monte` va de 1 (il monte) à -1 (il tombe). */
  air: number;
  monte: number;
  /** Il vient d'atterrir : 1 au choc, retombe à 0. */
  choc: number;
  /** Sous le parachute. */
  voile: number;
  /** Il tourne (rad/s, > 0 vers sa gauche) : il se penche dans le virage. */
  virage: number;
  /** Assis (sur un bateau, une monture…), les mains devant lui ; `penche` : -1 vers sa gauche, 1 vers sa droite. */
  assis: number;
  penche: number;
}

export const REPOS: Etat = { t: 0, marche: 0, pas: 0, course: 0, air: 0, monte: 0, choc: 0, voile: 0, virage: 0, assis: 0, penche: 0 };

/** Une pose : les angles de chaque os, le bassin qui monte ou descend (m du modèle), et l'étirement du corps (> 0 : plus haut et plus mince). */
export interface Pose extends PoseOs<Os> {
  etire: number;
}

export function pose(e: Etat): Pose {
  const { os, ajoute } = compositeur<Os>();
  const debout = 1 - e.assis;
  const sol = (1 - e.air) * debout;
  const marche = e.marche * sol * (1 - e.voile);
  const repos = (1 - e.marche) * sol * (1 - e.voile);
  const s = Math.sin(e.pas);
  const c = Math.cos(e.pas);
  let bassin = 0;
  let etire = 0;

  // --- Au repos : il respire, se dandine, regarde autour de lui.
  const souffle = Math.sin(e.t * 2.1);
  etire += 0.012 * souffle * (repos + 0.4 * marche);
  ajoute("brasA", 0, 0, 0.05 + 0.04 * souffle, repos);
  ajoute("brasB", 0, 0, -0.05 - 0.04 * souffle, repos);
  const dandine = Math.sin(e.t * 0.9);
  ajoute("bassin", 0, 0, 0.035 * dandine, repos);
  ajoute("tete", 0, 0, -0.035 * dandine, repos);
  // Il jette un œil à gauche, à droite, de temps en temps (deux lentes ondes qui se croisent).
  const regard = Math.sin(e.t * 0.43) * Math.sin(e.t * 0.17 + 1);
  ajoute("cou", 0, 0.3 * regard, 0, repos);
  ajoute("tete", 0.06 * Math.sin(e.t * 0.31), 0.35 * regard, 0, repos);

  // --- Il marche, il court. Les jambes sont courtes : elles moulinent, et c'est tout le corps qui
  // vend le mouvement (roulis d'un pied sur l'autre, buste en avant, bras en balancier).
  const ampl = 0.75 + 0.35 * e.course;
  for (const [cote, signe] of [["A", 1], ["B", -1]] as const) {
    const sj = s * signe; // > 0 : cette jambe est en arrière
    const leve = sat(-c * signe); // elle revient vers l'avant, pied levé
    ajoute(`cuisse${cote}`, ampl * sj - 0.25 * leve, 0, 0, marche);
    ajoute(`tibia${cote}`, 0.9 * leve + 0.15, 0, 0, marche);
    ajoute(`pied${cote}`, -0.35 * leve - 0.2 * sj, 0, 0, marche);
    // Le bras du même côté part à l'opposé de la jambe, coude plié quand il court.
    ajoute(`bras${cote}`, -(0.5 + 0.3 * e.course) * sj, 0, signe * (0.14 + 0.22 * e.course), marche);
    ajoute(`avantBras${cote}`, -0.2 - 0.45 * e.course - 0.2 * sat(-sj), 0, 0, marche);
  }
  ajoute("bassin", 0.07 + 0.16 * e.course, 0.1 * s, -0.09 * c, marche);
  ajoute("torse", 0.03, -0.16 * s, 0.03 * c, marche);
  ajoute("tete", -0.06 - 0.1 * e.course, 0.08 * s, 0.05 * c, marche);
  // Deux appuis par foulée : le corps monte et redescend deux fois.
  bassin += (0.035 + 0.02 * e.course) * Math.cos(2 * e.pas) * marche;
  etire += 0.02 * Math.cos(2 * e.pas + 0.6) * marche;
  // Dans un virage, il se couche vers l'intérieur.
  const penche = Math.max(-0.22, Math.min(0.22, e.virage * 0.05)) * marche;
  ajoute("bassin", 0, 0, penche, 1);

  // --- En l'air. `haut` : il monte (bras en l'air, jambes repliées) ; `bas` : il tombe.
  const air = e.air * (1 - e.voile) * debout;
  const haut = air * sat(0.5 + 0.5 * e.monte);
  const bas = air - haut;
  const bat = Math.sin(e.t * 17);
  for (const [cote, signe] of [["A", 1], ["B", -1]] as const) {
    ajoute(`bras${cote}`, -0.25, 0, signe * 2.35, haut);
    ajoute(`avantBras${cote}`, 0, 0, signe * 0.25, haut);
    ajoute(`cuisse${cote}`, -0.75, 0, signe * 0.12, haut);
    ajoute(`tibia${cote}`, 1.15, 0, 0, haut);
    // Il tombe : bras en croix qui battent, jambes écartées qui pédalent.
    ajoute(`bras${cote}`, 0.15 * bat * signe, 0, signe * (1.55 + 0.3 * bat), bas);
    ajoute(`avantBras${cote}`, 0, 0, signe * 0.35, bas);
    ajoute(`cuisse${cote}`, -0.2 + 0.45 * Math.sin(e.t * 11) * signe, 0, signe * 0.3, bas);
    ajoute(`tibia${cote}`, 0.45 + 0.3 * Math.sin(e.t * 11 + 1) * signe, 0, 0, bas);
  }
  ajoute("bassin", -0.1, 0, 0, haut);
  ajoute("tete", -0.25, 0, 0, haut);
  ajoute("bassin", 0.12, 0, 0.04 * Math.sin(e.t * 6), bas);
  ajoute("tete", 0.2, 0, 0, bas);
  etire += 0.1 * haut + 0.04 * bas;

  // --- Il atterrit : écrasé sur ses jambes, les bras qui retombent, puis il se redresse.
  const choc = e.choc * sol;
  etire -= 0.22 * choc;
  for (const [cote, signe] of [["A", 1], ["B", -1]] as const) {
    ajoute(`cuisse${cote}`, -0.5, 0, signe * 0.25, choc);
    ajoute(`tibia${cote}`, 0.9, 0, 0, choc);
    ajoute(`pied${cote}`, -0.4, 0, 0, choc);
    ajoute(`bras${cote}`, 0.3, 0, signe * 0.75, choc);
  }
  ajoute("bassin", 0.14, 0, 0, choc);
  ajoute("tete", 0.22, 0, 0, choc);
  bassin -= 0.05 * choc;

  // --- Sous le parachute : pendu par les bras, il se balance, les jambes ballottent.
  const balance = Math.sin(e.t * 1.7);
  for (const [cote, signe] of [["A", 1], ["B", -1]] as const) {
    ajoute(`bras${cote}`, -0.1, 0, signe * 2.6, e.voile);
    ajoute(`cuisse${cote}`, -0.25 + 0.2 * balance * signe, 0, signe * 0.18, e.voile);
    ajoute(`tibia${cote}`, 0.5 - 0.15 * balance * signe, 0, 0, e.voile);
  }
  ajoute("bassin", 0.06 * balance, 0, 0.07 * Math.sin(e.t * 1.2), e.voile);
  ajoute("tete", 0.15, 0.2 * Math.sin(e.t * 0.6), 0, e.voile);
  etire += 0.05 * e.voile;

  // --- Assis : les jambes devant lui, les bras tendus vers la barre ou le guidon, le buste qui suit
  // les virages et le clapot.
  const houle = Math.sin(e.t * 1.3);
  for (const [cote, signe] of [["A", 1], ["B", -1]] as const) {
    ajoute(`cuisse${cote}`, -1.4, 0, signe * 0.28, e.assis);
    ajoute(`tibia${cote}`, 1.25, 0, 0, e.assis);
    ajoute(`pied${cote}`, -0.2, 0, 0, e.assis);
    ajoute(`bras${cote}`, -1.05 + 0.25 * e.penche * signe, 0, signe * 0.22, e.assis);
    ajoute(`avantBras${cote}`, -0.35, 0, 0, e.assis);
  }
  ajoute("bassin", 0.1 + 0.03 * houle, 0, -0.2 * e.penche, e.assis);
  ajoute("torse", 0.06, 0, -0.14 * e.penche, e.assis);
  ajoute("tete", -0.12 - 0.03 * houle, -0.25 * e.penche, 0.1 * e.penche, e.assis);
  bassin -= 0.02 * e.assis;

  return { os, bassin, etire };
}
