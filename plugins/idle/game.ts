/**
 * Règles du jeu idle, sans réseau ni ctx : faciles à tester.
 * Une seule partie, commune à tous les joueurs, conservée en base.
 */

export interface Machine {
  key: string;
  label: string;
  /** Prix de la première. Chaque achat multiplie le prix par GROWTH. */
  cost: number;
  /** Gloubis produits par seconde, par machine. */
  rate: number;
}

export const MACHINES: Machine[] = [
  { key: "cuillere", label: "Cuillère en bois", cost: 15, rate: 0.2 },
  { key: "mixeur", label: "Mixeur", cost: 100, rate: 1 },
  { key: "marmite", label: "Marmite géante", cost: 1_100, rate: 8 },
  { key: "usine", label: "Usine à gloubi", cost: 12_000, rate: 47 },
  { key: "fusee", label: "Fusée à gloubi", cost: 130_000, rate: 260 },
  { key: "trou-noir", label: "Trou noir gélatineux", cost: 1_400_000, rate: 1_400 },
];

export const GROWTH = 1.15;
/** Gain max hors ligne (serveur éteint) : 8 h de production. */
export const OFFLINE_CAP_S = 8 * 3600;

export interface IdleState {
  gloubis: number;
  /** Total produit depuis le début. */
  total: number;
  owned: Record<string, number>;
  /** Contributions par joueur (nom → gloubis apportés par clic et achats). */
  fans: Record<string, number>;
  /** Dernière mise à jour, en ms (Date.now()). */
  at: number;
}

export function freshState(now: number): IdleState {
  return { gloubis: 0, total: 0, owned: {}, fans: {}, at: now };
}

/** Relit un état stocké, en tolérant les champs manquants ou abîmés. */
export function loadState(raw: unknown, now: number): IdleState {
  const s = freshState(now);
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Partial<IdleState>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  s.gloubis = num(r.gloubis);
  s.total = num(r.total);
  for (const m of MACHINES) s.owned[m.key] = Math.floor(num(r.owned?.[m.key]));
  for (const [name, v] of Object.entries(r.fans ?? {})) s.fans[name] = num(v);
  s.at = num(r.at) || now;
  return s;
}

export function ratePerSecond(s: IdleState): number {
  return MACHINES.reduce((sum, m) => sum + (s.owned[m.key] ?? 0) * m.rate, 0);
}

export function priceOf(s: IdleState, m: Machine): number {
  return Math.ceil(m.cost * GROWTH ** (s.owned[m.key] ?? 0));
}

/** Fait avancer la production jusqu'à `now`. Renvoie les gloubis gagnés. */
export function advance(s: IdleState, now: number, capS = Infinity): number {
  const dt = Math.min(Math.max(0, (now - s.at) / 1000), capS);
  s.at = now;
  const gain = ratePerSecond(s) * dt;
  s.gloubis += gain;
  s.total += gain;
  return gain;
}

/** Un clic : 1 gloubi, plus 5 % de la production par seconde (pour que cliquer reste utile). */
export function click(s: IdleState, who: string): number {
  const gain = 1 + ratePerSecond(s) * 0.05;
  s.gloubis += gain;
  s.total += gain;
  s.fans[who] = (s.fans[who] ?? 0) + gain;
  return gain;
}

export type BuyResult = { ok: true; machine: Machine; count: number; spent: number } | { ok: false; machine: Machine; price: number };

/** Achète jusqu'à `wanted` machines tant qu'il y a de quoi payer. */
export function buy(s: IdleState, m: Machine, wanted: number, who: string): BuyResult {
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
  if (!count) return { ok: false, machine: m, price: priceOf(s, m) };
  s.fans[who] = (s.fans[who] ?? 0) + spent;
  return { ok: true, machine: m, count, spent };
}

/** 1234567 → « 1,23 M ». */
export function fmt(n: number): string {
  const units: [number, string][] = [[1e12, " T"], [1e9, " G"], [1e6, " M"], [1e3, " k"]];
  for (const [v, u] of units) if (n >= v) return (n / v).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + u;
  return n.toLocaleString("fr-FR", { maximumFractionDigits: n < 10 ? 1 : 0 });
}

/** Ce que le client affiche. */
export interface IdleView {
  gloubis: number;
  rate: number;
  machines: { key: string; label: string; rate: number; owned: number; price: number }[];
}

export function view(s: IdleState): IdleView {
  return {
    gloubis: s.gloubis,
    rate: ratePerSecond(s),
    machines: MACHINES.map((m) => ({ key: m.key, label: m.label, rate: m.rate, owned: s.owned[m.key] ?? 0, price: priceOf(s, m) })),
  };
}

// ---------------------------------------------------------------- ventes à la compta

/** Lots de gloubis qu'on peut vendre d'un coup. */
export const LOTS = [500, 5_000, 50_000];
/** Taux de change : combien de gloubis pour 1 € HT. */
export const GLOUBIS_PAR_EURO = 500;

/** Prix HT d'un lot, en centimes entiers. */
export function prixHT(lot: number): number {
  return Math.round((lot * 100) / GLOUBIS_PAR_EURO);
}
export const TAUX_TVA = 0.2;

/** Écriture de vente au comptant : 512 Banque / 701 Ventes de produits finis / 44571 TVA collectée. */
export function saisieVente(lot: number, vendeur: string, date: string) {
  const ht = prixHT(lot);
  const tva = Math.round(ht * TAUX_TVA);
  return {
    ht,
    tva,
    saisie: {
      journal: "VE",
      date,
      libelle: `Vente de ${lot.toLocaleString("fr-FR")} gloubis (${vendeur})`.slice(0, 120),
      lignes: [
        { compte: "512", debit: ht + tva, credit: 0 },
        { compte: "701", debit: 0, credit: ht },
        { compte: "44571", debit: 0, credit: tva },
      ],
    },
  };
}

/** 123456 centimes → « 1 234,56 € ». */
export function euros(centimes: number): string {
  return `${(centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
