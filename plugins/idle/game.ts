/**
 * Règles du jeu idle, sans réseau ni ctx : faciles à tester.
 * Une seule partie, commune à tous les joueurs, conservée en base.
 *
 * Ce qui rend la progression lente, vu que la marmite tourne 24 h/24 :
 *  - la CHALEUR : sans touillage, la marmite refroidit et ne produit plus qu'à 25 % ;
 *  - la CAPACITÉ : la marmite déborde, il faut l'agrandir (cher) pour stocker plus ;
 *  - des prix qui montent de 20 % à chaque machine, et des niveaux de plus en plus loin.
 */

// ---------------------------------------------------------------- machines

export interface Machine {
  key: string;
  label: string;
  /** Prix de la première. Chaque achat multiplie le prix par GROWTH. */
  cost: number;
  /** Gloubis produits par seconde, par machine. */
  rate: number;
  /** Niveau de marmite qui débloque la machine. */
  level: number;
}

export const MACHINES: Machine[] = [
  { key: "cuillere", label: "Cuillère en bois", cost: 15, rate: 0.2, level: 1 },
  { key: "mixeur", label: "Mixeur", cost: 100, rate: 1, level: 2 },
  { key: "marmite", label: "Marmite géante", cost: 1_100, rate: 8, level: 3 },
  { key: "usine", label: "Usine à gloubi", cost: 12_000, rate: 47, level: 4 },
  { key: "fusee", label: "Fusée à gloubi", cost: 130_000, rate: 260, level: 5 },
  { key: "trou-noir", label: "Trou noir gélatineux", cost: 1_400_000, rate: 1_400, level: 6 },
];

export const GROWTH = 1.2;

// ---------------------------------------------------------------- améliorations

export type Effect =
  | { kind: "machine"; machine: string; mult: number }
  | { kind: "click"; mult: number }
  | { kind: "all"; mult: number }
  | { kind: "cooling"; mult: number };

export interface Upgrade {
  key: string;
  label: string;
  desc: string;
  cost: number;
  level: number;
  effect: Effect;
}

export const UPGRADES: Upgrade[] = [
  { key: "touillage-pro", label: "Touillage pro", desc: "Clics ×2", cost: 200, level: 2, effect: { kind: "click", mult: 2 } },
  { key: "cuillere-titane", label: "Cuillère en titane", desc: "Cuillères ×2", cost: 500, level: 2, effect: { kind: "machine", machine: "cuillere", mult: 2 } },
  { key: "couvercle", label: "Couvercle", desc: "La marmite refroidit 2× moins vite", cost: 2_000, level: 3, effect: { kind: "cooling", mult: 0.5 } },
  { key: "mixeur-turbo", label: "Mixeur turbo", desc: "Mixeurs ×2", cost: 3_000, level: 3, effect: { kind: "machine", machine: "mixeur", mult: 2 } },
  { key: "touillage-expert", label: "Touillage expert", desc: "Clics ×2", cost: 20_000, level: 4, effect: { kind: "click", mult: 2 } },
  { key: "marmite-fonte", label: "Marmite en fonte", desc: "Marmites géantes ×2", cost: 25_000, level: 4, effect: { kind: "machine", machine: "marmite", mult: 2 } },
  { key: "usine-3x8", label: "Usine en 3×8", desc: "Usines ×2", cost: 250_000, level: 5, effect: { kind: "machine", machine: "usine", mult: 2 } },
  { key: "double-couvercle", label: "Double couvercle", desc: "La marmite refroidit 2× moins vite", cost: 300_000, level: 5, effect: { kind: "cooling", mult: 0.5 } },
  { key: "ergols", label: "Ergols au gloubi", desc: "Fusées ×2", cost: 3_000_000, level: 6, effect: { kind: "machine", machine: "fusee", mult: 2 } },
  { key: "horizon", label: "Horizon stabilisé", desc: "Trous noirs ×2", cost: 40_000_000, level: 7, effect: { kind: "machine", machine: "trou-noir", mult: 2 } },
  { key: "recette", label: "Recette de grand-mère", desc: "Toute la production ×1,5", cost: 400_000_000, level: 8, effect: { kind: "all", mult: 1.5 } },
  { key: "touillage-legendaire", label: "Touillage légendaire", desc: "Clics ×3", cost: 2_000_000_000, level: 9, effect: { kind: "click", mult: 3 } },
];

// ---------------------------------------------------------------- réglages

/** Chaleur minimale : une marmite froide produit encore 25 %. */
export const HEAT_FLOOR = 0.25;
/** Chaleur gagnée par clic (0 à 1). */
export const HEAT_PER_CLICK = 0.05;
/** Temps pour passer de chaude à froide sans touillage, en secondes (avant couvercles). */
export const COOL_TIME_S = 1800;
/** Gain max hors ligne (serveur éteint) : 8 h de production. */
export const OFFLINE_CAP_S = 8 * 3600;
/** Capacité de départ, puis ×CAPACITY_GROWTH à chaque agrandissement, qui coûte CAPACITY_PRICE de la capacité actuelle. */
export const BASE_CAPACITY = 1_000;
export const CAPACITY_GROWTH = 4;
export const CAPACITY_PRICE = 0.8;
/** Niveau 2 à 1 000 gloubis produits, puis ×LEVEL_GROWTH pour chaque niveau. */
export const LEVEL_BASE = 1_000;
export const LEVEL_GROWTH = 6;
/** Bonus de production par point d'essence (prestige). */
export const ESSENCE_BONUS = 0.02;
/** Frénésie : joueurs différents ayant touillé dans cette fenêtre. */
export const FRENZY_WINDOW_MS = 10_000;
export const FRENZY_MAX = 10;

// ---------------------------------------------------------------- état

export interface IdleState {
  gloubis: number;
  /** Total produit depuis la dernière vidange : donne le niveau et l'essence. */
  total: number;
  /** Total produit depuis toujours. */
  lifetime: number;
  owned: Record<string, number>;
  upgrades: string[];
  /** Nombre d'agrandissements de la marmite. */
  cuve: number;
  /** 0 = froide, 1 = bouillante. */
  heat: number;
  /** Essence de gloubi (prestige) et nombre de vidanges. */
  essence: number;
  vidanges: number;
  /** Contributions par joueur (nom → gloubis apportés par clic, achats et ventes). */
  fans: Record<string, number>;
  /**
   * Gloubi coins frappés avec les gloubis de la marmite (100 gloubis = 1 GC), communs à tous.
   * Ce sont eux qu'on vend contre des euros, pas les gloubis.
   */
  coins: number;
  /**
   * Cours du gloubi coin, exprimé en gloubis pour 1 € HT (comme avant les coins) : 550 veut dire
   * qu'1 € vaut 5,5 GC, donc 1 GC = 100/550 € ≈ 0,18 €. Et son historique récent.
   */
  cours: number;
  coursHist: number[];
  /** Dernière mise à jour, en ms (Date.now()). */
  at: number;
}

export function freshState(now: number): IdleState {
  return {
    gloubis: 0, total: 0, lifetime: 0, owned: {}, upgrades: [], cuve: 0, heat: 1, essence: 0, vidanges: 0,
    fans: {}, coins: 0, cours: COURS_MOYEN, coursHist: [COURS_MOYEN], at: now,
  };
}

/** Relit un état stocké, en tolérant les champs manquants ou abîmés (et les vieilles sauvegardes). */
export function loadState(raw: unknown, now: number): IdleState {
  const s = freshState(now);
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Partial<IdleState>;
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
  s.gloubis = num(r.gloubis);
  s.total = num(r.total);
  s.lifetime = Math.max(num(r.lifetime), s.total);
  for (const m of MACHINES) s.owned[m.key] = Math.floor(num(r.owned?.[m.key]));
  if (Array.isArray(r.upgrades)) s.upgrades = r.upgrades.filter((k) => UPGRADES.some((u) => u.key === k));
  s.cuve = Math.floor(num(r.cuve));
  // Vieille sauvegarde sans capacité : on agrandit juste ce qu'il faut pour ne rien perdre.
  while (capacity(s) < s.gloubis) s.cuve++;
  s.heat = Math.min(1, num(r.heat, 1));
  s.essence = Math.floor(num(r.essence));
  s.vidanges = Math.floor(num(r.vidanges));
  for (const [name, v] of Object.entries(r.fans ?? {})) s.fans[name] = num(v);
  s.coins = Math.floor(num(r.coins));
  s.cours = Math.min(COURS_MAX, Math.max(COURS_MIN, num(r.cours, COURS_MOYEN)));
  s.coursHist = Array.isArray(r.coursHist) ? r.coursHist.filter((v) => typeof v === "number").slice(-COURS_HIST) : [s.cours];
  s.at = num(r.at) || now;
  return s;
}

// ---------------------------------------------------------------- calculs

export const hasUpgrade = (s: IdleState, key: string) => s.upgrades.includes(key);

function mult(s: IdleState, test: (e: Effect) => boolean): number {
  let m = 1;
  for (const u of UPGRADES) if (hasUpgrade(s, u.key) && test(u.effect)) m *= (u.effect as { mult: number }).mult;
  return m;
}

export function machineMult(s: IdleState, key: string): number {
  return mult(s, (e) => e.kind === "machine" && e.machine === key);
}

/** Bonus permanent de l'essence et des améliorations « toute la production ». */
export function globalMult(s: IdleState): number {
  return (1 + s.essence * ESSENCE_BONUS) * mult(s, (e) => e.kind === "all");
}

export const heatMult = (s: IdleState) => HEAT_FLOOR + (1 - HEAT_FLOOR) * s.heat;

/** Production par seconde d'une machine (toutes ses unités), marmite chaude. */
export function machineRate(s: IdleState, m: Machine): number {
  return (s.owned[m.key] ?? 0) * m.rate * machineMult(s, m.key) * globalMult(s);
}

/** Production par seconde si la marmite était bouillante. */
export function baseRate(s: IdleState): number {
  return MACHINES.reduce((sum, m) => sum + machineRate(s, m), 0);
}

/** Production par seconde réelle (avec la chaleur). */
export function ratePerSecond(s: IdleState): number {
  return baseRate(s) * heatMult(s);
}

export function capacity(s: IdleState): number {
  return BASE_CAPACITY * CAPACITY_GROWTH ** s.cuve;
}

export function capacityPrice(s: IdleState): number {
  return Math.ceil(capacity(s) * CAPACITY_PRICE);
}

/** Niveau de la marmite selon le total produit depuis la dernière vidange. */
export function levelOf(total: number): number {
  let level = 1;
  let need = LEVEL_BASE;
  while (total >= need) {
    level++;
    need *= LEVEL_GROWTH;
  }
  return level;
}

/** Total à atteindre pour passer au niveau `level + 1`. */
export function nextLevelAt(level: number): number {
  return LEVEL_BASE * LEVEL_GROWTH ** (level - 1);
}

export function priceOf(s: IdleState, m: Machine): number {
  return Math.ceil(m.cost * GROWTH ** (s.owned[m.key] ?? 0));
}

/** Ajoute des gloubis dans la limite de la capacité. Renvoie ce qui est vraiment entré. */
function fill(s: IdleState, amount: number): number {
  const gain = Math.max(0, Math.min(amount, capacity(s) - s.gloubis));
  s.gloubis += gain;
  s.total += gain;
  s.lifetime += gain;
  return gain;
}

/** Fait avancer production et refroidissement jusqu'à `now`. Renvoie les gloubis gagnés. */
export function advance(s: IdleState, now: number, capS = Infinity): number {
  let dt = Math.min(Math.max(0, (now - s.at) / 1000), capS);
  s.at = now;
  const cool = mult(s, (e) => e.kind === "cooling") / COOL_TIME_S;
  let gain = 0;
  // Par pas d'une minute au plus, pour que la chaleur baisse pendant un long hors-ligne.
  while (dt > 0) {
    const step = Math.min(dt, 60);
    gain += fill(s, ratePerSecond(s) * step);
    s.heat = Math.max(0, s.heat - cool * step);
    dt -= step;
  }
  return gain;
}

export function clickMult(s: IdleState): number {
  return mult(s, (e) => e.kind === "click");
}

/** Gain d'un clic, avant frénésie : 1 gloubi + 5 % de la production chaude par seconde. */
export function clickValue(s: IdleState): number {
  return (1 + baseRate(s) * 0.05) * clickMult(s) * (1 + s.essence * ESSENCE_BONUS);
}

/**
 * Un touillage : rapporte la valeur d'un clic (pas de multiplicateur : à deux, on gagne deux fois
 * plus parce qu'on touille à deux) et réchauffe la marmite, d'autant plus vite qu'on est nombreux
 * (frénésie).
 */
export function click(s: IdleState, who: string, frenzy = 1): number {
  const gain = fill(s, clickValue(s));
  s.heat = Math.min(1, s.heat + HEAT_PER_CLICK * Math.min(FRENZY_MAX, Math.max(1, frenzy)));
  s.fans[who] = (s.fans[who] ?? 0) + gain;
  return gain;
}

export type BuyResult = { ok: true; machine: Machine; count: number; spent: number } | { ok: false; machine: Machine; price: number; reason: "prix" | "niveau" };

/** Achète jusqu'à `wanted` machines tant qu'il y a de quoi payer. */
export function buy(s: IdleState, m: Machine, wanted: number, who: string): BuyResult {
  if (levelOf(s.total) < m.level) return { ok: false, machine: m, price: priceOf(s, m), reason: "niveau" };
  let count = 0;
  let spent = 0;
  while (count < wanted) {
    const price = priceOf(s, m);
    if (s.gloubis < price) break;
    s.gloubis -= price;
    s.owned[m.key] = (s.owned[m.key] ?? 0) + 1;
    spent += price;
    count++;
  }
  if (!count) return { ok: false, machine: m, price: priceOf(s, m), reason: "prix" };
  s.fans[who] = (s.fans[who] ?? 0) + spent;
  return { ok: true, machine: m, count, spent };
}

export function buyUpgrade(s: IdleState, key: string, who: string): Upgrade | undefined {
  const u = UPGRADES.find((x) => x.key === key);
  if (!u || hasUpgrade(s, key) || levelOf(s.total) < u.level || s.gloubis < u.cost) return undefined;
  s.gloubis -= u.cost;
  s.upgrades.push(key);
  s.fans[who] = (s.fans[who] ?? 0) + u.cost;
  return u;
}

export function buyCapacity(s: IdleState, who: string): boolean {
  const price = capacityPrice(s);
  if (s.gloubis < price) return false;
  s.gloubis -= price;
  s.cuve++;
  s.fans[who] = (s.fans[who] ?? 0) + price;
  return true;
}

// ---------------------------------------------------------------- vidange (prestige)

/** Essence gagnée en vidant maintenant : racine cubique du total en millions. */
export function essenceGain(s: IdleState): number {
  return Math.floor(Math.cbrt(s.total / 1_000_000));
}

/** Vide la marmite : on garde l'essence, les fans, les gloubi coins et le cours ; le reste repart de zéro. */
export function vidange(s: IdleState, now: number): number {
  const gain = essenceGain(s);
  const keep = { essence: s.essence + gain, vidanges: s.vidanges + 1, lifetime: s.lifetime, fans: s.fans, coins: s.coins, cours: s.cours, coursHist: s.coursHist };
  Object.assign(s, freshState(now), keep);
  return gain;
}

// ---------------------------------------------------------------- cours du gloubi

export const COURS_MIN = 300;
export const COURS_MAX = 800;
export const COURS_MOYEN = 550;
export const COURS_HIST = 80;
/** Le cours bouge toutes les COURS_PERIODE_S secondes. */
export const COURS_PERIODE_S = 15;

/** Marche aléatoire qui revient doucement vers la moyenne. `hasard` renvoie un nombre dans [0, 1[. */
export function bougerCours(s: IdleState, hasard: () => number = Math.random): void {
  const choc = (hasard() + hasard() + hasard() - 1.5) * 60;
  s.cours = Math.round(Math.min(COURS_MAX, Math.max(COURS_MIN, s.cours + (COURS_MOYEN - s.cours) * 0.05 + choc)));
  s.coursHist.push(s.cours);
  s.coursHist.splice(0, s.coursHist.length - COURS_HIST);
}

// ---------------------------------------------------------------- gloubi coins

/** Gloubis qu'il faut pour frapper 1 gloubi coin (taux fixe). */
export const GLOUBIS_PAR_COIN = 100;
/** Les boutons tout faits pour frapper, en gloubi coins (100, 1 000 et 10 000 gloubis). On peut aussi taper n'importe quel nombre entier. */
export const FRAPPES = [1, 10, 100];

/** Change des gloubis de la marmite en gloubi coins (taux fixe). Faux s'il n'y a pas assez de gloubis. */
export function frapper(s: IdleState, coins: number, who: string): boolean {
  const gloubis = coins * GLOUBIS_PAR_COIN;
  if (!(coins > 0) || s.gloubis < gloubis) return false;
  s.gloubis -= gloubis;
  s.coins += coins;
  s.fans[who] = (s.fans[who] ?? 0) + gloubis;
  return true;
}

/** Valeur d'1 gloubi coin en centimes d'€ HT au cours donné (gloubis pour 1 €). */
export const centimesParCoin = (cours: number) => (GLOUBIS_PAR_COIN * 100) / cours;

// ---------------------------------------------------------------- ventes à la compta

/** Les boutons tout faits pour vendre à la compta, en gloubi coins. On peut aussi taper n'importe quel nombre entier. */
export const LOTS = [5, 50, 500];
/** Plus gros nombre de gloubi coins qu'on frappe ou vend d'un coup (garde-fou contre un message absurde). */
export const QUANTITE_MAX = 1e12;

/** Prix HT d'un lot de gloubi coins au cours donné (gloubis pour 1 €), en centimes entiers. */
export function prixHT(coins: number, cours: number): number {
  return Math.round(coins * centimesParCoin(cours));
}
export const TAUX_TVA = 0.2;

/** « 0,18 € » : la valeur d'un gloubi coin, pour l'affichage. */
export const valeurCoin = (cours: number) => euros(Math.round(centimesParCoin(cours)));

/** Écriture de vente au comptant : 512 Banque / 701 Ventes de produits finis / 44571 TVA collectée. */
export function saisieVente(coins: number, cours: number, vendeur: string, date: string) {
  const ht = prixHT(coins, cours);
  const tva = Math.round(ht * TAUX_TVA);
  return {
    ht,
    tva,
    saisie: {
      journal: "VE",
      date,
      libelle: `Vente de ${coins.toLocaleString("fr-FR")} gloubi coins à ${valeurCoin(cours)} HT (${vendeur})`.slice(0, 120),
      lignes: [
        { compte: "512", debit: ht + tva, credit: 0 },
        { compte: "701", debit: 0, credit: ht },
        { compte: "44571", debit: 0, credit: tva },
      ],
    },
  };
}

// ---------------------------------------------------------------- affichage

/** 1234567 → « 1,23 M ». */
export function fmt(n: number): string {
  const units: [number, string][] = [[1e15, " P"], [1e12, " T"], [1e9, " G"], [1e6, " M"], [1e3, " k"]];
  for (const [v, u] of units) if (n >= v) return (n / v).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + u;
  return n.toLocaleString("fr-FR", { maximumFractionDigits: n < 10 ? 1 : 0 });
}

/** 123456 centimes → « 1 234,56 € ». */
export function euros(centimes: number): string {
  return `${(centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

/** Ce que le client affiche. */
export interface IdleView {
  gloubis: number;
  capacity: number;
  capacityPrice: number;
  rate: number;
  baseRate: number;
  heat: number;
  /** Baisse de chaleur par seconde (pour l'extrapolation côté client). */
  cooling: number;
  level: number;
  total: number;
  nextLevel: number;
  clickValue: number;
  frenzy: number;
  /** Joueurs en train de touiller (une louche chacun dans la scène 3D). */
  stirrers: string[];
  /** Agrandissements de la marmite (sa taille dans la scène 3D). */
  cuve: number;
  essence: number;
  essenceGain: number;
  vidanges: number;
  votes: number;
  votesNeeded: number;
  /** Gloubi coins de la marmite. */
  coins: number;
  cours: number;
  coursHist: number[];
  machines: { key: string; label: string; rate: number; owned: number; price: number; level: number }[];
  upgrades: { key: string; label: string; desc: string; cost: number; level: number; owned: boolean }[];
}

export function view(s: IdleState, extra: { frenzy: number; votes: number; votesNeeded: number; stirrers: string[] }): IdleView {
  const level = levelOf(s.total);
  return {
    gloubis: s.gloubis,
    capacity: capacity(s),
    capacityPrice: capacityPrice(s),
    rate: ratePerSecond(s),
    baseRate: baseRate(s),
    heat: s.heat,
    cooling: mult(s, (e) => e.kind === "cooling") / COOL_TIME_S,
    level,
    total: s.total,
    nextLevel: nextLevelAt(level),
    clickValue: clickValue(s),
    essence: s.essence,
    essenceGain: essenceGain(s),
    vidanges: s.vidanges,
    cuve: s.cuve,
    coins: s.coins,
    cours: s.cours,
    coursHist: s.coursHist,
    ...extra,
    machines: MACHINES.map((m) => ({ key: m.key, label: m.label, rate: m.rate * machineMult(s, m.key) * globalMult(s), owned: s.owned[m.key] ?? 0, price: priceOf(s, m), level: m.level })),
    upgrades: UPGRADES.map((u) => ({ key: u.key, label: u.label, desc: u.desc, cost: u.cost, level: u.level, owned: hasUpgrade(s, u.key) })),
  };
}
