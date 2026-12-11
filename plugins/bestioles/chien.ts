/**
 * Le Canigun et le Caminigun en vrais modèles : deux dobermanns low-poly (assets/canigun.glb,
 * assets/caminigun.glb, faits avec Meshy), l'arme vissée sur le crâne : une mitraillette, puis un
 * minigun et sa bande de balles. Les fichiers n'ont aucune animation : leurs gestes sont faits ici,
 * os par os, selon l'état que le serveur leur donne :
 *
 * - il flâne : truffe au sol, il renifle, lève la tête, remue la queue ; il trotte ;
 * - en garde (il t'a vu) : campé, l'avant bas, la tête tendue vers toi, la queue raide ; il
 *   tremble de colère ; le recul de chaque coup de feu lui rejette la tête en arrière ;
 * - il recharge (« essoufflé ») : assis, il secoue la tête comme un chien qui sort de l'eau ;
 * - sonné : il titube, la tête basse qui tourne en rond ;
 * - il dort : couché en sphinx, la tête posée sur les pattes ;
 * - dans la bulle : couché en rond.
 *
 * Le corps de l'arme suit l'os de la tête : il vise en tournant la tête (`lacet`, `tangage`). Les
 * canons du minigun ont leur propre os, qui tourne pendant le tir.
 *
 * Repère : le modèle regarde vers +z, y en haut, sa gauche est vers +x. Autour des axes du modèle :
 * - x > 0 baisse le museau, recule une patte ;
 * - y > 0 tourne vers sa gauche ;
 * - z > 0 l'incline vers sa gauche.
 */
import { cloche, compositeur, type Etat, type Pose as PoseOs, sat } from "./squelette.js";

export { REPOS, type Etat } from "./squelette.js";

/**
 * Les os, par rôle. « A » : la patte du côté +x (sa gauche), « B » : l'autre. Les deux chiens n'ont
 * pas tout à fait le même rig (le Caminigun n'a pas de cou, et sa queue est un moignon) : chacun
 * nomme les siens.
 */
type Role =
  | "bassin"
  | "rein"
  | "dos"
  | "poitrail"
  | "cou"
  | "tete"
  | "hautAvA"
  | "coudeAvA"
  | "poignetAvA"
  | "hautAvB"
  | "coudeAvB"
  | "poignetAvB"
  | "hancheA"
  | "genouA"
  | "jarretA"
  | "hancheB"
  | "genouB"
  | "jarretB"
  | "queue"
  | "queue2"
  | "queue3"
  | "canons";
export type Os = Role;
export type Pose = PoseOs<Os>;

const B = (n: number) => `Bone_${String(n).padStart(3, "0")}`;

export const OS_CANIGUN: Partial<Record<Role, string>> = {
  bassin: B(0),
  rein: B(3),
  dos: B(2),
  poitrail: B(1),
  cou: B(15),
  tete: B(26),
  hautAvA: B(19),
  coudeAvA: B(18),
  poignetAvA: B(17),
  hautAvB: B(23),
  coudeAvB: B(22),
  poignetAvB: B(21),
  hancheA: B(11),
  genouA: B(10),
  jarretA: B(9),
  hancheB: B(7),
  genouB: B(6),
  jarretB: B(5),
  queue: B(14),
  queue2: B(13),
  queue3: B(12),
};

export const OS_CAMINIGUN: Partial<Record<Role, string>> = {
  bassin: B(0),
  rein: B(1),
  dos: B(3),
  poitrail: B(2),
  tete: B(24),
  hautAvA: B(15),
  coudeAvA: B(14),
  poignetAvA: B(13),
  hautAvB: B(20),
  coudeAvB: B(19),
  poignetAvB: B(18),
  hancheA: B(7),
  genouA: B(6),
  jarretA: B(5),
  hancheB: B(11),
  genouB: B(10),
  jarretB: B(9),
  queue: B(90),
  canons: B(92),
};

/** Hauteur des modèles dans le fichier (m, haut de l'arme compris). */
export const HAUTEUR_MODELE = 1.9;
/** Une foulée complète de trot, en m du modèle. */
export const FOULEE = 1.9;

/**
 * Compose la pose du moment. `lourd` : le Caminigun, plus massif (pas plus lents et plus courts,
 * il s'assoit lourdement, sa queue n'est qu'un moignon). Pure : se teste et se règle sans moteur 3D.
 */
export function composer(e: Etat, lourd = false): Pose {
  const { os, ajoute } = compositeur<Os>();
  let bassin = 0;
  const t = e.t;
  const roule = sat(Math.max(e.dort, e.bulle));
  const debout = 1 - roule;
  const assis = e.aguets * debout;
  const garde = e.garde * debout * (1 - assis);
  const sonne = e.sonne * debout * (1 - assis) * (1 - garde);
  const trot = e.marche * debout * (1 - assis) * (1 - sonne);
  const calme = debout * (1 - assis) * (1 - garde) * (1 - sonne);
  const tete = lourd ? "tete" : "cou";
  const queueK = lourd ? 0.6 : 1;

  // Calme : il renifle le sol par à-coups, lève la tête et regarde, remue la queue. Il respire.
  const regard = 0.4 * Math.sin(t * 0.43) + 0.15 * Math.sin(t * 1.9 + 1);
  const renifle = cloche(((t / 6.1) % 1) * 2.4);
  const snif = renifle * 0.04 * Math.sin(t * 26);
  ajoute(tete, 0.55 * renifle + snif, regard * (1 - renifle) * (1 - 0.6 * trot), 0.08 * Math.sin(t * 0.7), calme);
  ajoute("tete", 0.15 * renifle, 0, 0, calme * (lourd ? 0 : 1));
  ajoute("poitrail", 0.08 * renifle, 0.1 * regard, 0, calme);
  ajoute("queue", -0.25, 0.45 * Math.sin(t * 7.5) * queueK, 0, calme);
  ajoute("queue2", 0, 0.3 * Math.sin(t * 7.5 - 0.7), 0, calme);
  ajoute("queue3", 0, 0.25 * Math.sin(t * 7.5 - 1.4), 0, calme);
  bassin += 0.008 * Math.sin(t * 2.1) * calme;
  ajoute("dos", 0.015 * Math.sin(t * 2.1), 0, 0, calme);

  // Le trot : pattes en diagonale, le dos qui roule à peine ; le lourd fait de plus petits pas.
  if (trot > 0) {
    const s = Math.sin(e.pas);
    const leve = (p: number) => Math.max(0, Math.sin(p + 1.3));
    const amp = lourd ? 0.8 : 1;
    ajoute("hautAvA", -0.42 * s * amp, 0, 0, trot);
    ajoute("hautAvB", 0.42 * s * amp, 0, 0, trot);
    ajoute("coudeAvA", 0.35 * leve(e.pas), 0, 0, trot);
    ajoute("coudeAvB", 0.35 * leve(e.pas + Math.PI), 0, 0, trot);
    ajoute("poignetAvA", 0.9 * leve(e.pas) * amp, 0, 0, trot);
    ajoute("poignetAvB", 0.9 * leve(e.pas + Math.PI) * amp, 0, 0, trot);
    ajoute("hancheA", 0.4 * s * amp, 0, 0, trot);
    ajoute("hancheB", -0.4 * s * amp, 0, 0, trot);
    ajoute("genouA", -0.55 * leve(e.pas + Math.PI), 0, 0, trot);
    ajoute("genouB", -0.55 * leve(e.pas), 0, 0, trot);
    ajoute("jarretA", 0.6 * leve(e.pas + Math.PI), 0, 0, trot);
    ajoute("jarretB", 0.6 * leve(e.pas), 0, 0, trot);
    ajoute("rein", 0, 0.04 * s, 0.03 * s, trot);
    ajoute("poitrail", 0, -0.04 * s, -0.03 * s, trot);
    ajoute(tete, -0.1 + 0.04 * Math.cos(2 * e.pas), 0, 0, trot);
    bassin += 0.025 * Math.abs(Math.cos(e.pas)) * trot;
  }

  // En garde : campé sur ses pattes écartées, l'avant baissé, la tête tendue vers sa cible, la
  // queue raide ; il tremble de colère (un grondement). Le recul relève la tête d'un coup.
  if (garde > 0) {
    const gronde = 0.025 * Math.sin(t * 38);
    ajoute("hautAvA", -0.25, 0, 0.12, garde);
    ajoute("hautAvB", -0.25, 0, -0.12, garde);
    ajoute("coudeAvA", 0.25, 0, 0, garde);
    ajoute("coudeAvB", 0.25, 0, 0, garde);
    ajoute("poignetAvA", -0.1, 0, 0, garde);
    ajoute("poignetAvB", -0.1, 0, 0, garde);
    ajoute("hancheA", -0.15, 0, -0.08, garde);
    ajoute("hancheB", -0.15, 0, 0.08, garde);
    ajoute("genouA", 0.25, 0, 0, garde);
    ajoute("genouB", 0.25, 0, 0, garde);
    ajoute("poitrail", 0.12 + gronde, 0, 0, garde);
    ajoute(tete, -0.05 + gronde, 0, 0, garde);
    ajoute("queue", -0.75, 0.04 * Math.sin(t * 30), 0, garde);
    bassin += (-0.07 + gronde * 0.3) * garde;
  }
  // La visée (en garde, ou au tir du compagnon) : la tête suit la cible, le poitrail aide un peu.
  const vise = sat(garde + e.recul + (Math.abs(e.lacet) + Math.abs(e.tangage) > 0.01 ? 1 : 0)) * debout * (1 - assis);
  if (vise > 0) {
    const lac = Math.max(-1.2, Math.min(1.2, e.lacet));
    const tan = Math.max(-0.7, Math.min(0.7, e.tangage));
    ajoute("poitrail", tan * 0.3, lac * 0.3, 0, vise);
    ajoute(tete, tan * 0.7, lac * 0.7, 0, vise);
  }
  if (e.recul > 0) {
    const r = e.recul;
    ajoute(tete, -0.22 * r, 0, 0.05 * r * Math.sin(t * 50), 1);
    ajoute("poitrail", -0.06 * r, 0, 0, 1);
    bassin += 0.01 * r;
  }

  // Il recharge, assis : il se secoue la tête comme en sortant de l'eau, par salves.
  if (assis > 0) {
    const salve = cloche(((t / 1.6) % 1) * 1.6);
    const secoue = Math.sin(t * 32) * salve;
    ajoute("bassin", lourd ? -0.5 : -0.55, 0, 0, assis);
    ajoute("hancheA", -0.95, 0, -0.15, assis);
    ajoute("hancheB", -0.95, 0, 0.15, assis);
    ajoute("genouA", 1.6, 0, 0, assis);
    ajoute("genouB", 1.6, 0, 0, assis);
    ajoute("jarretA", -0.7, 0, 0, assis);
    ajoute("jarretB", -0.7, 0, 0, assis);
    ajoute("hautAvA", 0.45, 0, 0, assis);
    ajoute("hautAvB", 0.45, 0, 0, assis);
    ajoute("poignetAvA", 0.1, 0, 0, assis);
    ajoute("poignetAvB", 0.1, 0, 0, assis);
    ajoute(tete, (lourd ? 0.45 : 0.6) - 0.15 * salve, 0.45 * secoue, 0.35 * secoue, assis);
    ajoute("tete", 0.25, 0, 0, assis);
    ajoute("queue", 0.9, 0.2 * Math.sin(t * 3), 0, assis);
    bassin += -(lourd ? 0.3 : 0.33) * assis;
  }

  // Sonné : il titube, la tête basse qui dessine des ronds, les pattes qui flanchent.
  if (sonne > 0) {
    const a = t * 3.2;
    ajoute(tete, 0.45 + 0.15 * Math.sin(a), 0.35 * Math.cos(a), 0.25 * Math.sin(a), sonne);
    ajoute("poitrail", 0.1, 0.1 * Math.cos(a), 0.12 * Math.sin(a * 0.5), sonne);
    ajoute("rein", 0, 0, -0.12 * Math.sin(a * 0.5), sonne);
    ajoute("hautAvA", -0.1, 0, 0.2 + 0.1 * Math.sin(a), sonne);
    ajoute("hautAvB", -0.1, 0, -0.2 + 0.1 * Math.sin(a), sonne);
    ajoute("genouA", 0.35, 0, 0, sonne);
    ajoute("genouB", 0.35, 0, 0, sonne);
    ajoute("queue", -0.9, 0, 0, sonne);
    bassin += (-0.08 + 0.03 * Math.sin(a * 2)) * sonne;
  }

  // Couché (endormi, ou dans la bulle) : en sphinx, les pattes avant allongées devant, les
  // arrière repliées sous lui, la tête posée sur les pattes ; il respire lentement.
  if (roule > 0) {
    const lent = Math.sin(t * 1.1);
    ajoute("hautAvA", -1.45, 0, 0.08, roule);
    ajoute("hautAvB", -1.45, 0, -0.08, roule);
    ajoute("poignetAvA", 0.35, 0, 0, roule);
    ajoute("poignetAvB", 0.35, 0, 0, roule);
    ajoute("hancheA", -1.35, 0, -0.35, roule);
    ajoute("hancheB", -1.35, 0, 0.35, roule);
    ajoute("genouA", 2.1, 0, 0, roule);
    ajoute("genouB", 2.1, 0, 0, roule);
    ajoute("jarretA", -1.2, 0, 0, roule);
    ajoute("jarretB", -1.2, 0, 0, roule);
    ajoute("dos", 0.03 * lent, 0, 0, roule);
    ajoute(tete, lourd ? 0.5 : 0.65, 0.25 * (1 - e.bulle), 0.15 * (1 - e.bulle), roule);
    ajoute("tete", 0.3, 0, 0, roule);
    ajoute("queue", 0.4, 0.9, 0, roule);
    ajoute("queue2", 0, 0.6, 0, roule);
    bassin += (lourd ? -0.62 : -0.66) * roule + 0.008 * lent * roule;
  }

  ajoute("canons", 0, 0, e.canons, 1);
  return { os, bassin };
}

export const composerCanigun = (e: Etat) => composer(e, false);
export const composerCaminigun = (e: Etat) => composer(e, true);
