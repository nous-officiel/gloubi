/**
 * Les bestioles de l'Île Sauvage : qui elles sont, où elles vivent, comment elles fuient et ce
 * qu'elles savent faire une fois capturées. Données et règles pures, partagées par server.ts
 * (le troupeau, les captures, les pouvoirs) et client.ts (les fiches du bestiaire).
 *
 * Ton idée de bestiole ? Ajoute une entrée à ESPECES (et son allure dans modeles.ts) : elle
 * apparaît sur l'île, entre au bestiaire et compte pour l'objectif de collection.
 */

export type Rarete = "commune" | "peu commune" | "rare";

/** Ce que le serveur sait d'un endroit de l'île pour décider qui peut y vivre. */
export interface Endroit {
  /** Hauteur du sol au-dessus de la mer (m). */
  h: number;
  /** Densité de forêt (> 0.05 : des arbres). */
  foret: number;
  /** Distance (m) au lieu habité le plus proche (village, ferme, port…). */
  lieu: number;
  nuit: boolean;
}

export interface Espece {
  cle: string;
  nom: string;
  /** Pour écrire « une Bondouille », « un Pelotin ». */
  genre: "f" | "m";
  /** Une phrase pour le bestiaire. */
  description: string;
  rarete: Rarete;
  /** Combien vivent sur l'île en même temps. */
  population: number;
  /** Où elle vit, en mots (bestiaire, PNJ). */
  habitat: string;
  vit(e: Endroit): boolean;
  /** Vitesse en flânant et en fuyant (m/s ; le joueur court à 5). */
  flane: number;
  fuite: number;
  /** Distance (m) à laquelle un joueur la fait fuir. */
  mefiance: number;
  /** Secondes de fuite avant d'être essoufflée, puis secondes à reprendre son souffle. */
  souffle: number;
  repos: number;
  /** Chance de capture quand elle fuit (essoufflée, endormie ou tranquille : toujours). */
  chance: number;
  /** Hauteur à laquelle elle flotte au-dessus du sol (m) ; 0 = elle marche. */
  vol: number;
  /** Taille (m), pour le rendu et la portée de capture. */
  taille: number;
  /** Teinte principale (bestiaire, éclats). */
  couleur: string;
  pouvoir: { nom: string; texte: string; recharge: number };
}

export const ESPECES: readonly Espece[] = [
  {
    cle: "bondouille",
    genre: "f",
    nom: "Bondouille",
    description: "Une boule verte montée sur deux pieds immenses. Elle ne marche pas : elle rebondit, partout, tout le temps.",
    rarete: "commune",
    population: 7,
    habitat: "Les prairies basses, près de la côte.",
    vit: (e) => e.h > 2 && e.h < 22 && e.foret < 0.05,
    flane: 1.2,
    fuite: 5.6,
    mefiance: 7,
    souffle: 3,
    repos: 3,
    chance: 0.35,
    vol: 0,
    taille: 0.7,
    couleur: "#6cc84a",
    pouvoir: { nom: "Bond", texte: "Te propulse très haut, tout droit.", recharge: 6 },
  },
  {
    cle: "pelotin",
    genre: "m",
    nom: "Pelotin",
    description: "Une pelote de duvet rose qui ronronne quand on la serre. Personne n'a jamais vu ses pattes.",
    rarete: "commune",
    population: 6,
    habitat: "Sous les arbres, dans les forêts.",
    vit: (e) => e.foret > 0.08 && e.h > 4 && e.h < 50,
    flane: 0.9,
    fuite: 5.2,
    mefiance: 6,
    souffle: 2.5,
    repos: 3.5,
    chance: 0.4,
    vol: 0,
    taille: 0.65,
    couleur: "#ff9ccf",
    pouvoir: { nom: "Câlin", texte: "Soigne 30 pv, à toi et à tous ceux qui sont à moins de 7 m.", recharge: 20 },
  },
  {
    cle: "flaquette",
    genre: "f",
    nom: "Flaquette",
    description: "Une goutte d'eau de mer qui a décidé de vivre sa vie. Elle tremble, éclabousse, et sent un peu l'algue.",
    rarete: "commune",
    population: 5,
    habitat: "Les plages, au ras de l'eau.",
    vit: (e) => e.h > 0.3 && e.h < 4.5,
    flane: 0.8,
    fuite: 5.3,
    mefiance: 6,
    souffle: 3,
    repos: 3,
    chance: 0.35,
    vol: 0,
    taille: 0.6,
    couleur: "#4fb6ff",
    pouvoir: { nom: "Éclaboussure", texte: "Une vague autour de toi : tout ce qui est à moins de 8 m s'envole.", recharge: 10 },
  },
  {
    cle: "galetou",
    genre: "m",
    nom: "Galetou",
    description: "Un caillou avec des pattes. Quand on l'approche, il se roule en boule et fait semblant d'être un caillou sans pattes.",
    rarete: "peu commune",
    population: 4,
    habitat: "La montagne, au nord-est, entre les rochers.",
    vit: (e) => e.h > 26,
    flane: 0.6,
    // Il ne fuit pas : il se roule en boule sur place (dur à attraper), puis se déroule un instant.
    fuite: 0,
    mefiance: 5,
    souffle: 4,
    repos: 2,
    chance: 0.15,
    vol: 0,
    taille: 0.75,
    couleur: "#9a9488",
    pouvoir: { nom: "Carapace", texte: "Pendant 6 s, tu ne prends qu'un cinquième des dégâts.", recharge: 25 },
  },
  {
    cle: "clignotte",
    genre: "f",
    nom: "Clignotte",
    description: "Une renarde orange aux oreilles plus grandes qu'elle. Elle disparaît d'un clin d'œil et réapparaît un peu plus loin.",
    rarete: "peu commune",
    population: 4,
    habitat: "Autour des villages, des fermes et des cabanes.",
    vit: (e) => e.lieu < 45 && e.h > 2,
    flane: 1.4,
    fuite: 4.8,
    mefiance: 8,
    souffle: 4,
    repos: 2.5,
    chance: 0.25,
    vol: 0,
    taille: 0.7,
    couleur: "#ff8a3d",
    pouvoir: { nom: "Clin d'œil", texte: "Te fait apparaître 12 m plus loin, devant toi.", recharge: 12 },
  },
  {
    cle: "lucioline",
    genre: "f",
    nom: "Lucioline",
    description: "Un papillon de nuit au ventre lumineux. Le jour, elle dort on ne sait où ; la nuit, elle danse au-dessus de l'herbe.",
    rarete: "peu commune",
    population: 5,
    habitat: "Partout sur l'île, mais seulement la nuit.",
    vit: (e) => e.nuit && e.h > 2 && e.h < 45,
    flane: 1.6,
    fuite: 5.4,
    mefiance: 6,
    souffle: 3,
    repos: 3,
    chance: 0.3,
    vol: 1.3,
    taille: 0.55,
    couleur: "#ffe36b",
    pouvoir: { nom: "Éclat", texte: "Pendant 15 s, toutes les bestioles à moins de 150 m brillent à travers tout.", recharge: 30 },
  },
  {
    cle: "zephyrin",
    genre: "m",
    nom: "Zéphyrin",
    description: "Un petit nuage têtu qui tourne sur lui-même. Il habite les sommets et file avec le vent.",
    rarete: "rare",
    population: 2,
    habitat: "Tout en haut des montagnes.",
    vit: (e) => e.h > 42,
    flane: 1.5,
    fuite: 6.5,
    mefiance: 9,
    souffle: 4,
    repos: 2.5,
    chance: 0.2,
    vol: 1.6,
    taille: 0.8,
    couleur: "#e9f6ff",
    pouvoir: { nom: "Rafale", texte: "Le vent te jette en avant, loin.", recharge: 8 },
  },
  {
    cle: "ronflaon",
    genre: "m",
    nom: "Ronflaon",
    description: "Énorme, mauve, endormi. Il ne fuit jamais : il est bien trop lourd pour être soulevé par une seule personne.",
    rarete: "rare",
    population: 1,
    habitat: "Quelque part dans l'herbe. On l'entend ronfler de loin.",
    vit: (e) => e.h > 5 && e.h < 30 && e.lieu > 30,
    flane: 0,
    fuite: 0,
    mefiance: 0,
    souffle: 0,
    repos: 0,
    // Seul : une chance sur 10 ; à deux (un autre joueur à moins de 6 m), à coup sûr.
    chance: 0.1,
    vol: 0,
    taille: 2.4,
    couleur: "#9b7fd9",
    pouvoir: { nom: "Berceuse", texte: "Toutes les bestioles à moins de 25 m s'endorment 15 s : elles se capturent à coup sûr.", recharge: 40 },
  },
];

export const PAR_CLE = new Map(ESPECES.map((e) => [e.cle, e]));

/** « une Bondouille », « un Pelotin ». */
export const unOuUne = (e: Espece) => `${e.genre === "f" ? "une" : "un"} ${e.nom}`;

/** États d'une bestiole (composant `bestiole`, champ `etat`). */
export const FLANE = 0;
export const FUIT = 1;
export const ESSOUFFLEE = 2;
export const DORT = 3;

/** Portée de capture (m), au-delà de la taille de la bestiole. */
export const PORTEE = 2.4;
/** Secondes entre deux lancers de bulle d'un même joueur. */
export const ENTRE_LANCERS = 0.8;
/** Distance (m) à laquelle un second joueur aide à soulever le Ronflaon. */
export const AIDE = 6;

/** Chance de capturer une bestiole de l'espèce `e` dans l'état `etat`, avec `aides` autres joueurs tout près. */
export function chanceDeCapture(e: Espece, etat: number, aides: number): number {
  if (e.cle === "ronflaon") return aides > 0 ? 1 : e.chance;
  if (etat === FUIT) return e.chance;
  return 1;
}

/** Cible de l'objectif « capturer des bestioles » selon le prestige. */
export const cibleCaptures = (prestige: number) => 12 + 8 * prestige;

// --- Le jour et la nuit, comme le ciel (plugins/ciel/client.ts : 80 % de jour, 20 % de nuit) ---
const JOURNEE_MS = 20 * 60 * 1000;
const PART_JOUR = 0.8;
const LEVER = 0.233;
const COUCHER = 0.767;
/** Heure du jour (0..1, 0.5 = midi), la même formule que le ciel. */
export const heureDuJour = (now = Date.now()) => {
  const t = (now % JOURNEE_MS) / JOURNEE_MS;
  const heure = t < PART_JOUR ? LEVER + (t / PART_JOUR) * (COUCHER - LEVER) : COUCHER + ((t - PART_JOUR) / (1 - PART_JOUR)) * (1 - COUCHER + LEVER);
  return heure % 1;
};
/** Le soleil est-il couché (ou presque) au-dessus de l'île ? Même course du soleil que le ciel. */
export function estNuit(now = Date.now()): boolean {
  const a = (heureDuJour(now) - 0.25) * Math.PI * 2;
  return Math.sin(a) * 0.9 + 0.18 < 0.05;
}

// --- Collections ---------------------------------------------------------------------------------

/** Une collection : combien de chaque espèce. */
export type Collection = Record<string, number>;

/** "bondouille:3,pelotin:1" (composant `dresseur`) <-> objet. */
export const versTexte = (c: Collection) =>
  ESPECES.filter((e) => (c[e.cle] ?? 0) > 0)
    .map((e) => `${e.cle}:${c[e.cle]}`)
    .join(",");
export function depuisTexte(t: string): Collection {
  const c: Collection = {};
  for (const morceau of t.split(",")) {
    const [cle, n] = morceau.split(":");
    if (cle && PAR_CLE.has(cle) && Number(n) > 0) c[cle] = Math.floor(Number(n));
  }
  return c;
}

/** Relit une collection sauvegardée, en ne gardant que des espèces connues et des nombres sains. */
export function relireCollection(brut: unknown): Collection {
  const c: Collection = {};
  if (!brut || typeof brut !== "object") return c;
  for (const [cle, n] of Object.entries(brut as Record<string, unknown>)) {
    if (PAR_CLE.has(cle) && typeof n === "number" && Number.isFinite(n) && n > 0) c[cle] = Math.floor(n);
  }
  return c;
}
