/**
 * Les succès du programme spatial : des écussons de mission qu'on gagne en lançant des fusées.
 *
 * Ils appartiennent au joueur (rangés sous son compte) et ne s'effacent jamais, pas même à la relance
 * de prestige : c'est son palmarès. Règles pures, testées dans fusee.test.ts ; server.ts tient les
 * carnets et prévient les clients, client.ts dessine les écussons.
 */
import type { Resultat } from "./physique.js";

export type Rang = "bronze" | "argent" | "or";

export interface Succes {
  id: string;
  titre: string;
  /** Comment l'obtenir (caché tant qu'un succès secret n'est pas gagné). */
  detail: string;
  /** Le motif brodé au centre de l'écusson. */
  icone: string;
  rang: Rang;
  /** Secret : titre et détail masqués tant qu'il n'est pas gagné. */
  secret?: boolean;
  /** Pour les succès à compteur : quel compteur du carnet, et combien il en faut. */
  compteur?: "lancements" | "orbites" | "contrats" | "primes";
  cible?: number;
}

/** Distance moyenne de la Lune (m) : au-delà, on est « plus loin que la Lune ». */
export const LUNE = 384_400_000;

export const SUCCES: Succes[] = [
  { id: "mise-a-feu", titre: "Mise à feu", detail: "Faire décoller ta première fusée.", icone: "🚀", rang: "bronze" },
  { id: "jardin", titre: "Pétard mouillé de luxe", detail: "Faire décoller une fusée à moins de 100 €.", icone: "🧨", rang: "bronze" },
  { id: "karman", titre: "Astronaute officiel", detail: "Dépasser la ligne de Kármán (100 km d'altitude).", icone: "🌌", rang: "bronze" },
  { id: "orbite", titre: "En orbite !", detail: "Mettre une fusée en orbite.", icone: "🛰️", rang: "argent" },
  { id: "contrat", titre: "Livraison à domicile", detail: "Honorer un contrat de mise en orbite.", icone: "📦", rang: "argent" },
  { id: "low-cost", titre: "Vol low cost", detail: "Atteindre l'orbite avec une fusée à moins de 5 000 € HT.", icone: "🪙", rang: "argent" },
  { id: "orbite-haute", titre: "Vue imprenable", detail: "Une orbite entièrement au-dessus de 1 000 km.", icone: "🔭", rang: "argent" },
  { id: "poids-lourd", titre: "Poids lourd", detail: "Mettre 50 tonnes en orbite d'un coup.", icone: "🐘", rang: "argent" },
  { id: "titan", titre: "Déménageur de l'espace", detail: "Mettre 100 tonnes en orbite d'un coup.", icone: "🏗️", rang: "or" },
  { id: "perseverance", titre: "Persévérance", detail: "Atteindre l'orbite juste après trois échecs d'affilée.", icone: "💪", rang: "argent" },
  { id: "cinq-contrats", titre: "Transporteur régulier", detail: "Honorer 5 contrats.", icone: "📜", rang: "argent", compteur: "contrats", cible: 5 },
  { id: "dix-orbites", titre: "Embouteillage orbital", detail: "Réussir 10 mises en orbite.", icone: "🪐", rang: "or", compteur: "orbites", cible: 10 },
  { id: "primes", titre: "L'espace, ça rapporte", detail: "Encaisser 100 000 € de primes de contrats.", icone: "💰", rang: "or", compteur: "primes", cible: 10_000_000 },
  { id: "vingt-lancements", titre: "Pas de tir en surchauffe", detail: "Faire décoller 20 fusées.", icone: "🔥", rang: "or", compteur: "lancements", cible: 20 },
  { id: "explosion", titre: "Démontage rapide non planifié", detail: "Voir ta fusée exploser en vol.", icone: "💥", rang: "bronze" },
  { id: "clouee", titre: "Presse-papier hors de prix", detail: "Lancer une fusée trop lourde pour décoller.", icone: "🪨", rang: "bronze" },
  { id: "bouton-rouge", titre: "Le doigt sur le bouton rouge", detail: "Déclencher la sauvegarde en plein vol.", icone: "🔴", rang: "bronze" },
  { id: "panne", titre: "Même pas peur", detail: "Atteindre l'orbite malgré une panne de moteur.", icone: "🔧", rang: "or", secret: true },
  { id: "lune", titre: "Plus loin que la Lune", detail: "Un apogée au-delà de l'orbite de la Lune (ou la vitesse de libération).", icone: "🌙", rang: "or", secret: true },
];
export const PAR_ID = new Map(SUCCES.map((s) => [s.id, s]));

/** Ce qu'on garde par joueur (clé `succes:<compte>`). */
export interface Carnet {
  /** id du succès → quand il a été gagné (ms). */
  obtenus: Record<string, number>;
  lancements: number;
  orbites: number;
  contrats: number;
  /** Primes encaissées (centimes HT). */
  primes: number;
  /** Échecs d'affilée (remis à zéro par une orbite). */
  echecs: number;
}

export const carnetVide = (): Carnet => ({ obtenus: {}, lancements: 0, orbites: 0, contrats: 0, primes: 0, echecs: 0 });

/** Relit un carnet en tolérant ce qui manque ou est abîmé. */
export function relireCarnet(brut: unknown): Carnet {
  const c = carnetVide();
  if (!brut || typeof brut !== "object") return c;
  const b = brut as Partial<Carnet>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  for (const [id, quand] of Object.entries(b.obtenus ?? {})) if (PAR_ID.has(id) && num(quand)) c.obtenus[id] = num(quand);
  c.lancements = num(b.lancements);
  c.orbites = num(b.orbites);
  c.contrats = num(b.contrats);
  c.primes = num(b.primes);
  c.echecs = num(b.echecs);
  return c;
}

/** Deux carnets du même joueur (invité puis connecté) : on garde tout, à la date la plus ancienne. */
export function fusionner(a: Carnet, b: Carnet): Carnet {
  const c = carnetVide();
  for (const src of [a, b]) for (const [id, quand] of Object.entries(src.obtenus)) c.obtenus[id] = Math.min(c.obtenus[id] ?? Infinity, quand);
  c.lancements = a.lancements + b.lancements;
  c.orbites = a.orbites + b.orbites;
  c.contrats = a.contrats + b.contrats;
  c.primes = a.primes + b.primes;
  c.echecs = Math.max(a.echecs, b.echecs);
  return c;
}

/** Gagne ceux de `ids` qui ne l'étaient pas encore, plus les succès à compteur arrivés à leur cible. */
function gagner(c: Carnet, ids: string[], now: number): Succes[] {
  for (const s of SUCCES) if (s.compteur && c[s.compteur] >= (s.cible ?? 1)) ids.push(s.id);
  const nouveaux: Succes[] = [];
  for (const s of SUCCES) {
    if (!ids.includes(s.id) || c.obtenus[s.id]) continue;
    c.obtenus[s.id] = now;
    nouveaux.push(s);
  }
  return nouveaux;
}

/** La fusée quitte le pas de tir. `prix` : prix HT de la fusée (centimes). Renvoie les succès gagnés. */
export function auDecollage(c: Carnet, vol: { prix: number }, now: number): Succes[] {
  c.lancements++;
  const ids = ["mise-a-feu"];
  if (vol.prix < 100_00) ids.push("jardin");
  return gagner(c, ids, now);
}

/** Ce qu'on sait d'un vol terminé. Altitudes en m, masses en kg, argent en centimes HT. */
export interface BilanVol {
  resultat: Resultat;
  altitudeMax: number;
  charge: number;
  perigee: number;
  apogee: number;
  prix: number;
  /** Un moteur au moins est tombé en panne pendant le vol. */
  panne: boolean;
  /** Le contrat (s'il y en avait un) est honoré, et sa prime. */
  rempli: boolean;
  prime: number;
}

/** Fin du vol, pour celui qui a lancé. Renvoie les succès gagnés. */
export function aLaFin(c: Carnet, v: BilanVol, now: number): Succes[] {
  const ids: string[] = [];
  const orbite = v.resultat === "orbite";
  if (v.altitudeMax >= 100_000) ids.push("karman");
  if (v.resultat === "explosion") ids.push("explosion");
  if (v.resultat === "clouee") ids.push("clouee");
  if (v.resultat === "evasion" || (orbite && v.apogee >= LUNE)) ids.push("lune");
  if (orbite) {
    ids.push("orbite");
    c.orbites++;
    if (c.echecs >= 3) ids.push("perseverance");
    if (v.prix < 5_000_00) ids.push("low-cost");
    if (v.perigee >= 1_000_000) ids.push("orbite-haute");
    if (v.charge >= 50_000) ids.push("poids-lourd");
    if (v.charge >= 100_000) ids.push("titan");
    if (v.panne) ids.push("panne");
    c.echecs = 0;
  } else if (v.resultat !== "evasion" && v.resultat !== "abandon") c.echecs++;
  if (v.rempli) {
    ids.push("contrat");
    c.contrats++;
    c.primes += Math.max(0, v.prime);
  }
  return gagner(c, ids, now);
}

/** Celui qui déclenche la sauvegarde en plein vol (pas forcément celui qui a lancé). */
export const aLaSauvegarde = (c: Carnet, now: number): Succes[] => gagner(c, ["bouton-rouge"], now);

/** Ce que le client reçoit pour dessiner un écusson : un secret pas encore gagné ne dit rien. */
export interface Ecusson {
  id: string;
  titre: string;
  detail: string;
  icone: string;
  rang: Rang;
  secret: boolean;
  /** Quand il a été gagné (ms), 0 sinon. */
  quand: number;
  /** Avancement d'un succès à compteur (0 si ce n'en est pas un). */
  valeur: number;
  cible: number;
}

export function ecussons(c: Carnet): Ecusson[] {
  return SUCCES.map((s) => {
    const quand = c.obtenus[s.id] ?? 0;
    const cache = !!s.secret && !quand;
    return {
      id: s.id,
      titre: cache ? "Succès secret" : s.titre,
      detail: cache ? "À toi de trouver." : s.detail,
      icone: cache ? "❔" : s.icone,
      rang: s.rang,
      secret: !!s.secret,
      quand,
      valeur: s.compteur ? Math.min(s.cible ?? 1, c[s.compteur]) : 0,
      cible: s.compteur ? (s.cible ?? 1) : 0,
    };
  });
}
