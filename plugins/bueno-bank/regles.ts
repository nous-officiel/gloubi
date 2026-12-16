/**
 * La Bueno Bank : les règles (prix, repas, prêts) et le plan du bâtiment. Partagé par server.ts et
 * client.ts ; fonctions pures, testables sans serveur.
 *
 * Les bueno dollars (B$) se comptent en centimes de B$ (entiers) : un Mini Twix coûte 40, un Bueno 100.
 * Ils s'achètent avec des euros, ceux de la banque de l'entreprise (compte 512 de GloubiCompta) :
 * 1 B$ = 1 €. Les gloubis n'entrent pas en jeu ici (eux deviennent des gloubi coins, plugin idle).
 */

/** Les snacks du coffre-fort, aux prix de la vraie Bueno Bank (en centimes de B$). */
export const SNACKS = [
  { cle: "bueno", nom: "Bueno", prix: 100, emoji: "🍫", couleur: "#f4a23c" },
  { cle: "delice", nom: "Délice", prix: 60, emoji: "🍪", couleur: "#c98b4a" },
  { cle: "crepe", nom: "Crêpe Wahou", prix: 50, emoji: "🥞", couleur: "#f2c46d" },
  { cle: "pistaches", nom: "Pistaches 125 g", prix: 270, emoji: "🥜", couleur: "#9bbf5a" },
  { cle: "brownie", nom: "Brownie individuel", prix: 50, emoji: "🟫", couleur: "#5b3a24" },
  { cle: "kitkat", nom: "KitKat", prix: 60, emoji: "🍫", couleur: "#d62828" },
  { cle: "lion", nom: "Lion", prix: 60, emoji: "🦁", couleur: "#e8a33d" },
  { cle: "petit-ecolier", nom: "Petit Écolier pocket", prix: 40, emoji: "🍪", couleur: "#e9d3a6" },
  { cle: "country", nom: "Country", prix: 60, emoji: "🌾", couleur: "#d9b25f" },
  { cle: "prince", nom: "Prince pocket", prix: 40, emoji: "👑", couleur: "#3a5fae" },
  { cle: "mini-twix", nom: "Mini Twix", prix: 40, emoji: "🍫", couleur: "#c9a227" },
  { cle: "nature-valley", nom: "Barre Nature Valley oats & honey", prix: 60, emoji: "🌿", couleur: "#2e7d32" },
  { cle: "knoppers", nom: "Knoppers NutBar", prix: 80, emoji: "🥜", couleur: "#2c5aa0" },
  { cle: "wasabi", nom: "Cacahuètes au wasabi", prix: 290, emoji: "🟢", couleur: "#7ab648" },
  { cle: "twix", nom: "Twix", prix: 60, emoji: "🍫", couleur: "#c9a227" },
  { cle: "sriracha", nom: "Cacahuètes au sriracha", prix: 290, emoji: "🌶️", couleur: "#d62828" },
  { cle: "snickers", nom: "Snickers", prix: 70, emoji: "🥜", couleur: "#6b3e1f" },
] as const;
export type CleSnack = (typeof SNACKS)[number]["cle"];
export const snack = (cle: string) => SNACKS.find((s) => s.cle === cle);

export const REGLES = {
  /** Paquets de bueno dollars au guichet, payés en euros (1 B$ = 1 €). */
  paquets: [1, 5, 10],
  /** Un repas payé au banquier : son prix en € (pris à la banque), ce qu'il rapporte (centimes de B$), et sa digestion. */
  repas: { euros: 5, gain: 700, attenteMs: 30 * 60_000 },
  /** Montants de prêt (en B$), et chèques en cours au plus par joueur. */
  prets: [10, 50, 100],
  chequesMax: 3,
  /** Le coffre : stock de chaque snack quand il est plein. */
  stockMax: 10,
  // Plus de réassort automatique : le coffre se vide, et quelqu'un doit payer le réassort (en €).
};

/** Ce que la banque sait d'un joueur (rangé sous son compte). */
export interface CompteBueno {
  /** Bueno dollars, en centimes de B$. */
  centimes: number;
  /** Snacks dans le sac : clé -> nombre. */
  sac: Record<string, number>;
  /** Chèques de -X B$ reçus avec un prêt (`dollars` = X, en B$ entiers). */
  cheques: Array<{ n: number; dollars: number }>;
  /** Dernier repas payé au banquier (ms). */
  repasA: number;
  /** Snacks mangés en tout. */
  manges: number;
  /** Snacks perdus du banquier, ramassés dans le monde et pas encore rendus : clé -> nombre. */
  perdus: Record<string, number>;
  /** Snacks perdus rendus au banquier, en tout. */
  rendus: number;
}

/** Cours moyen du gloubi quand les chèques étaient en gloubis (pour relire les vieux chèques). */
const ANCIEN_COURS = 550;

export const compteNeuf = (): CompteBueno => ({ centimes: 0, sac: {}, cheques: [], repasA: 0, manges: 0, perdus: {}, rendus: 0 });

export function lireCompte(brut: unknown): CompteBueno {
  const c = compteNeuf();
  if (!brut || typeof brut !== "object") return c;
  const r = brut as Partial<CompteBueno>;
  const entier = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  c.centimes = entier(r.centimes);
  c.repasA = entier(r.repasA);
  c.manges = entier(r.manges);
  c.rendus = entier(r.rendus);
  if (r.sac && typeof r.sac === "object") for (const [k, v] of Object.entries(r.sac)) if (snack(k) && entier(v) > 0) c.sac[k] = entier(v);
  if (r.perdus && typeof r.perdus === "object") for (const [k, v] of Object.entries(r.perdus)) if (snack(k) && entier(v) > 0) c.perdus[k] = entier(v);
  if (Array.isArray(r.cheques)) {
    for (const ch of r.cheques as Array<{ n?: unknown; dollars?: unknown; montant?: unknown }>) {
      if (!ch) continue;
      // Les premiers chèques étaient en gloubis (`montant`) : convertis au cours moyen (550 gloubis pour 1 €).
      const dollars = entier(ch.dollars) || (entier(ch.montant) > 0 ? Math.max(1, Math.round(entier(ch.montant) / ANCIEN_COURS)) : 0);
      if (dollars > 0) c.cheques.push({ n: entier(ch.n), dollars });
    }
  }
  return c;
}

/** Fusion d'un compte invité dans un compte connecté : on additionne tout. */
export function fusionner(a: CompteBueno, b: CompteBueno): CompteBueno {
  const sac = { ...b.sac };
  for (const [k, v] of Object.entries(a.sac)) sac[k] = (sac[k] ?? 0) + v;
  const perdus = { ...b.perdus };
  for (const [k, v] of Object.entries(a.perdus)) perdus[k] = (perdus[k] ?? 0) + v;
  return {
    centimes: a.centimes + b.centimes, sac, cheques: [...b.cheques, ...a.cheques], repasA: Math.max(a.repasA, b.repasA),
    manges: a.manges + b.manges, perdus, rendus: a.rendus + b.rendus,
  };
}

/** Prix en centimes d'€ de `n` bueno dollars (1 B$ = 1 €). */
export const prixDollars = (n: number) => n * 100;
/** Prix en centimes d'€ du repas du banquier. */
export const prixRepas = () => REGLES.repas.euros * 100;
/** Temps (ms) avant que le banquier ait de nouveau faim, 0 s'il a faim. */
export const digestion = (c: CompteBueno, maintenant: number) => Math.max(0, c.repasA + REGLES.repas.attenteMs - maintenant);

/** « 2,70 B$ » */
export const bd = (centimes: number) => `${(centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} B$`;
/** « 1 234,50 € » */
export const eur = (centimes: number) => `${(centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** « 10 000 » */
export const nombre = (n: number) => Math.round(n).toLocaleString("fr-FR");

// ---------------------------------------------------------------- le bâtiment

/** Centre de l'île (plugin archipel) et origine du bâtiment : la façade regarde la Place (+z). */
export const ORIGINE = { x: 0, y: 0, z: -57 };
/** Le bâtiment : x de -L/2 à L/2, z de -P/2 à P/2 (repère local), murs de hauteur H. */
export const BATIMENT = { L: 16, P: 12, H: 6, mur: 0.4, porte: 3.2, porteH: 3.4, portique: 3.4 };
/** Où l'on parle au banquier (devant son guichet) et où l'on ouvre le coffre, en coordonnées du monde. */
export const GUICHET = { x: ORIGINE.x, z: ORIGINE.z + 0.3 };
export const BANQUIER = { x: ORIGINE.x, z: ORIGINE.z - 1.6 };
export const COFFRE = { x: ORIGINE.x + 5, z: ORIGINE.z - 5.1 };
export const PORTEE_GUICHET = 2.6;
export const PORTEE_COFFRE = 2.2;

// ---------------------------------------------------------------- le Grand Jeûne (coffre vide) et la pétition

/** Nombre de snacks dans le coffre, tous confondus. */
export const stockTotal = (stock: Record<string, number>) => SNACKS.reduce((n, s) => n + Math.max(0, stock[s.cle] ?? 0), 0);
/** Prix en centimes d'€ du réassort complet du coffre (chaque snack manquant à son prix, 1 B$ = 1 €). */
export const prixReassort = (stock: Record<string, number>) =>
  SNACKS.reduce((t, s) => t + Math.max(0, REGLES.stockMax - (stock[s.cle] ?? 0)) * s.prix, 0);
/** Jours pleins passés depuis que le coffre s'est vidé (0 le premier jour). */
export const joursVide = (depuis: number, maintenant: number) => Math.max(0, Math.floor((maintenant - depuis) / 86_400_000));
/** « DEPUIS AUJOURD'HUI », « DEPUIS 1 JOUR », « DEPUIS 12 JOURS ». */
export const depuisTexte = (jours: number) => (jours <= 0 ? "DEPUIS AUJOURD'HUI" : `DEPUIS ${jours} JOUR${jours > 1 ? "S" : ""}`);

/** La manif du Grand Jeûne : un cortège qui tourne en ovale devant les marches de la banque. */
export const MANIF = {
  manifestants: 8,
  /** Vitesse du cortège (unités/s). */
  vitesse: 1.1,
  centre: { x: ORIGINE.x, z: ORIGINE.z + 11.6 },
  rx: 4.6,
  rz: 1.3,
  /** Secondes entre deux slogans scandés. */
  chant: 9,
};

/** Les pancartes. `{jours}` devient « DEPUIS 3 JOURS ». */
export const SLOGANS_JEUNE = [
  "COFFRE VIDE {jours}",
  "RENDEZ-NOUS NOS BUENO",
  "PAS DE KITKAT, PAS DE TAF",
  "UN COFFRE VIDE, UN PEUPLE AFFAMÉ",
  "LIBÉREZ LES SNICKERS",
  "QUI A MANGÉ LE STOCK ?",
  "RÉASSORT MAINTENANT !",
  "LA FAIM JUSTIFIE LES MOYENS",
];
/** Ce que le cortège scande. */
export const CHANTS_JEUNE = [
  "Des Bueno ! Des Bueno ! Pour les collègues de bureau !",
  "Ce qu'on veut ? Des snacks ! Quand ? Maintenant !",
  "Un coffre vide, c'est une honte ! Remplissez-le, qu'on remonte !",
  "So-so-so, solidarité avec les estomacs vides !",
  "KitKat, Twix, Lion, Snickers : rendez-nous nos petits plaisirs !",
  "Signez, signez, la pétition ! Remplissez, remplissez, le coffre-fort !",
];

/** Le pupitre de la pétition, sous le portique, à gauche de la porte. */
export const PUPITRE = { x: ORIGINE.x - 4.8, z: ORIGINE.z + 7 };
export const PORTEE_PUPITRE = 2;

/** La pétition : son texte (à adapter), la longueur d'un mot laissé avec sa signature, et le plafond. */
export const PETITION = {
  titre: "Pétition pour la réouverture de la Bueno Bank",
  texte:
    "Nous, soussignés, gloubiens et collègues, constatons que le coffre de la Bueno Bank est vide. " +
    "Plus un Bueno, plus un KitKat, plus une cacahuète au wasabi. Nous demandons solennellement " +
    "son réapprovisionnement, et nous continuerons de manifester tant qu'il restera vide.",
  motMax: 140,
  nomMax: 40,
  max: 1000,
};
/** Une signature, telle que les joueurs la voient (sans la clé de compte). */
export interface Signature {
  nom: string;
  mot: string;
  /** Moment de la signature (ms). */
  a: number;
}

// ---------------------------------------------------------------- la quête des snacks perdus

/**
 * Le banquier a perdu ses snacks un peu partout dans le monde. Pendant le Grand Jeûne, des snacks
 * apparaissent au hasard (sur les îles de l'archipel et surtout sur l'Île Sauvage, en bas) ; on les
 * ramasse en passant dessus, puis on les rend au banquier (onglet Quête). Quand `objectif` snacks
 * ont été rendus (par tout le monde), le coffre est rempli et le jeûne s'arrête.
 */
export const QUETE = {
  objectif: 30,
  /** Snacks posés dans le monde en même temps. */
  enJeu: 14,
  /** Dont au plus ceux-ci sur l'archipel (le reste sur l'Île Sauvage). */
  archipel: 3,
  /** Distance (m) à laquelle on ramasse un snack en passant. */
  ramasse: 1.8,
  /** Secondes avant qu'un snack ramassé réapparaisse ailleurs. */
  reapparition: 25,
};

/** Combien de snacks perdus le joueur a dans les poches. */
export const totalPerdus = (c: CompteBueno) => Object.values(c.perdus).reduce((a, b) => a + b, 0);
