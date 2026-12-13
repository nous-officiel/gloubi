/**
 * Le Limaçon (une limace en casque de chantier) et le Colimaçon (un escargot dont la coquille est
 * un casque géant), en vrais modèles (assets/limacon.glb, assets/colimacon.glb, faits avec Meshy).
 * Les fichiers ont un squelette mais aucune animation : leurs gestes sont faits ici, os par os,
 * selon l'état que le serveur leur donne :
 *
 * - il flâne : il respire, sa tête dodeline, ses deux yeux regardent chacun de son côté ;
 * - il avance : une onde court de la tête à la queue (il rampe), la tête pompe doucement ;
 * - il maçonne (`garde`) : la tête pique vers le sol à petits coups pressés, comme une truelle,
 *   les yeux braqués sur l'ouvrage ;
 * - à l'abri (`fuite`) : tête rentrée, yeux rétractés, il tremble (le Colimaçon rentre dans sa
 *   coquille) ;
 * - il dort : la tête posée, les yeux qui pendent ;
 * - dans la bulle : rentré, la queue enroulée.
 *
 * Les angles (radians) tournent autour des axes du modèle au repos (y en haut, il regarde vers +z,
 * sa gauche est vers +x) : x > 0 pique du nez, y > 0 tourne vers sa gauche, z > 0 penche à gauche.
 */
import { compositeur, type Etat, type Pose as PoseOs, sat } from "./squelette.js";

/** Hauteur des deux modèles tels qu'ils sortent du fichier (m). */
export const HAUTEUR_MODELE = 1.9;
/** Une ondulation complète du pied, en m du modèle. */
export const FOULEE = 0.7;

// --- Le Limaçon ------------------------------------------------------------------------------------
/** Le corps est d'une seule pièce (une limace, c'est mou) ; le casque suit la tête. */
export const OS_LIMACON = {
  bassin: "Bone_000",
  cou: "Bone_002",
  tete: "Bone_001",
  tigeD: "Bone_007",
  oeilD: "Bone_006",
  tigeG: "Bone_009",
  oeilG: "Bone_008",
  queue1: "Bone_005",
  queue2: "Bone_004",
  queue3: "Bone_003",
} as const;
export type OsLimacon = keyof typeof OS_LIMACON;

/** Les poids communs aux deux : ce qu'il fait, de 0 à 1, sans que deux gestes se marchent dessus. */
function poids(e: Etat) {
  const rentre = sat(Math.max(e.fuite, e.bulle));
  const dehors = 1 - rentre;
  const dort = e.dort * dehors;
  const eveil = dehors * (1 - dort);
  const maconne = e.garde * eveil;
  const marche = e.marche * eveil * (1 - maconne);
  const flane = eveil * (1 - maconne);
  return { rentre, dort, eveil, maconne, marche, flane };
}
/** Le coup de truelle : la tête pique vite et remonte plus doucement, quatre fois par seconde. */
export const truelle = (t: number) => {
  const u = (t * 4) % 1;
  return u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;
};

export function composerLimacon(e: Etat): PoseOs<OsLimacon> {
  const { os, ajoute } = compositeur<OsLimacon>();
  const echelles: Partial<Record<OsLimacon, number>> = {};
  const t = e.t;
  const { rentre, dort, maconne, marche, flane } = poids(e);
  const souffle = Math.sin(t * 1.8);

  // Flâner : il respire, dodeline, et ses yeux vivent leur vie.
  ajoute("cou", 0.05 * souffle, 0.22 * Math.sin(t * 0.43), 0.04 * Math.sin(t * 0.7), flane);
  ajoute("tete", 0.04 * Math.sin(t * 1.1 + 1), 0.18 * Math.sin(t * 0.61 + 2), 0, flane);
  ajoute("tigeG", 0.16 * Math.sin(t * 1.3), 0.14 * Math.sin(t * 0.9 + 1), 0.12 * Math.sin(t * 0.7), flane);
  ajoute("tigeD", 0.16 * Math.sin(t * 1.1 + 2), 0.14 * Math.sin(t * 1.0), -0.12 * Math.sin(t * 0.8 + 1), flane);
  ajoute("oeilG", 0.2 * Math.sin(t * 1.7 + 1), 0, 0, flane);
  ajoute("oeilD", 0.2 * Math.sin(t * 1.5), 0, 0, flane);
  ajoute("queue3", 0, 0.1 * Math.sin(t * 0.8), 0, flane);

  // Ramper : une onde de la tête à la queue, la tête pompe d'avant en arrière.
  if (marche > 0) {
    const p = e.pas;
    ajoute("cou", 0.12 * Math.sin(p), 0, 0, marche);
    ajoute("tete", -0.1 * Math.sin(p), 0, 0, marche);
    ajoute("queue1", 0.07 * Math.sin(p - 1), 0.1 * Math.sin(p * 0.5), 0, marche);
    ajoute("queue2", 0.1 * Math.sin(p - 2), 0.16 * Math.sin(p * 0.5 - 0.9), 0, marche);
    ajoute("queue3", 0.12 * Math.sin(p - 3), 0.22 * Math.sin(p * 0.5 - 1.8), 0, marche);
  }

  // Maçonner : à petits coups de tête, les yeux sur l'ouvrage, la queue qui bat la mesure.
  if (maconne > 0) {
    const k = truelle(t);
    ajoute("cou", 0.3 + 0.35 * k, 0.12 * Math.sin(t * 6.3), 0, maconne);
    ajoute("tete", 0.15 + 0.25 * k, 0, 0, maconne);
    ajoute("tigeG", 0.5, -0.15, 0, maconne);
    ajoute("tigeD", 0.5, 0.15, 0, maconne);
    ajoute("queue2", 0, 0.2 * Math.sin(t * 12.6), 0, maconne);
    ajoute("queue3", -0.2, 0.3 * Math.sin(t * 12.6 - 1), 0, maconne);
  }

  // À l'abri : tête rentrée dans les épaules, les yeux rétractés, et il tremble.
  if (rentre > 0) {
    const tremble = Math.sin(t * 31) * 0.02 * e.fuite;
    ajoute("cou", 0.55 + tremble, tremble, 0, rentre);
    ajoute("tete", 0.5, 0, 0, rentre);
    ajoute("tigeG", 0.7, 0, -0.3, rentre);
    ajoute("tigeD", 0.7, 0, 0.3, rentre);
    // De temps en temps, un œil ressort voir si la voie est libre.
    const guette = e.fuite * sat(Math.sin(t * 1.1) * 4 - 3);
    echelles.tigeG = 1 - 0.6 * rentre * (1 - guette);
    echelles.tigeD = 1 - 0.6 * rentre;
    // Dans la bulle : la queue s'enroule.
    ajoute("queue1", 0, 0.35, 0, e.bulle);
    ajoute("queue2", -0.1, 0.55, 0, e.bulle);
    ajoute("queue3", -0.15, 0.7, 0, e.bulle);
  }

  // Dormir : la tête posée devant lui, les yeux qui pendent, un souffle lent.
  if (dort > 0) {
    const lent = Math.sin(t * 1.1);
    ajoute("cou", 0.62 + 0.03 * lent, 0.12, 0, dort);
    ajoute("tete", 0.42, 0.1, 0.12, dort);
    ajoute("tigeG", 0.9 + 0.05 * lent, 0, -0.5, dort);
    ajoute("tigeD", 0.9 - 0.05 * lent, 0, 0.5, dort);
    ajoute("queue2", 0, 0.25, 0, dort);
    ajoute("queue3", 0, 0.4, 0, dort);
  }
  return { os, bassin: 0, echelles };
}

// --- Le Colimaçon ----------------------------------------------------------------------------------
/**
 * La coquille (un casque géant) est rigide sur le milieu du corps : on ne plie que la tête, les
 * épaulettes et le bout de la queue. Le casque suit la tête.
 */
export const OS_COLIMACON = {
  bassin: "Bone_000",
  cou: "Bone_006",
  tete: "Bone_005",
  tigeD: "Bone_009",
  tigeG: "Bone_010",
  epauleD: "Bone_007",
  epauleG: "Bone_008",
  queue: "Bone_002",
  bout: "Bone_001",
} as const;
export type OsColimacon = keyof typeof OS_COLIMACON;

export function composerColimacon(e: Etat): PoseOs<OsColimacon> {
  const { os, ajoute } = compositeur<OsColimacon>();
  const echelles: Partial<Record<OsColimacon, number>> = {};
  const t = e.t;
  const { rentre, dort, maconne, marche, flane } = poids(e);
  const souffle = Math.sin(t * 1.5);

  // Flâner : plus posé que le Limaçon, il toise le chantier.
  ajoute("cou", 0.04 * souffle, 0.2 * Math.sin(t * 0.37), 0, flane);
  ajoute("tete", 0.03 * Math.sin(t * 0.9 + 1), 0.16 * Math.sin(t * 0.53 + 2), 0.03 * Math.sin(t * 0.6), flane);
  ajoute("tigeG", 0.14 * Math.sin(t * 1.2), 0.12 * Math.sin(t * 0.8 + 1), 0.1 * Math.sin(t * 0.7), flane);
  ajoute("tigeD", 0.14 * Math.sin(t * 1.0 + 2), 0.12 * Math.sin(t * 0.9), -0.1 * Math.sin(t * 0.8 + 1), flane);
  ajoute("epauleG", 0, 0, 0.05 * souffle, flane);
  ajoute("epauleD", 0, 0, -0.05 * souffle, flane);
  ajoute("bout", 0, 0.14 * Math.sin(t * 0.8), 0, flane);

  if (marche > 0) {
    const p = e.pas;
    ajoute("cou", 0.1 * Math.sin(p), 0, 0, marche);
    ajoute("tete", -0.08 * Math.sin(p), 0, 0, marche);
    ajoute("epauleG", 0.12 * Math.sin(p), 0, 0, marche);
    ajoute("epauleD", -0.12 * Math.sin(p), 0, 0, marche);
    ajoute("queue", 0.03 * Math.sin(p - 2), 0.05 * Math.sin(p * 0.5 - 0.9), 0, marche);
    ajoute("bout", 0.12 * Math.sin(p - 3), 0.25 * Math.sin(p * 0.5 - 1.8), 0, marche);
  }

  // Maçonner : de grands coups de tête, les épaulettes qui pompent.
  if (maconne > 0) {
    const k = truelle(t);
    ajoute("cou", 0.2 + 0.3 * k, 0.1 * Math.sin(t * 6.3), 0, maconne);
    ajoute("tete", 0.12 + 0.22 * k, 0, 0, maconne);
    ajoute("tigeG", 0.45, -0.12, 0, maconne);
    ajoute("tigeD", 0.45, 0.12, 0, maconne);
    ajoute("epauleG", 0.3 * k, 0, 0.1, maconne);
    ajoute("epauleD", 0.3 * k, 0, -0.1, maconne);
    ajoute("bout", -0.15, 0.3 * Math.sin(t * 12.6), 0, maconne);
  }

  // À l'abri : il rentre dans sa coquille (la tête rapetisse et recule vers l'ouverture).
  const cache = sat(rentre + dort * 0.75);
  if (cache > 0) {
    const tremble = Math.sin(t * 29) * 0.015 * e.fuite;
    ajoute("cou", -0.5 + tremble, 0, 0, cache);
    ajoute("tete", 0.6, 0, 0, cache);
    const guette = e.fuite * sat(Math.sin(t * 0.9) * 4 - 3);
    echelles.cou = 1 - 0.62 * cache * (1 - 0.5 * guette);
    echelles.epauleG = echelles.epauleD = 1 - 0.3 * cache;
    ajoute("bout", 0, 0.5, 0, e.bulle);
  }
  if (dort > 0) ajoute("bout", 0, 0.3 + 0.05 * Math.sin(t), 0, dort);
  return { os, bassin: 0, echelles };
}
