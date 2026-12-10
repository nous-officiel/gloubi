/**
 * Le simulateur de vol : fonctions pures, partagées par le serveur (qui fait voler la fusée)
 * et le client (bilan de conception, tracé de l'orbite). Unités SI : m, s, kg, N.
 *
 * Modèle :
 *  - Terre réelle, ronde et qui tourne (μ, rayon, 465 m/s à l'équateur vers l'est), vol plan ;
 *  - atmosphère standard US 1976 (7 couches jusqu'à 86 km, puis décroissance exponentielle) ;
 *  - traînée avec Cd fonction du Mach (bosse transsonique), vent relatif à l'air qui tourne avec la Terre ;
 *  - moteurs dont l'Isp et la poussée dépendent de la pression extérieure, débit massique réel ;
 *  - intégration RK4 de la trajectoire, masse décrémentée à chaque pas ;
 *  - guidage : montée verticale, bascule, gravity turn dans l'atmosphère (gaz réduits au Max-Q et
 *    selon la limite de g), puis guidage en boucle fermée au-dessus de 40 km : l'assiette est
 *    calculée pour tenir la vitesse verticale voulue jusqu'à l'altitude visée, en accélérant à
 *    l'horizontale jusqu'à la vitesse orbitale ; coupure (SECO) quand le périgée est assez haut ;
 *  - séparations d'étages, allumage après une pause, largage de coiffe à 100 km, pannes moteur
 *    aléatoires (selon la fiabilité), rupture si la pression dynamique ou l'accélération deviennent folles.
 */

export const G0 = 9.80665;
export const TERRE = { R: 6_371_000, mu: 3.986004418e14, omega: 7.2921159e-5 };
export const P0 = 101_325;
/** En dessous de cette altitude, le frottement de l'air dévore les orbites. */
export const ALT_ORBITE_MIN = 140_000;
export const KARMAN = 100_000;
export const ALT_COIFFE = 100_000;
/** Limites de rupture. */
export const Q_RUPTURE = 85_000; // Pa (les petites fusées fines, ≤ 1 m, tiennent bien plus)
export const qRupture = (c: Conception) => ((c.etages[0]?.diametre ?? 1) <= 1 ? 400_000 : Q_RUPTURE);
export const G_RUPTURE = 15;
/** Au-delà de 30 kPa, on réduit les gaz (le « throttle bucket » des vrais lanceurs). */
export const Q_SEUIL = 30_000;
export const PAS = 0.05; // s, pas d'intégration
const PAUSE_ETAGE = 2.5; // s entre la séparation et l'allumage suivant
const MAINTIEN = 2; // s de maintien au sol (moteurs allumés, pinces fermées)

// ---------------------------------------------------------------- atmosphère

const COUCHES = [
  { h: 0, T: 288.15, L: -0.0065, p: 101_325 },
  { h: 11_000, T: 216.65, L: 0, p: 22_632.1 },
  { h: 20_000, T: 216.65, L: 0.001, p: 5_474.89 },
  { h: 32_000, T: 228.65, L: 0.0028, p: 868.019 },
  { h: 47_000, T: 270.65, L: 0, p: 110.906 },
  { h: 51_000, T: 270.65, L: -0.0028, p: 66.9389 },
  { h: 71_000, T: 214.65, L: -0.002, p: 3.95642 },
];
const R_AIR = 287.053;
const GMR = (G0 * 0.0289644) / 8.31447; // g·M/R

export interface Air {
  /** Masse volumique (kg/m³), pression (Pa), température (K), vitesse du son (m/s). */
  rho: number;
  p: number;
  T: number;
  son: number;
}

export function atmosphere(h: number): Air {
  if (h < 0) h = 0;
  if (h > 86_000) {
    const T = 186.87;
    const p = 0.3734 * Math.exp(-(h - 86_000) / 6_200);
    return { rho: p / (R_AIR * T), p, T, son: Math.sqrt(1.4 * R_AIR * T) };
  }
  let c = COUCHES[0]!;
  for (const k of COUCHES) if (h >= k.h) c = k;
  const dh = h - c.h;
  const T = c.T + c.L * dh;
  const p = c.L === 0 ? c.p * Math.exp((-GMR * dh) / c.T) : c.p * (T / c.T) ** (-GMR / c.L);
  return { rho: p / (R_AIR * T), p, T, son: Math.sqrt(1.4 * R_AIR * T) };
}

/** Coefficient de traînée selon le Mach : la bosse transsonique, puis ça s'arrange. */
export function cd(mach: number): number {
  const pts: Array<[number, number]> = [[0, 0.27], [0.8, 0.3], [1.05, 0.55], [1.3, 0.5], [2, 0.38], [3, 0.3], [5, 0.24], [10, 0.22]];
  if (mach >= 10) return 0.22;
  for (let i = 1; i < pts.length; i++) {
    const [m1, c1] = pts[i]!;
    const [m0, c0] = pts[i - 1]!;
    if (mach <= m1) return c0 + ((c1 - c0) * (mach - m0)) / (m1 - m0);
  }
  return 0.22;
}

// ---------------------------------------------------------------- moteurs et conception

export type Ergols = "kerolox" | "methalox" | "hydrolox" | "solide";

export interface Moteur {
  id: string;
  nom: string;
  ergols: Ergols;
  /** Poussée dans le vide (N) ; Isp au sol et dans le vide (s). */
  pousseeVide: number;
  ispSol: number;
  ispVide: number;
  masse: number;
  /** Prix (€ gloubiques). */
  prix: number;
  /** Probabilité qu'un moteur tienne une combustion complète (~150 s). */
  fiabilite: number;
  /** Gaz minimum (1 = non réglable : les poudres, et certains moteurs). */
  gazMin: number;
  rallumable: boolean;
  description: string;
}

export const MOTEURS: Moteur[] = [
  { id: "merlu", nom: "Merlu-1D", ergols: "kerolox", pousseeVide: 914_000, ispSol: 282, ispVide: 311, masse: 470, prix: 900, fiabilite: 0.998, gazMin: 0.4, rallumable: true, description: "Kérosène/oxygène, le bon vieux moteur de premier étage." },
  { id: "merlu-vide", nom: "Merlu-Vide", ergols: "kerolox", pousseeVide: 981_000, ispSol: 110, ispVide: 348, masse: 490, prix: 1_100, fiabilite: 0.997, gazMin: 0.4, rallumable: true, description: "Grande tuyère pour le vide. Au sol, le jet décolle : catastrophique." },
  { id: "raptonaute", nom: "Raptonaute", ergols: "methalox", pousseeVide: 2_450_000, ispSol: 327, ispVide: 350, masse: 1_600, prix: 1_500, fiabilite: 0.993, gazMin: 0.45, rallumable: true, description: "Méthane/oxygène à combustion étagée intégrale. Puissant, un peu capricieux." },
  { id: "vulcaine", nom: "Vulcaine", ergols: "hydrolox", pousseeVide: 1_360_000, ispSol: 318, ispVide: 434, masse: 2_100, prix: 3_000, fiabilite: 0.999, gazMin: 1, rallumable: false, description: "Hydrogène/oxygène : excellente Isp, poussée moyenne, pas réglable." },
  { id: "vinchi", nom: "Vinchi", ergols: "hydrolox", pousseeVide: 180_000, ispSol: 150, ispVide: 457, masse: 550, prix: 1_200, fiabilite: 0.998, gazMin: 0.9, rallumable: true, description: "Moteur d'étage supérieur, rallumable. Ne pas allumer au sol." },
  { id: "p120", nom: "P-Gloub 120", ergols: "solide", pousseeVide: 4_650_000, ispSol: 255, ispVide: 279, masse: 0, prix: 2_500, fiabilite: 0.999, gazMin: 1, rallumable: false, description: "Propulseur à poudre : énorme poussée, impossible à éteindre." },
  { id: "petard", nom: "Pétard", ergols: "solide", pousseeVide: 15_000, ispSol: 200, ispVide: 230, masse: 0, prix: 5, fiabilite: 0.99, gazMin: 1, rallumable: false, description: "Pour les fusées de jardin. Très bruyant." },
];
export const moteur = (id: string) => MOTEURS.find((m) => m.id === id) ?? MOTEURS[0]!;

/** Masse des réservoirs (part de la masse d'ergols), densité moyenne, prix au kilo. */
export const RESERVOIRS: Record<Ergols, { fraction: number; densite: number; prixKg: number; nom: string }> = {
  kerolox: { fraction: 0.055, densite: 1_030, prixKg: 0.002, nom: "kérosène + oxygène" },
  methalox: { fraction: 0.06, densite: 830, prixKg: 0.0015, nom: "méthane + oxygène" },
  hydrolox: { fraction: 0.11, densite: 360, prixKg: 0.006, nom: "hydrogène + oxygène" },
  solide: { fraction: 0.1, densite: 1_800, prixKg: 0.004, nom: "poudre" },
};

export interface Etage {
  moteur: string;
  nombre: number;
  /** Masse d'ergols (kg). */
  ergols: number;
  /** Diamètre (m). */
  diametre: number;
}
export interface PlanDeVol {
  /** Altitude de l'orbite visée (m). */
  altitudeCible: number;
  /** Vitesse (m/s) à laquelle on commence à basculer, et de combien (degrés). */
  vitesseBascule: number;
  angleBascule: number;
  /** Accélération maximale (g) : on réduit les gaz au-delà, si les moteurs le permettent. */
  limiteG: number;
}
export interface Conception {
  nom: string;
  /** Du bas (premier étage) vers le haut. */
  etages: Etage[];
  /** Charge utile (kg) : le satellite. */
  charge: number;
  coiffe: boolean;
  plan: PlanDeVol;
}

export const LIMITES = {
  etages: 4,
  moteurs: 33,
  ergolsMin: 50,
  ergolsMax: 4_000_000,
  diametres: [0.5, 1, 1.5, 2.5, 3.7, 5, 5.4, 9],
  chargeMax: 200_000,
  altitudeMin: 150_000,
  altitudeMax: 2_000_000,
};

const MASSE_STRUCTURE = (d: number) => 150 + 220 * d * d; // interétage, avionique, câbles
export const masseCoiffe = (c: Conception) => (c.coiffe ? Math.round(300 + 260 * (c.etages.at(-1)?.diametre ?? 1) ** 2) : 0);
export const masseSecheEtage = (e: Etage) => {
  const m = moteur(e.moteur);
  return m.masse * e.nombre + e.ergols * RESERVOIRS[m.ergols].fraction + MASSE_STRUCTURE(e.diametre);
};
/** Longueur de l'étage (m) : le volume d'ergols dans un cylindre du bon diamètre, plus les moteurs. */
export const longueurEtage = (e: Etage) => {
  const m = moteur(e.moteur);
  const volume = e.ergols / RESERVOIRS[m.ergols].densite;
  return volume / (Math.PI * (e.diametre / 2) ** 2) + (m.ergols === "solide" ? 1 : 2.5);
};

export interface BilanEtage {
  masseInitiale: number;
  masseSeche: number;
  dv: number;
  /** Rapport poussée/poids à l'allumage (au sol pour le premier étage, dans le vide sinon). */
  twr: number;
  combustion: number;
  longueur: number;
}
export interface Bilan {
  etages: BilanEtage[];
  dv: number;
  masse: number;
  twrDecollage: number;
  hauteur: number;
  prix: number;
  coiffe: number;
}

export function bilan(c: Conception): Bilan {
  const coiffe = masseCoiffe(c);
  const etages: BilanEtage[] = [];
  let prix = 0;
  for (let i = 0; i < c.etages.length; i++) {
    const e = c.etages[i]!;
    const m = moteur(e.moteur);
    const au_dessus = c.etages.slice(i + 1).reduce((s, x) => s + x.ergols + masseSecheEtage(x), 0) + c.charge + (i < c.etages.length - 1 ? coiffe : coiffe * 0.5);
    const seche = masseSecheEtage(e);
    const m0 = au_dessus + seche + e.ergols;
    const m1 = au_dessus + seche;
    const isp = i === 0 ? (m.ispSol + m.ispVide) / 2 : m.ispVide;
    const poussee = (i === 0 ? m.pousseeVide * (m.ispSol / m.ispVide) : m.pousseeVide) * e.nombre;
    const debit = (m.pousseeVide * e.nombre) / (m.ispVide * G0);
    etages.push({ masseInitiale: m0, masseSeche: seche, dv: isp * G0 * Math.log(m0 / m1), twr: poussee / (m0 * G0), combustion: e.ergols / debit, longueur: longueurEtage(e) });
    prix += m.prix * e.nombre + e.ergols * RESERVOIRS[m.ergols].prixKg + 50 * e.diametre;
  }
  return {
    etages,
    dv: etages.reduce((s, e) => s + e.dv, 0),
    masse: etages[0]?.masseInitiale ?? c.charge,
    twrDecollage: etages[0]?.twr ?? 0,
    hauteur: etages.reduce((s, e) => s + e.longueur, 0) + (c.coiffe ? 2 + 1.6 * (c.etages.at(-1)?.diametre ?? 1) : 1),
    prix: Math.round(prix),
    coiffe,
  };
}

/** Corrige ce qui sort des limites (on ne fait pas confiance aux clients). */
export function normaliserConception(c: Conception): Conception {
  const borne = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
  const etages = c.etages.slice(0, LIMITES.etages).map((e) => ({
    moteur: moteur(e.moteur).id,
    nombre: Math.round(borne(e.nombre, 1, LIMITES.moteurs)),
    ergols: Math.round(borne(e.ergols, LIMITES.ergolsMin, LIMITES.ergolsMax)),
    diametre: borne(e.diametre, 0.5, 12),
  }));
  return {
    nom: (c.nom || "Fusée").slice(0, 40),
    etages: etages.length ? etages : [{ moteur: "petard", nombre: 1, ergols: 100, diametre: 0.5 }],
    charge: Math.round(borne(c.charge, 0, LIMITES.chargeMax)),
    coiffe: !!c.coiffe,
    plan: {
      altitudeCible: borne(c.plan.altitudeCible, LIMITES.altitudeMin, LIMITES.altitudeMax),
      vitesseBascule: borne(c.plan.vitesseBascule, 10, 300),
      angleBascule: borne(c.plan.angleBascule, 0, 25),
      limiteG: borne(c.plan.limiteG, 1.5, 10),
    },
  };
}

const plan = (altitudeCible: number, vitesseBascule = 60, angleBascule = 4, limiteG = 4.5): PlanDeVol => ({ altitudeCible, vitesseBascule, angleBascule, limiteG });

/** Des fusées toutes faites, pour commencer. Noms inventés, ressemblances fortuites. */
export const MODELES: Conception[] = [
  {
    nom: "Gloubi 9",
    etages: [
      { moteur: "merlu", nombre: 9, ergols: 411_000, diametre: 3.7 },
      { moteur: "merlu-vide", nombre: 1, ergols: 107_500, diametre: 3.7 },
    ],
    charge: 12_000,
    coiffe: true,
    plan: plan(250_000, 55, 3.6),
  },
  {
    nom: "Ariane Gloubi",
    etages: [
      { moteur: "p120", nombre: 3, ergols: 420_000, diametre: 3.4 },
      { moteur: "vulcaine", nombre: 2, ergols: 220_000, diametre: 5.4 },
      { moteur: "vinchi", nombre: 1, ergols: 28_000, diametre: 5.4 },
    ],
    charge: 10_000,
    coiffe: true,
    plan: plan(300_000, 70, 9, 4.5),
  },
  {
    nom: "Gros Gloubi (méthane)",
    etages: [
      { moteur: "raptonaute", nombre: 16, ergols: 1_600_000, diametre: 9 },
      { moteur: "raptonaute", nombre: 3, ergols: 600_000, diametre: 9 },
    ],
    charge: 60_000,
    coiffe: true,
    plan: plan(250_000, 50, 3.4, 4),
  },
  {
    nom: "Fusée de jardin",
    etages: [{ moteur: "petard", nombre: 1, ergols: 400, diametre: 0.5 }],
    charge: 5,
    coiffe: false,
    plan: plan(200_000, 300, 0, 10),
  },
];

// ---------------------------------------------------------------- orbites

export interface Orbite {
  /** Demi-grand axe (m, négatif en hyperbole), excentricité, apogée/périgée en altitude (m). */
  a: number;
  e: number;
  apogee: number;
  perigee: number;
  /** Secondes avant l'apogée (négatif : passée ; Infinity en évasion). */
  versApogee: number;
  /** Argument du périgée (angle du périgée dans le plan, rad), pour dessiner l'ellipse. */
  argPerigee: number;
  periode: number;
  evasion: boolean;
}

export function orbite(x: number, y: number, vx: number, vy: number): Orbite {
  const { mu, R } = TERRE;
  const r = Math.hypot(x, y);
  const v2 = vx * vx + vy * vy;
  const energie = v2 / 2 - mu / r;
  const h = x * vy - y * vx;
  const rv = x * vx + y * vy;
  // Vecteur excentricité.
  const ex = ((v2 - mu / r) * x - rv * vx) / mu;
  const ey = ((v2 - mu / r) * y - rv * vy) / mu;
  const e = Math.hypot(ex, ey);
  const argPerigee = Math.atan2(ey, ex);
  if (energie >= 0) {
    const a = -mu / (2 * energie || 1e-9);
    return { a, e, apogee: Infinity, perigee: (h * h) / mu / (1 + e) - R, versApogee: Infinity, argPerigee, periode: Infinity, evasion: true };
  }
  const a = -mu / (2 * energie);
  const n = Math.sqrt(mu / a ** 3);
  let versApogee = 0;
  if (e > 1e-6) {
    let E = Math.acos(Math.max(-1, Math.min(1, (1 - r / a) / e)));
    if (rv < 0) E = 2 * Math.PI - E;
    const M = E - e * Math.sin(E);
    versApogee = (Math.PI - M) / n;
  }
  return { a, e, apogee: a * (1 + e) - R, perigee: a * (1 - e) - R, versApogee, argPerigee, periode: (2 * Math.PI) / n, evasion: false };
}

// ---------------------------------------------------------------- le vol

export type PhaseVol = "maintien" | "ascension" | "guidage" | "orbite" | "chute" | "termine";
export type Resultat = "" | "orbite" | "suborbital" | "crash" | "explosion" | "clouee" | "evasion" | "abandon";
export interface Evenement {
  t: number;
  texte: string;
  type: "info" | "etape" | "alerte" | "succes" | "echec";
}

export interface Vol {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  masse: number;
  etage: number;
  /** Ergols restants de chaque étage. */
  ergols: number[];
  /** Moteurs en panne, par étage. */
  pannes: number[];
  coiffe: boolean;
  allume: boolean;
  gaz: number;
  phase: PhaseVol;
  resultat: Resultat;
  /** Direction de poussée (unitaire, repère inertiel). */
  dx: number;
  dy: number;
  /** Mesures du dernier pas. */
  altitude: number;
  vitesseAir: number;
  mach: number;
  q: number;
  acceleration: number;
  poussee: number;
  qMax: number;
  maxQAnnonce: boolean;
  altitudeMax: number;
  /** Secondes avant l'allumage de l'étage suivant (après une séparation). */
  pause: number;
  /** Début de la bascule (t), pour l'étaler sur quelques secondes. */
  bascule: number;
  decolle: boolean;
  /** Le dernier étage n'a plus d'ergols (il reste attaché, vide). */
  vide: boolean;
  evenements: Evenement[];
}

/** Vitesse de l'air (qui tourne avec la Terre) au point (x, y). Rotation vers +x en haut du globe. */
const vent = (x: number, y: number) => ({ x: TERRE.omega * y, y: -TERRE.omega * x });

export function nouveauVol(c: Conception): Vol {
  const v0 = vent(0, TERRE.R);
  return {
    t: 0,
    x: 0,
    y: TERRE.R,
    vx: v0.x,
    vy: v0.y,
    masse: bilan(c).masse,
    etage: 0,
    ergols: c.etages.map((e) => e.ergols),
    pannes: c.etages.map(() => 0),
    coiffe: c.coiffe,
    allume: true,
    gaz: 1,
    phase: "maintien",
    resultat: "",
    dx: 0,
    dy: 1,
    altitude: 0,
    vitesseAir: 0,
    mach: 0,
    q: 0,
    acceleration: 0,
    poussee: 0,
    qMax: 0,
    maxQAnnonce: false,
    altitudeMax: 0,
    pause: 0,
    bascule: -1,
    decolle: false,
    vide: false,
    evenements: [{ t: 0, texte: "Allumage des moteurs !", type: "etape" }],
  };
}

const masseCourante = (c: Conception, v: Vol) =>
  c.etages.slice(v.etage).reduce((s, e, i) => s + masseSecheEtage(e) + v.ergols[v.etage + i]!, 0) + c.charge + (v.coiffe ? masseCoiffe(c) : 0);

/** Poussée max (N) et débit (kg/s) de l'étage courant à la pression p, gaz à fond. */
function propulsion(c: Conception, v: Vol, p: number) {
  const e = c.etages[v.etage];
  if (!e || v.vide) return { poussee: 0, debit: 0, m: undefined };
  const m = moteur(e.moteur);
  const actifs = e.nombre - v.pannes[v.etage]!;
  const isp = Math.max(1, m.ispVide - (m.ispVide - m.ispSol) * (p / P0));
  const debit = (m.pousseeVide * actifs) / (m.ispVide * G0);
  return { poussee: debit * isp * G0, debit, m };
}

type Etat4 = [number, number, number, number];
/** Accélération (gravité + poussée + traînée) pour l'état (x, y, vx, vy), masse et poussée fixées sur le pas. */
function derivee(s: Etat4, masse: number, poussee: number, dx: number, dy: number, aire: number): Etat4 {
  const [x, y, vx, vy] = s;
  const r = Math.hypot(x, y);
  const g = -TERRE.mu / (r * r * r);
  let ax = g * x + (poussee * dx) / masse;
  let ay = g * y + (poussee * dy) / masse;
  const h = r - TERRE.R;
  if (h < 150_000) {
    const air = atmosphere(h);
    const w = vent(x, y);
    const rx = vx - w.x;
    const ry = vy - w.y;
    const va = Math.hypot(rx, ry);
    if (va > 0) {
      const f = (0.5 * air.rho * va * va * cd(va / air.son) * aire) / masse;
      ax -= (f * rx) / va;
      ay -= (f * ry) / va;
    }
  }
  return [vx, vy, ax, ay];
}

const ajouter = (v: Vol, texte: string, type: Evenement["type"] = "info") => void v.evenements.push({ t: Math.round(v.t * 10) / 10, texte, type });
const km = (m: number) => `${(m / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} km`;

function terminer(v: Vol, resultat: Resultat, texte: string, type: Evenement["type"]) {
  v.resultat = resultat;
  v.phase = "termine";
  v.allume = false;
  v.poussee = 0;
  ajouter(v, texte, type);
}

/** Le hasard du vol (remplaçable dans les tests). */
export const HASARD = { tirer: Math.random };

/** Avance le vol d'un pas `dt` (≤ PAS conseillé). */
export function pas(c: Conception, v: Vol, dt = PAS): void {
  if (v.phase === "termine") return;
  const r = Math.hypot(v.x, v.y);
  const ux = v.x / r;
  const uy = v.y / r;
  v.altitude = r - TERRE.R;
  const air = atmosphere(v.altitude);
  const w = vent(v.x, v.y);
  const rx = v.vx - w.x;
  const ry = v.vy - w.y;
  v.vitesseAir = Math.hypot(rx, ry);
  v.mach = v.vitesseAir / air.son;
  v.q = 0.5 * air.rho * v.vitesseAir ** 2;
  const orb = orbite(v.x, v.y, v.vx, v.vy);
  const cible = c.plan.altitudeCible;
  const est = { x: uy, y: -ux }; // vers l'est
  const e = c.etages[v.etage];
  const mot = e ? moteur(e.moteur) : undefined;

  // --- Max-Q
  if (v.q > v.qMax) v.qMax = v.q;
  else if (!v.maxQAnnonce && v.decolle && v.qMax > 1_000 && v.q < v.qMax * 0.97) {
    v.maxQAnnonce = true;
    ajouter(v, `Max-Q : ${(v.qMax / 1000).toFixed(1)} kPa. La structure tient.`, "etape");
  }
  if (v.q > qRupture(c)) return terminer(v, "explosion", `Désintégration en vol : pression dynamique de ${(v.q / 1000).toFixed(0)} kPa.`, "echec");

  // --- Coiffe
  if (v.coiffe && v.altitude > ALT_COIFFE) {
    v.coiffe = false;
    ajouter(v, "Largage de la coiffe.", "etape");
  }

  // --- Séparations et allumages
  if (v.pause > 0) {
    v.pause -= dt;
    if (v.pause <= 0 && (v.phase === "ascension" || v.phase === "guidage")) {
      v.allume = true;
      ajouter(v, `Allumage de l'étage ${v.etage + 1} (${mot?.nom}).`, "etape");
    }
  }
  if (e && !v.vide && v.ergols[v.etage]! <= 0) {
    const ancien = v.etage;
    if (v.allume) ajouter(v, ancien === 0 ? "MECO : extinction du premier étage." : `Extinction de l'étage ${ancien + 1}.`, "etape");
    v.allume = false;
    if (ancien < c.etages.length - 1) {
      v.etage++;
      ajouter(v, `Séparation de l'étage ${ancien + 1}.`, "etape");
      v.pause = PAUSE_ETAGE;
    } else {
      v.vide = true;
      ajouter(v, "Plus d'ergols.", "alerte");
    }
  }
  const etageActif = v.vide ? undefined : c.etages[v.etage];
  const moteurActif = etageActif ? moteur(etageActif.moteur) : undefined;
  const solide = moteurActif?.ergols === "solide";

  // --- Guidage
  const vitesse = Math.hypot(v.vx, v.vy);
  const progradeAir = v.vitesseAir > 1 ? { x: rx / v.vitesseAir, y: ry / v.vitesseAir } : { x: ux, y: uy };
  const prograde = { x: v.vx / vitesse, y: v.vy / vitesse };
  let dir = { x: ux, y: uy };
  switch (v.phase) {
    case "maintien":
    case "ascension": {
      if (v.vitesseAir < c.plan.vitesseBascule || !v.decolle) dir = { x: ux, y: uy };
      else {
        if (v.bascule < 0) {
          v.bascule = v.t;
          if (c.plan.angleBascule > 0) ajouter(v, `Bascule de ${c.plan.angleBascule}° vers l'est.`);
        }
        const k = Math.min(1, (v.t - v.bascule) / 6);
        const a = (c.plan.angleBascule * Math.PI) / 180;
        const visee = { x: ux * Math.cos(a) + est.x * Math.sin(a), y: uy * Math.cos(a) + est.y * Math.sin(a) };
        // On bascule, puis on se laisse porter par la trajectoire (gravity turn) dès qu'elle a assez penché.
        const penche = Math.acos(Math.max(-1, Math.min(1, progradeAir.x * ux + progradeAir.y * uy)));
        dir = k < 1 || penche < a ? { x: ux + (visee.x - ux) * k, y: uy + (visee.y - uy) * k } : v.altitude > 60_000 ? prograde : progradeAir;
      }
      if (v.decolle && (v.altitude > 40_000 || (v.etage > 0 && v.altitude > 20_000))) {
        v.phase = "guidage";
        ajouter(v, `Guidage en boucle fermée : cap sur l'orbite de ${km(cible)}.`);
      }
      break;
    }
    case "guidage": {
      // Horizontale dans le sens du mouvement, et assiette qui tient la vitesse verticale voulue.
      const sens = v.vx * est.x + v.vy * est.y >= 0 ? 1 : -1;
      const h = { x: est.x * sens, y: est.y * sens };
      const vh = Math.abs(v.vx * est.x + v.vy * est.y);
      const vr = v.vx * ux + v.vy * uy;
      const gEff = TERRE.mu / (r * r) - (vh * vh) / r;
      // Vitesse verticale qui, sans poussée verticale, arrive pile à l'altitude visée (arc balistique),
      // puis tenue d'altitude. Tant que l'apogée est trop bas, on pousse dans le sens de la trajectoire.
      const dz = cible - v.altitude;
      const vrVoulue = dz > 0 ? Math.sqrt(2 * Math.max(gEff, 0.3) * dz) : Math.max(-40, dz / 30);
      const suivi = vrVoulue > 1 ? -Math.max(gEff, 0) * Math.max(0, Math.min(1, vr / vrVoulue)) : 0;
      const aVoulue = gEff + suivi + (vrVoulue - vr) / 15;
      const A = Math.max(1e-3, propulsion(c, v, air.p).poussee / v.masse);
      const progradeEl = prograde.x * ux + prograde.y * uy;
      const loi = Math.max(-0.4, Math.min(0.95, aVoulue / A));
      const sinus = orb.apogee < cible - 1_000 && vr > 0 ? Math.max(progradeEl, Math.min(0.9, loi)) : loi;
      const cosinus = Math.sqrt(1 - sinus * sinus);
      dir = { x: h.x * cosinus + ux * sinus, y: h.y * cosinus + uy * sinus };
      if (orb.evasion || orb.perigee >= Math.min(cible, orb.apogee) - 5_000) {
        v.allume = false;
        if (orb.perigee > ALT_ORBITE_MIN || orb.evasion) {
          v.phase = "orbite";
          ajouter(v, orb.evasion ? "SECO. Vitesse de libération !" : `SECO. ORBITE ATTEINTE ! ${km(orb.perigee)} × ${km(orb.apogee)}.`, "succes");
        }
      }
      break;
    }
    case "orbite":
    case "chute":
      dir = prograde;
      break;
  }
  const n = Math.hypot(dir.x, dir.y) || 1;
  v.dx = dir.x / n;
  v.dy = dir.y / n;

  // --- Gaz
  const { poussee: pMax, debit: dMax } = propulsion(c, v, air.p);
  let gaz = 1;
  if (moteurActif && !solide) {
    const limite = (c.plan.limiteG * G0 * v.masse) / Math.max(1, pMax);
    gaz = Math.min(1, limite);
    if (v.q > Q_SEUIL && v.decolle) gaz = Math.min(gaz, 1 - (v.q - Q_SEUIL) / 25_000);
    gaz = Math.max(moteurActif.gazMin, gaz);
  }
  // Les poudres brûlent jusqu'au bout, coupure ou pas.
  const brule = v.allume || (solide && v.ergols[v.etage]! > 0 && v.phase !== "maintien" ? true : v.allume);
  if (solide && brule) v.allume = true;
  v.gaz = brule ? gaz : 0;
  let poussee = brule ? pMax * gaz : 0;
  let debit = brule ? dMax * gaz : 0;
  if (poussee > 0) {
    const reste = v.ergols[v.etage]!;
    if (debit * dt > reste) {
      const k = reste / (debit * dt);
      poussee *= k;
      debit *= k;
    }
  }
  v.poussee = poussee;

  // --- Pannes moteur (taux par moteur et par seconde tiré de la fiabilité sur ~150 s)
  if (poussee > 0 && etageActif && moteurActif) {
    const actifs = etageActif.nombre - v.pannes[v.etage]!;
    const taux = -Math.log(moteurActif.fiabilite) / 150;
    if (actifs > 0 && HASARD.tirer() < taux * actifs * dt) {
      v.pannes[v.etage]!++;
      const restants = actifs - 1;
      if (moteurActif.ergols === "solide" || HASARD.tirer() < 0.2) return terminer(v, "explosion", `Anomalie : un ${moteurActif.nom} explose. RUD (désassemblage rapide et non prévu).`, "echec");
      ajouter(v, restants > 0 ? `Panne d'un ${moteurActif.nom} ! On continue sur ${restants} moteur${restants > 1 ? "s" : ""}.` : `Panne du ${moteurActif.nom} ! Plus de poussée.`, "alerte");
    }
  }

  // --- Au sol : maintien, décollage, ou fusée trop lourde
  const masse = masseCourante(c, v);
  v.masse = masse;
  const poids = (TERRE.mu / (r * r)) * masse;
  if (!v.decolle) {
    v.t += dt;
    v.ergols[v.etage] = Math.max(0, v.ergols[v.etage]! - debit * dt);
    if (v.t < MAINTIEN) return;
    if (poussee > poids) {
      v.decolle = true;
      v.phase = "ascension";
      ajouter(v, `Décollage ! Poussée ${(poussee / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} kN, ${(poussee / poids).toFixed(2)} fois le poids.`, "succes");
    } else if (v.t > MAINTIEN + 3) {
      return terminer(v, "clouee", `La fusée reste clouée au sol : poussée/poids = ${(poussee / poids).toFixed(2)}. Il faut plus de poussée (ou moins de masse).`, "echec");
    } else return;
  }

  // --- Intégration RK4
  const aire = Math.PI * ((c.etages[Math.min(v.etage, c.etages.length - 1)]?.diametre ?? 1) / 2) ** 2;
  const s: Etat4 = [v.x, v.y, v.vx, v.vy];
  const f = (st: Etat4) => derivee(st, masse, poussee, v.dx, v.dy, aire);
  const k1 = f(s);
  const k2 = f(s.map((z, i) => z + (k1[i]! * dt) / 2) as Etat4);
  const k3 = f(s.map((z, i) => z + (k2[i]! * dt) / 2) as Etat4);
  const k4 = f(s.map((z, i) => z + k3[i]! * dt) as Etat4);
  const nv = s.map((z, i) => z + ((k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!) * dt) / 6) as Etat4;
  const ag = { x: (nv[2] - v.vx) / dt + (TERRE.mu / (r * r)) * ux, y: (nv[3] - v.vy) / dt + (TERRE.mu / (r * r)) * uy };
  v.acceleration = Math.hypot(ag.x, ag.y) / G0; // ce que ressent l'équipage (sans la gravité)
  [v.x, v.y, v.vx, v.vy] = nv;
  v.t += dt;
  if (poussee > 0 && etageActif) v.ergols[v.etage] = Math.max(0, v.ergols[v.etage]! - debit * dt);
  v.altitudeMax = Math.max(v.altitudeMax, v.altitude);

  if (v.acceleration > G_RUPTURE) return terminer(v, "explosion", `Rupture structurelle : ${v.acceleration.toFixed(1)} g. La charge utile est en crêpe.`, "echec");

  // --- Fin du vol
  const alt = Math.hypot(v.x, v.y) - TERRE.R;
  if (alt < 0) {
    const vitesseImpact = Math.hypot(v.vx - w.x, v.vy - w.y);
    return terminer(
      v,
      v.altitudeMax >= KARMAN ? "suborbital" : "crash",
      v.altitudeMax >= KARMAN
        ? `Retombée à ${Math.round(vitesseImpact)} m/s après un vol suborbital (sommet à ${km(v.altitudeMax)}). L'espace, mais pas l'orbite.`
        : `Impact au sol à ${Math.round(vitesseImpact)} m/s. Sommet à ${(v.altitudeMax / 1000).toFixed(1)} km.`,
      v.altitudeMax >= KARMAN ? "info" : "echec",
    );
  }
  if (v.phase === "orbite" && !v.allume) {
    // On laisse le satellite faire quelques secondes de vol libre, puis on le déploie.
    if (!v.evenements.some((x) => x.texte.startsWith("Satellite déployé"))) {
      const t0 = v.evenements.findLast((x) => x.type === "succes")?.t ?? v.t;
      if (v.t - t0 > 8) {
        const o = orbite(v.x, v.y, v.vx, v.vy);
        terminer(v, "orbite", `Satellite déployé (${c.charge.toLocaleString("fr-FR")} kg) : orbite de ${km(o.perigee)} × ${km(o.apogee)}, période ${Math.round(o.periode / 60)} min.`, "succes");
      }
    }
  }
  if (orb.evasion && alt > 2_000_000) terminer(v, "evasion", "Vitesse de libération dépassée : la fusée quitte la Terre pour toujours. Bon voyage !", "succes");
  if (v.t > 4 * 3600) terminer(v, v.altitudeMax > KARMAN ? "suborbital" : "crash", "Fin de la simulation (4 h de vol).", "info");
  // Plus d'ergols, mais assez de vitesse : c'est une orbite quand même.
  if (!v.allume && v.pause <= 0 && v.vide && v.phase === "guidage" && orb.perigee > ALT_ORBITE_MIN) {
    v.phase = "orbite";
    ajouter(v, `Ergols épuisés… mais en orbite ! ${km(orb.perigee)} × ${km(orb.apogee)}.`, "succes");
  }
  // Plus de moteur, plus d'espoir d'orbite : on regarde tomber.
  if (!v.allume && v.pause <= 0 && v.vide && v.phase !== "orbite" && orb.perigee < ALT_ORBITE_MIN) {
    if (v.phase !== "chute") ajouter(v, `Pas assez de vitesse pour l'orbite (périgée ${km(orb.perigee)}) : retombée.`, "alerte");
    v.phase = "chute";
  }
}

/** Fait voler jusqu'à la fin (ou `tMax`) : pour les tests et le bilan. */
export function simuler(c: Conception, tMax = 4 * 3600): Vol {
  const v = nouveauVol(c);
  while (v.phase !== "termine" && v.t < tMax) pas(c, v);
  return v;
}

/** Coordonnées « carte » : distance au sol parcourue vers l'est (m) depuis le pas de tir (qui tourne aussi). */
export function distanceSol(v: Vol): number {
  const angle = Math.atan2(v.x, v.y) - TERRE.omega * v.t;
  return angle * TERRE.R;
}

/** Destruction volontaire (sauvegarde en vol) : la fusée est détruite, le vol s'arrête. */
export function abandonner(v: Vol): void {
  if (v.phase === "termine") return;
  terminer(v, "abandon", "Sauvegarde déclenchée : la fusée est détruite par le responsable de vol.", "echec");
}
