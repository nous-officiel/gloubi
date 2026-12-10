/**
 * Les règles de la progression, sans réseau ni ctx : faciles à tester.
 */
import type { Etat, Objectif, ObjectifVu } from "./types.js";

/** Difficulté globale : ×1 au prestige 0, puis +50 % par prestige. */
export const DIFFICULTE_PAR_PRESTIGE = 0.5;
/** Dégâts reçus par les joueurs : +25 % par prestige. */
export const DEGATS_PAR_PRESTIGE = 0.25;

export const difficulte = (prestige: number) => 1 + DIFFICULTE_PAR_PRESTIGE * prestige;
export const degatsJoueurs = (prestige: number) => 1 + DEGATS_PAR_PRESTIGE * prestige;

/** Où en est un objectif (gardé en base, par id). */
export interface Suivi {
  valeur: number;
  fait: boolean;
  par: string;
  quand: number;
}

/** Une relance passée : à quel prestige, par qui, quand, et combien de temps a duré la partie. */
export interface Relance {
  prestige: number;
  par: string;
  quand: number;
  duree: number;
}

/** Ce qui est gardé en base. */
export interface Sauvegarde {
  prestige: number;
  /** Début de la partie en cours (ms). */
  debut: number;
  suivis: Record<string, Suivi>;
  relances: Relance[];
}

export function neuve(now: number): Sauvegarde {
  return { prestige: 0, debut: now, suivis: {}, relances: [] };
}

/** Relit une sauvegarde en tolérant ce qui manque ou est abîmé. */
export function relire(raw: unknown, now: number): Sauvegarde {
  const s = neuve(now);
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Partial<Sauvegarde>;
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);
  s.prestige = Math.floor(num(r.prestige));
  s.debut = num(r.debut) || now;
  for (const [id, v] of Object.entries(r.suivis ?? {})) {
    if (!v || typeof v !== "object") continue;
    s.suivis[id] = { valeur: num(v.valeur), fait: v.fait === true, par: typeof v.par === "string" ? v.par : "", quand: num(v.quand) };
  }
  if (Array.isArray(r.relances)) s.relances = r.relances.filter((x) => x && typeof x === "object").slice(-50);
  return s;
}

/** Nettoie une déclaration : id et titre obligatoires, cible ≥ 1. Renvoie undefined si inutilisable. */
export function propre(o: Objectif): Required<Objectif> | undefined {
  if (!o || typeof o.id !== "string" || !o.id || typeof o.titre !== "string" || !o.titre) return undefined;
  const cible = typeof o.cible === "number" && Number.isFinite(o.cible) && o.cible > 0 ? o.cible : 1;
  return { id: o.id.slice(0, 80), titre: o.titre.slice(0, 80), detail: (o.detail ?? "").slice(0, 200), cible, unite: (o.unite ?? "").slice(0, 20), dessin: dessinPropre(o.dessin) };
}

/** Un chemin SVG acceptable pour le ciel (commandes et nombres seulement, pas trop long), sinon "". */
export function dessinPropre(d: unknown): string {
  if (typeof d !== "string") return "";
  const t = d.trim();
  return t.length <= 1200 && /^M[\sMLHVCSQTAZmlhvcsqtaz0-9.,eE+-]*$/.test(t) ? t : "";
}

/** Le plugin d'un objectif : ce qui précède le premier « : » de son id. */
export const pluginDe = (id: string) => (id.includes(":") ? id.slice(0, id.indexOf(":")) : id);

/**
 * Applique un progrès. Renvoie true si l'objectif vient d'être terminé.
 * `ajoute` s'additionne ; `valeur` ne fait que monter.
 */
export function avancer(s: Sauvegarde, o: Required<Objectif>, p: { ajoute?: number; valeur?: number; par?: string }, now: number): boolean {
  const suivi = (s.suivis[o.id] ??= { valeur: 0, fait: false, par: "", quand: 0 });
  if (suivi.fait) return false;
  const fini = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (fini(p.ajoute) && p.ajoute! > 0) suivi.valeur += p.ajoute!;
  if (fini(p.valeur)) suivi.valeur = Math.max(suivi.valeur, p.valeur!);
  if (suivi.valeur < o.cible) return false;
  suivi.valeur = o.cible;
  suivi.fait = true;
  suivi.par = (p.par ?? "").slice(0, 24);
  suivi.quand = now;
  return true;
}

/** Une cible qui a baissé (ou un objectif déjà rempli à sa déclaration) : à terminer tout de suite. */
export function dejaAtteint(s: Sauvegarde, o: Required<Objectif>): boolean {
  const suivi = s.suivis[o.id];
  return !!suivi && !suivi.fait && suivi.valeur >= o.cible;
}

export function vue(s: Sauvegarde, objectifs: Array<Required<Objectif>>): Etat {
  const liste: ObjectifVu[] = objectifs.map((o) => {
    const suivi = s.suivis[o.id];
    return {
      ...o,
      plugin: pluginDe(o.id),
      valeur: Math.min(o.cible, suivi?.valeur ?? 0),
      fait: suivi?.fait ?? false,
      par: suivi?.par ?? "",
      quand: suivi?.quand ?? 0,
    };
  });
  const faits = liste.filter((o) => o.fait).length;
  return { prestige: s.prestige, difficulte: difficulte(s.prestige), faits, total: liste.length, objectifs: liste, bouton: complet(faits, liste.length) };
}

/** 100 % : au moins un objectif, et tous faits. */
export const complet = (faits: number, total: number) => total > 0 && faits >= total;

/** La relance : un prestige de plus, objectifs à zéro, la partie finie est notée. */
export function relancer(s: Sauvegarde, par: string, now: number): void {
  s.relances.push({ prestige: s.prestige + 1, par: par.slice(0, 24), quand: now, duree: Math.max(0, now - s.debut) });
  s.relances = s.relances.slice(-50);
  s.prestige++;
  s.debut = now;
  s.suivis = {};
}

/** « 3 h 12 min », « 2 j 4 h » */
export function duree(ms: number): string {
  const min = Math.floor(ms / 60_000);
  const h = Math.floor(min / 60);
  const j = Math.floor(h / 24);
  if (j > 0) return `${j} j ${h % 24} h`;
  if (h > 0) return `${h} h ${min % 60} min`;
  return `${min} min`;
}
