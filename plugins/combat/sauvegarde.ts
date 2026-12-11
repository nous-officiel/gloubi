/** Le sac rangé sous le compte d'un joueur (serveur) : relu prudemment, fusionné quand deux comptes n'en font qu'un. */
import { ARMES, ATOURS } from "./armes.js";

/** Ce qu'on garde d'une partie à l'autre : le contenu du sac et les points de vie. */
export interface SacSauve {
  arme: string;
  armes: string;
  munitions: number;
  atours: string;
  pv: number;
}

const MUNITIONS_MAX = 999;

const liste = (v: unknown) => (typeof v === "string" && v ? v.split(",") : []);
const uniques = (l: string[]) => [...new Set(l)];

/**
 * Relit un sac sauvegardé. Ce qui n'existe plus (une arme retirée du jeu) est oublié ; une valeur
 * absente ou abîmée donne un sac vide et la vie pleine.
 */
export function relireSac(v: unknown, pvMax: number): SacSauve {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof SacSauve, unknown>>;
  const armes = uniques(liste(o.armes).filter((a) => a !== "" && Object.hasOwn(ARMES, a)));
  const atours = uniques(liste(o.atours).filter((a) => Object.hasOwn(ATOURS, a)));
  const m = typeof o.munitions === "number" && Number.isFinite(o.munitions) ? Math.round(o.munitions) : 0;
  // L'arme en main ("" : les poings, choisis exprès), sinon la première du sac.
  const arme = o.arme === "" || (typeof o.arme === "string" && armes.includes(o.arme)) ? (o.arme as string) : (armes[0] ?? "");
  const p = typeof o.pv === "number" && Number.isFinite(o.pv) ? Math.round(o.pv) : pvMax;
  return {
    arme,
    armes: armes.join(","),
    munitions: Math.max(0, Math.min(MUNITIONS_MAX, m)),
    atours: atours.join(","),
    pv: p >= 1 ? Math.min(pvMax, p) : pvMax,
  };
}

/** Deux sacs n'en font plus qu'un (un invité qui rejoint son compte) : tout s'additionne, `b` garde son arme en main. */
export function fusionnerSacs(a: SacSauve, b: SacSauve): SacSauve {
  return {
    arme: b.arme || a.arme,
    armes: uniques([...liste(b.armes), ...liste(a.armes)]).join(","),
    munitions: Math.min(MUNITIONS_MAX, a.munitions + b.munitions),
    atours: uniques([...liste(b.atours), ...liste(a.atours)]).join(","),
    pv: Math.max(a.pv, b.pv),
  };
}
