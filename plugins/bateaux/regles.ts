/**
 * Les règles de la navigation, en fonctions pures (serveur, prédiction du client, tests) : le vent,
 * ce qu'un voilier en tire selon son allure, et le pas de simulation d'un bateau.
 *
 * Un bateau n'a pas d'état caché : tout se lit dans la boule de son pilote (position, rotation,
 * vitesses), que physics simule et prédit. `naviguer` dit quelles vitesses lui imposer au pas
 * suivant. Tout est dans le monde (la planète est ronde : « le haut » dépend de l'endroit).
 */
import { altitude, G, haut, PLANETE, type Planete, type Vec } from "../physics/planete.js";

export type Sorte = "voilier" | "jetski";

/** Altitude (m) du centre de la boule du pilote quand son bateau flotte. */
export const FLOTTE = 0.3;
/** Raideur et amortissement de la flottaison (1/s², 1/s). */
const RAIDEUR = 60;
const AMORTI = 11;
/** L'eau porte-t-elle une coque dont la boule est à cette altitude ? */
export const dansLEau = (alt: number) => G + RAIDEUR * (FLOTTE - alt) > 0;

/** Voilier : vitesse (m/s) au meilleur de la polaire, par vent le plus fort. */
export const VITESSE_VOILE = 13;
/** À la rame (Z tenu, sans vent utile), et en reculant (S tenu, voile affalée). */
export const RAME = 1.8;
export const RAME_ARRIERE = 1.3;
/** Jet-ski : vitesse de pointe, accélération au démarrage (m/s²), marche arrière. */
export const VITESSE_JET = 17;
const POUSSEE_JET = 11;
const RECUL_JET = 3.5;
/** Saut du jet-ski (m/s vers le haut). */
export const SAUT_JET = 5.6;
/** Échoué (hors de l'eau, posé) : on traîne le bateau à cette vitesse. */
export const TRAINE = 1.6;
/** Un mètre par seconde en nœuds. */
export const NOEUDS = 1.944;

// --- Le vent ------------------------------------------------------------------------------------

/** Le vent fait le tour de la planète autour d'un axe penché, qui tourne lui-même en ce temps-là. */
export const TOUR_DU_VENT_MS = 14 * 60 * 1000;
const PENCHE = (55 * Math.PI) / 180;
/** Le vent ne tombe jamais sous cette part de sa force (même dans l'œil, autour de l'axe). */
export const VENT_MIN = 0.55;

const u0 = { x: 0, y: 0, z: 0 };

/**
 * Le vent au point (x, y, z) à l'instant `t` (ms) : un vecteur horizontal (vers où il souffle),
 * de longueur 0,5 à 1 (sa force). Il tourne autour d'un axe penché : il est fort et régulier loin
 * de l'axe, faible et tournant près de ses deux « yeux ». Écrit dans `out`.
 */
export function vent<T extends Vec>(x: number, y: number, z: number, t: number, out: T, p: Planete | null = PLANETE): T {
  const u = haut(x, y, z, u0, p);
  const phi = (t / TOUR_DU_VENT_MS) * Math.PI * 2;
  const ax = Math.sin(PENCHE) * Math.cos(phi);
  const ay = Math.cos(PENCHE);
  const az = Math.sin(PENCHE) * Math.sin(phi);
  // axe × haut : tangent à la planète, et il en fait le tour.
  let dx = ay * u.z - az * u.y;
  let dy = az * u.x - ax * u.z;
  let dz = ax * u.y - ay * u.x;
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-4) {
    // Pile dans l'œil : une direction quelconque, horizontale.
    dx = u.y;
    dy = -u.x;
    dz = 0;
    if (Math.hypot(dx, dy) < 1e-4) dx = 1;
  }
  const n = Math.hypot(dx, dy, dz);
  // Des risées : la force ondule dans le temps et d'un endroit à l'autre.
  const risee = 1 + 0.1 * Math.sin(t / 3700 + (u.x * 5 + u.z * 3 + u.y * 4) * 4);
  const force = Math.min(1, (VENT_MIN + (1 - VENT_MIN) * Math.min(1, l)) * risee);
  out.x = (dx / n) * force;
  out.y = (dy / n) * force;
  out.z = (dz / n) * force;
  return out;
}

/** [angle au vent en degrés, part de la vitesse] : la polaire du voilier. 0° = nez dans le vent. */
const POLAIRE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [30, 0],
  [45, 0.62],
  [60, 0.82],
  [90, 1],
  [125, 1],
  [150, 0.86],
  [180, 0.7],
];
/** En dessous de cet angle au vent (rad), la voile faseye : on n'avance plus. */
export const FACE_AU_VENT = (30 * Math.PI) / 180;

/** Part de la vitesse que le voilier tire du vent, selon son angle au vent (rad, 0 = face au vent, π = vent arrière). */
export function polaire(angle: number): number {
  const d = (Math.min(Math.PI, Math.abs(angle)) * 180) / Math.PI;
  for (let i = 1; i < POLAIRE.length; i++) {
    const [a1, v1] = POLAIRE[i]!;
    if (d > a1) continue;
    const [a0, v0] = POLAIRE[i - 1]!;
    return v0 + ((v1 - v0) * (d - a0)) / (a1 - a0);
  }
  return POLAIRE[POLAIRE.length - 1]![1];
}

/** Le nom de l'allure, pour l'afficher. */
export function allure(angle: number): string {
  const d = (Math.abs(angle) * 180) / Math.PI;
  if (d < 30) return "Face au vent";
  if (d < 55) return "Près";
  if (d < 80) return "Bon plein";
  if (d < 105) return "Travers";
  if (d < 150) return "Largue";
  return "Vent arrière";
}

// --- Le pas de simulation -------------------------------------------------------------------------

export interface Commande {
  /** La barre : -1 (à gauche) à 1 (à droite). */
  barre: number;
  /** Voilier : > 0 ramer (et hisser), < 0 reculer. Jet-ski : les gaz, ou le frein et la marche arrière. */
  gaz: number;
  /** Jet-ski : un saut. */
  saut: boolean;
  /** Voilier : la voile est hissée. */
  voile: boolean;
  /** Hors de l'eau et posé sur quelque chose (échoué). */
  pose: boolean;
  /**
   * On ne connaît pas ses commandes (le bateau d'un autre, simulé chez nous parce qu'il est tout
   * près) : il garde son erre, il flotte, c'est tout.
   */
  inerte?: boolean;
}

export interface Navigue {
  /** Vitesse à imposer (monde, m/s). */
  v: Vec;
  /** Vitesse de rotation à imposer (monde, rad/s). */
  w: Vec;
  /** Dans l'eau (elle le porte). */
  flotte: boolean;
  /** Vitesse vers l'avant (m/s), après ce pas. */
  avance: number;
  /** Angle au vent (rad, 0 = face au vent), signé : > 0 quand le vent vient de droite (tribord amures). */
  auVent: number;
  /** Force du vent ici (0,5 à 1). */
  force: number;
}

export const navigue = (): Navigue => ({ v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, flotte: false, avance: 0, auVent: 0, force: 0 });

const sat = (v: number) => Math.min(1, Math.max(0, v));
const vers = (de: number, a: number, tau: number, dt: number) => de + (a - de) * (1 - Math.exp(-dt / tau));
const u = { x: 0, y: 0, z: 0 };
const f = { x: 0, y: 0, z: 0 };
const d = { x: 0, y: 0, z: 0 };
const w = { x: 0, y: 0, z: 0 };

/**
 * L'avant du bateau, à l'horizontale d'ici : `avant` (l'axe +z de la boule, monde) ramené sur
 * l'horizontale locale. Écrit dans `out` ; rend `false` s'il pointait droit en l'air.
 */
export function cap<T extends Vec>(haut_: Vec, avant: Vec, out: T): boolean {
  const k = avant.x * haut_.x + avant.y * haut_.y + avant.z * haut_.z;
  out.x = avant.x - haut_.x * k;
  out.y = avant.y - haut_.y * k;
  out.z = avant.z - haut_.z * k;
  const l = Math.hypot(out.x, out.y, out.z);
  if (l < 1e-3) {
    // Pas de cap : n'importe quelle horizontale (haut × X, ou haut × Z si le haut est X).
    out.x = 0;
    out.y = haut_.z;
    out.z = -haut_.y;
    let m = Math.hypot(out.y, out.z);
    if (m < 1e-3) {
      out.x = haut_.y;
      out.y = -haut_.x;
      out.z = 0;
      m = Math.hypot(out.x, out.y);
    }
    out.x /= m;
    out.y /= m;
    out.z /= m;
    return false;
  }
  out.x /= l;
  out.y /= l;
  out.z /= l;
  return true;
}

/** L'angle au vent d'un cap (rad, signé : > 0 si le vent vient de droite) ; `vent_` : vers où il souffle. */
export function angleAuVent(haut_: Vec, cap_: Vec, vent_: Vec): number {
  // D'où vient le vent : -vent. Angle du cap vers cette direction, autour du haut.
  const cx = -(cap_.x * vent_.x + cap_.y * vent_.y + cap_.z * vent_.z);
  // (haut × cap) = la droite du bateau.
  const dx = haut_.y * cap_.z - haut_.z * cap_.y;
  const dy = haut_.z * cap_.x - haut_.x * cap_.z;
  const dz = haut_.x * cap_.y - haut_.y * cap_.x;
  const sx = -(dx * vent_.x + dy * vent_.y + dz * vent_.z);
  return Math.atan2(sx, cx);
}

/**
 * Un pas de bateau. `p` : position de la boule ; `avant`, `dessus` : ses axes +z et +y (monde) ;
 * `v` : sa vitesse. Écrit dans `out` les vitesses à lui imposer (la pesanteur s'ajoute ensuite,
 * par physics). `t` : l'instant (ms), pour le vent.
 */
export function naviguer(sorte: Sorte, p: Vec, avant: Vec, dessus: Vec, v: Vec, c: Commande, dt: number, t: number, out: Navigue, planete: Planete | null = PLANETE): Navigue {
  haut(p.x, p.y, p.z, u, planete);
  cap(u, avant, f);
  // La droite du bateau : haut × avant.
  d.x = u.y * f.z - u.z * f.y;
  d.y = u.z * f.x - u.x * f.z;
  d.z = u.x * f.y - u.y * f.x;
  let monte = v.x * u.x + v.y * u.y + v.z * u.z;
  let avance = v.x * f.x + v.y * f.y + v.z * f.z;
  let derape = v.x * d.x + v.y * d.y + v.z * d.z;

  // La flottaison : l'eau porte la coque dès qu'elle s'y enfonce (un ressort amorti, qui équilibre
  // la pesanteur à l'altitude FLOTTE).
  const alt = altitude(p.x, p.y, p.z, planete);
  const portance = Math.min(4 * G, G + RAIDEUR * (FLOTTE - alt));
  const flotte = portance > 0;
  if (flotte) monte += (portance - AMORTI * monte) * dt;

  vent(p.x, p.y, p.z, t, w, planete);
  const force = Math.hypot(w.x, w.y, w.z);
  const auVent = angleAuVent(u, f, w);

  let lacet = 0;
  const barre = Math.max(-1, Math.min(1, c.barre));
  const gaz = Math.max(-1, Math.min(1, c.gaz));
  if (c.inerte) {
    // Sur son erre.
  } else if (!flotte) {
    // Hors de l'eau. Posé (échoué) : ça frotte, et on le traîne. En l'air : rien ne le freine.
    if (c.pose) {
      avance = vers(avance, gaz * TRAINE, 0.25, dt);
      derape = vers(derape, 0, 0.2, dt);
      lacet = barre * 1.2;
    } else lacet = barre * 0.5;
  } else if (sorte === "voilier") {
    let cible = c.voile ? VITESSE_VOILE * force * polaire(auVent) : 0;
    if (gaz > 0) cible = Math.max(cible, RAME);
    else if (gaz < 0 && !c.voile) cible = -RAME_ARRIERE;
    // Il prend de la vitesse en deux secondes, et la garde un moment : de quoi finir un virement.
    avance = vers(avance, cible, cible > avance ? 2.2 : c.voile ? 3.8 : 1.8, dt);
    // La dérive tient le cap : presque pas de dérapage.
    derape = vers(derape, 0, 0.22, dt);
    // Le safran a besoin d'eau qui file ; à l'arrêt, il reste de quoi sortir du lit du vent.
    lacet = barre * 1.2 * (0.4 + 0.6 * sat(Math.abs(avance) / 4));
    avance *= 1 - 0.1 * Math.abs(barre) * dt;
  } else {
    if (gaz > 0) avance += POUSSEE_JET * gaz * Math.max(0, 1 - avance / VITESSE_JET) * dt;
    else if (gaz < 0 && avance > 0.5) avance = Math.max(0, avance - 15 * dt);
    else if (gaz < 0) avance = vers(avance, -RECUL_JET, 0.6, dt);
    else avance = vers(avance, 0, 1.7, dt);
    // Il chasse dans les virages.
    derape = vers(derape, 0, 0.42, dt);
    lacet = barre * 1.9 * (gaz > 0 ? 1 : 0.5) * sat(0.3 + Math.abs(avance) / 6);
    if (c.saut && monte < 2) monte = SAUT_JET;
  }

  out.v.x = f.x * avance + d.x * derape + u.x * monte;
  out.v.y = f.y * avance + d.y * derape + u.y * monte;
  out.v.z = f.z * avance + d.z * derape + u.z * monte;
  // La rotation : la barre (autour du haut), plus ce qu'il faut pour que la boule reste droite en
  // suivant la courbure (haut × vitesse / rayon), et un rappel de son dessus vers le haut d'ici.
  let wx = u.x * lacet;
  let wy = u.y * lacet;
  let wz = u.z * lacet;
  if (planete) {
    const r = Math.hypot(p.x - planete.x, p.y - planete.y, p.z - planete.z);
    if (r > 1 && r <= planete.rayon * 2) {
      const hx = f.x * avance + d.x * derape;
      const hy = f.y * avance + d.y * derape;
      const hz = f.z * avance + d.z * derape;
      wx += (u.y * hz - u.z * hy) / r;
      wy += (u.z * hx - u.x * hz) / r;
      wz += (u.x * hy - u.y * hx) / r;
    }
  }
  const RAPPEL = 6;
  wx += (dessus.y * u.z - dessus.z * u.y) * RAPPEL;
  wy += (dessus.z * u.x - dessus.x * u.z) * RAPPEL;
  wz += (dessus.x * u.y - dessus.y * u.x) * RAPPEL;
  out.w.x = wx;
  out.w.y = wy;
  out.w.z = wz;
  out.flotte = flotte;
  out.avance = avance;
  out.auVent = auVent;
  out.force = force;
  return out;
}
