/**
 * Les bestioles de l'Île Sauvage : qui elles sont, où elles vivent, comment elles fuient et ce
 * qu'elles savent faire une fois capturées. Données et règles pures, partagées par server.ts
 * (le troupeau, les captures, les pouvoirs) et client.ts (les fiches du bestiaire).
 *
 * Ton idée de bestiole ? Ajoute une entrée à ESPECES (et son allure dans modeles.ts) : elle
 * apparaît sur l'île, entre au bestiaire et compte pour l'objectif de collection.
 */

export type Rarete = "commune" | "peu commune" | "rare";

/**
 * Les quatre familles : ce à quoi sert le pouvoir d'une bestiole. Chacune a sa couleur (roue,
 * bestiaire). La meute : deux joueurs dont les compagnons sont de familles différentes, à moins
 * de `MEUTE_M` mètres l'un de l'autre, rechargent leurs pouvoirs plus vite.
 */
export type Famille = "elan" | "ruse" | "garde" | "croc";
export const FAMILLES: Record<Famille, { nom: string; couleur: string; role: string }> = {
  elan: { nom: "Élan", couleur: "#46d3c0", role: "se déplacer" },
  ruse: { nom: "Ruse", couleur: "#b48cff", role: "capturer" },
  garde: { nom: "Garde", couleur: "#ffb347", role: "protéger" },
  croc: { nom: "Croc", couleur: "#ff5a52", role: "attaquer" },
};

/** Ce que le serveur sait d'un endroit de l'île pour décider qui peut y vivre. */
export interface Endroit {
  /** Hauteur du sol au-dessus de la mer (m). */
  h: number;
  /** Densité de forêt (> 0.05 : des arbres). */
  foret: number;
  /** Distance (m) au lieu habité le plus proche (village, ferme, port…). */
  lieu: number;
  /** Distance (m) au Camp des Crêtes. */
  camp: number;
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
  /** Chance de capture quand elle fuit (les autres états : lancer.ts). */
  chance: number;
  /** Hauteur à laquelle elle flotte au-dessus du sol (m) ; 0 = elle marche. */
  vol: number;
  /** Taille (m), pour le rendu et la portée de capture. */
  taille: number;
  /** Teinte principale (bestiaire, éclats). */
  couleur: string;
  pouvoir: { nom: string; texte: string; recharge: number };
  famille: Famille;
  /** Ce qu'elle t'apporte tant qu'elle t'accompagne, sans rien faire. */
  passif: { nom: string; texte: string };
  /** Ce que gagne son pouvoir au troisième niveau de lien (★★★). */
  etoile3: string;
  /** La forme évoluée (sa clé), pour une espèce qui peut évoluer. */
  evolution?: string;
  /** Une forme évoluée : la clé de l'espèce dont elle vient. Elle ne vit pas à l'état sauvage. */
  de?: string;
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
    famille: "elan",
    passif: { nom: "Ressort", texte: "Tu sautes plus haut." },
    etoile3: "Un bond 40 % plus haut.",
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
    famille: "garde",
    passif: { nom: "Douceur", texte: "Sans blessure depuis 8 s, tu regagnes 1 pv toutes les 2 s." },
    etoile3: "Soigne 42 pv, jusqu'à 10 m.",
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
    pouvoir: { nom: "Éclaboussure", texte: "Une vague autour de toi : tout ce qui est à moins de 8 m s'envole, et les bestioles sont trempées 8 s (deux fois plus lentes, +15 points de capture).", recharge: 10 },
    famille: "ruse",
    passif: { nom: "Ondine", texte: "Tu ne te noies plus." },
    etoile3: "Une vague de 11 m.",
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
    famille: "garde",
    passif: { nom: "Cuir épais", texte: "Tu prends 10 % de dégâts en moins." },
    etoile3: "Une carapace de 8,5 s.",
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
    famille: "elan",
    passif: { nom: "Pattes légères", texte: "Tu cours 10 % plus vite." },
    etoile3: "Un clin d'œil de 16 m.",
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
    famille: "ruse",
    passif: { nom: "Veilleuse", texte: "La nuit, tu vois le nom des bestioles à moins de 40 m." },
    etoile3: "Un éclat de 21 s.",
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
    pouvoir: { nom: "Bourrasque", texte: "Le vent te jette en avant, loin.", recharge: 8 },
    famille: "elan",
    passif: { nom: "Plume", texte: "Les chutes ne te font plus mal." },
    etoile3: "Une bourrasque 40 % plus forte.",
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
    // Seul : une chance sur 10 ; une bulle le retient quelques secondes, et une seconde bulle
    // lancée par un autre joueur le soulève à coup sûr (server.ts).
    chance: 0.1,
    vol: 0,
    taille: 2.4,
    couleur: "#9b7fd9",
    pouvoir: { nom: "Berceuse", texte: "Toutes les bestioles à moins de 25 m s'endorment 15 s : une bulle bien placée les prend à coup sûr.", recharge: 40 },
    famille: "ruse",
    passif: { nom: "Bâillement", texte: "Les bestioles te remarquent 30 % moins tôt." },
    etoile3: "Une berceuse jusqu'à 35 m.",
  },
  {
    cle: "canigun",
    genre: "m",
    nom: "Canigun",
    description: "Un dobermann qui a trouvé une mitraillette et ne l'a plus jamais lâchée. Il garde son coin : il gronde d'abord, il tire ensuite.",
    rarete: "rare",
    population: 2,
    habitat: "Le Camp des Crêtes, qu'il garde jour et nuit.",
    vit: (e) => e.camp < 32 && e.h > 2,
    flane: 1.3,
    // Il ne fuit pas : il charge (vitesse de poursuite), tire une rafale, puis recharge (server.ts).
    fuite: 3.4,
    mefiance: 18,
    souffle: 0,
    // Le temps de recharger son arme : le moment de le mettre en bulle.
    repos: 2.6,
    chance: 0.2,
    vol: 0,
    taille: 0.9,
    couleur: "#c8743c",
    pouvoir: { nom: "Rafale", texte: "Ton chien tire 8 balles là où tu vises (7 dégâts chacune) ; une bestiole touchée est sonnée 3 s.", recharge: 14 },
    famille: "croc",
    passif: { nom: "Flair", texte: "Il gronde et se tourne vers le premier joueur qui approche à moins de 20 m." },
    etoile3: "11 balles au lieu de 8.",
    evolution: "caminigun",
  },
  {
    cle: "caminigun",
    genre: "m",
    nom: "Caminigun",
    description: "Le Canigun a grandi, et son arme aussi. Il lui faut un instant pour lancer ses canons ; après, plus rien ne l'arrête.",
    rarete: "rare",
    population: 0,
    habitat: "Nulle part à l'état sauvage : c'est un Canigun ★★★ qui évolue.",
    vit: () => false,
    flane: 1.1,
    fuite: 3,
    mefiance: 18,
    souffle: 0,
    repos: 2.6,
    chance: 0.2,
    vol: 0,
    taille: 1.1,
    couleur: "#8f98a3",
    pouvoir: {
      nom: "Barrage",
      texte: "Les canons s'emballent, puis 3 s de tir continu qui suit ta visée (4 dégâts par balle, 14 balles par seconde) ; il repousse ce qu'il touche et sonne les bestioles.",
      recharge: 30,
    },
    famille: "croc",
    passif: { nom: "Flair", texte: "Il gronde et se tourne vers le premier joueur qui approche à moins de 20 m." },
    etoile3: "4,2 s de tir au lieu de 3.",
    de: "canigun",
  },
  {
    cle: "limacon",
    genre: "m",
    nom: "Limaçon",
    description: "Une limace en casque de chantier et gilet orange. Il ne fuit jamais : il monte un mur. Sa bave tient mieux que du ciment.",
    rarete: "peu commune",
    population: 3,
    habitat: "Au pied des murs : villages, ferme, port, cabanes. Suis sa traînée de bave.",
    vit: (e) => e.lieu < 55 && e.h > 2 && e.h < 40,
    flane: 0.35,
    // Il ne fuit pas : il maçonne un muret entre lui et toi, puis se tasse derrière (server.ts).
    fuite: 0,
    mefiance: 9,
    souffle: 0,
    // Le temps de monter son muret : le moment de le mettre en bulle.
    repos: 1.3,
    // Tassé derrière son muret : encore faut-il que la bulle passe.
    chance: 0.45,
    vol: 0,
    taille: 0.75,
    couleur: "#f2a11c",
    pouvoir: {
      nom: "Parpaing",
      texte: "Maintiens F pour viser, relâche : il monte un mur de parpaings (3,2 m de large, 1,9 m de haut, 300 pv, 20 s) qui arrête joueurs, tirs et bulles. Deux murs à la fois.",
      recharge: 14,
    },
    famille: "garde",
    passif: { nom: "Bien campé", texte: "Ni vague ni rafale ne te bouscule ; à moins de 4 m d'un de tes murs, tu prends 15 % de dégâts en moins." },
    etoile3: "Un mur de 4,2 m, avec une meurtrière pour tirer à travers.",
    evolution: "colimacon",
  },
  {
    cle: "colimacon",
    genre: "m",
    nom: "Colimaçon",
    description: "Le Limaçon a grandi, et son casque aussi : il vit dedans. Chef de chantier, il ne monte plus un mur, mais un bastion.",
    rarete: "peu commune",
    population: 0,
    habitat: "Nulle part à l'état sauvage : c'est un Limaçon ★★★ qui évolue.",
    vit: () => false,
    flane: 0.3,
    fuite: 0,
    mefiance: 9,
    souffle: 0,
    repos: 1.3,
    chance: 0.45,
    vol: 0,
    taille: 1.15,
    couleur: "#f7c62a",
    pouvoir: {
      nom: "Bastion",
      texte: "Maintiens F pour viser, relâche : trois pans de mur en arc autour du point visé (250 pv chacun, 20 s), celui du milieu percé d'une meurtrière. Deux bastions à la fois.",
      recharge: 22,
    },
    famille: "garde",
    passif: { nom: "Bien campé", texte: "Ni vague ni rafale ne te bouscule ; à moins de 4 m d'un de tes murs, tu prends 15 % de dégâts en moins." },
    etoile3: "Le pan du milieu a sa meurtrière.",
    de: "limacon",
  },
];

export const PAR_CLE = new Map(ESPECES.map((e) => [e.cle, e]));
/** Les espèces qui vivent sur l'île (sans les formes évoluées) : le bestiaire à remplir, la roue. */
export const SAUVAGES: readonly Espece[] = ESPECES.filter((e) => !e.de);
/** La lignée d'une espèce : l'espèce sauvage dont elle vient (elle-même, si elle n'a pas évolué). */
export const lignee = (cle: string) => PAR_CLE.get(cle)?.de ?? cle;
/** La forme la plus évoluée d'une lignée que possède une collection (ou undefined). */
export function formeDe(base: Espece, c: Collection): Espece | undefined {
  const evoluee = base.evolution ? PAR_CLE.get(base.evolution) : undefined;
  if (evoluee && (c[evoluee.cle] ?? 0) > 0) return evoluee;
  return (c[base.cle] ?? 0) > 0 ? base : undefined;
}

/** « une Bondouille », « un Pelotin ». */
export const unOuUne = (e: Espece) => `${e.genre === "f" ? "une" : "un"} ${e.nom}`;

/** États d'une bestiole (composant `bestiole`, champ `etat`). */
export const FLANE = 0;
export const FUIT = 1;
export const ESSOUFFLEE = 2;
export const DORT = 3;
/** Prise dans une bulle qui se secoue : elle ne bouge plus, le verdict tombe dans un instant. */
export const ENBULLE = 4;
/** Le Canigun t'a vu : campé, il gronde (et te charge si tu es loin). */
export const GRONDE = 5;
/** Le Canigun tire sa rafale. */
export const TIRE = 6;
/** Sonnée par une balle (le pouvoir du Canigun) : elle titube sur place. */
export const SONNEE = 7;
/** Le Limaçon monte son muret : occupé, il ne voit plus rien. */
export const MACONNE = 8;

// --- Le lien : ce qu'on gagne à garder une lignée près de soi -------------------------------------
/** Points de lien : par capture d'une bestiole de la lignée, et par pouvoir utilisé. */
export const LIEN_CAPTURE = 10;
export const LIEN_POUVOIR = 1;
/** Points pour le deuxième et le troisième niveau (le premier : l'avoir capturée). */
export const PALIERS = [20, 50] as const;
/** Le niveau de lien (0 = pas encore capturée, puis 1 à 3 étoiles). */
export function niveauLien(points: number, possede: boolean): number {
  if (!possede) return 0;
  return points >= PALIERS[1] ? 3 : points >= PALIERS[0] ? 2 : 1;
}
/** Où on en est du niveau en cours : de quoi dessiner une barre (0 à 1), et le prochain palier. */
export function progresLien(points: number): { k: number; prochain: number | undefined } {
  if (points >= PALIERS[1]) return { k: 1, prochain: undefined };
  const de = points >= PALIERS[0] ? PALIERS[0] : 0;
  const a = points >= PALIERS[0] ? PALIERS[1] : PALIERS[0];
  return { k: (points - de) / (a - de), prochain: a };
}
/** La meute : à cette distance (m), deux compagnons de familles différentes s'entraident. */
export const MEUTE_M = 15;
/** La recharge réelle d'un pouvoir (s) : ★★ la raccourcit de 20 %, la meute aussi. */
export const rechargeDe = (e: Espece, niveau: number, meute: boolean) => e.pouvoir.recharge * (niveau >= 2 ? 0.8 : 1) * (meute ? 0.8 : 1);
/** ★★★ : le pouvoir est 40 % plus fort (portée, durée, force, nombre de balles…). */
export const forceDe = (niveau: number) => (niveau >= 3 ? 1.4 : 1);
/** Une bestiole peut évoluer : sa lignée à ★★★, et au moins un exemplaire de la forme de base. */
export const peutEvoluer = (e: Espece, niveau: number, n: number) => !!e.evolution && niveau >= 3 && n > 0;

/** Les liens d'un joueur : points par lignée. "canigun:34,bondouille:12" (composant `dresseur`) <-> objet. */
export type Liens = Record<string, number>;
export const liensVersTexte = (l: Liens) =>
  SAUVAGES.filter((e) => (l[e.cle] ?? 0) > 0)
    .map((e) => `${e.cle}:${l[e.cle]}`)
    .join(",");
export function relireLiens(brut: unknown): Liens {
  const l: Liens = {};
  if (!brut || typeof brut !== "object") return l;
  for (const [cle, n] of Object.entries(brut as Record<string, unknown>)) {
    if (PAR_CLE.has(cle) && !PAR_CLE.get(cle)!.de && typeof n === "number" && Number.isFinite(n) && n > 0) l[cle] = Math.floor(n);
  }
  return l;
}

// --- L'équipe : les trois lignées qu'on porte sur soi (la roue), les autres attendent à l'enclos ----
/** Combien de lignées un joueur porte sur lui. */
export const EQUIPE_MAX = 3;
/** "limacon,canigun" (composant `dresseur`) <-> liste de lignées. */
export const equipeVersTexte = (e: readonly string[]) => e.join(",");
export const equipeDepuisTexte = (t: string) => (t ? t.split(",").filter((c) => PAR_CLE.has(c) && !PAR_CLE.get(c)!.de) : []);
/** Les lignées qu'une collection possède (forme de base ou évoluée), dans l'ordre du bestiaire. */
export const ligneesDe = (c: Collection) => SAUVAGES.filter((e) => !!formeDe(e, c)).map((e) => e.cle);
/**
 * Une équipe saine : des lignées qu'on possède, sans doublon, trois au plus. Sert à relire une
 * sauvegarde comme à juger ce qu'envoie un client.
 */
export function assainirEquipe(brut: unknown, c: Collection): string[] {
  const out: string[] = [];
  if (!Array.isArray(brut)) return out;
  for (const cle of brut) {
    if (typeof cle !== "string" || out.includes(cle) || out.length >= EQUIPE_MAX) continue;
    const e = PAR_CLE.get(cle);
    if (e && !e.de && formeDe(e, c)) out.push(cle);
  }
  return out;
}
/**
 * L'équipe d'un joueur qui n'en avait pas encore (avant la limite) : celle qui l'accompagne
 * d'abord, puis ses liens les plus forts.
 */
export function equipeParDefaut(c: Collection, liens: Liens, actif: string): string[] {
  const possedees = ligneesDe(c);
  const tri = [...possedees].sort((a, b) => (liens[b] ?? 0) - (liens[a] ?? 0));
  const premier = actif ? lignee(actif) : "";
  return assainirEquipe(premier ? [premier, ...tri] : tri, c);
}
/** La réserve : les lignées possédées qui ne sont pas dans l'équipe (elles attendent à l'enclos). */
export const reserveDe = (c: Collection, equipe: readonly string[]) => ligneesDe(c).filter((cle) => !equipe.includes(cle));

/** Cible de l'objectif « capturer des bestioles » selon le prestige. */
export const cibleCaptures = (prestige: number) => 12 + 8 * prestige;

// --- Le jour et la nuit : ceux du ciel (plugins/ciel/heure.ts : 80 % de jour, 20 % de nuit) ---
// `estNuit(t)` prend l'instant du ciel (`instant(horloge)`) : la lune abattue avance l'horloge.
export { estNuit, heureDuJour } from "../ciel/heure.js";

// --- Collections ---------------------------------------------------------------------------------

/** Une collection : combien de chaque espèce. */
export type Collection = Record<string, number>;

/** "bondouille:3,pelotin:1" (composant `dresseur`) <-> objet. */
export const versTexte = (c: Collection) =>
  ESPECES.filter((e) => (c[e.cle] ?? 0) > 0)
    .map((e) => `${e.cle}:${c[e.cle]}`)
    .join(",");
export function depuisTexte(t: string): Collection {
  // (Sert aussi aux liens : même format.)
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
