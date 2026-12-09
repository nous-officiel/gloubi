/**
 * Les règles du socle des boss, sans dépendances : multiplicateur, butin. Partagé serveur / client.
 */
import { valeur } from "../combat/armes.js";

/** Le hall : largeur (x), profondeur (z), hauteur ; la porte regarde vers +z (repère du bâtiment). */
export const HALL = { w: 26, d: 20, h: 9 };
/** La salle : demi-largeur, demi-profondeur, hauteur. Scène vers -z, entrée et gradins vers +z. */
export const DEMI = { x: 18, z: 14, h: 16 };
/** Gradins : le dessus du balcon, et son bord côté salle. */
export const BALCON = { y: 5, z: 10 };
/** Le dessus de la scène (y) et son bord (z). */
export const SCENE = { y: 1.2, z: -8 };

/** Les joueurs pour qui un boss est réglé (×1). Un boss de groupe. */
export const JOUEURS_DE_REFERENCE = 3;
/** Vie ajoutée par joueur en plus, en part de la vie d'un joueur seul (Diablo II : 0,5 ; Elden Ring : 0,6). */
export const PAR_JOUEUR = 0.6;

/**
 * Multiplicateur de puissance pour `n` joueurs enfermés avec le boss, arrondi au centième :
 * ×1 à 3 joueurs, ×0,45 seul, ×1,55 à 5, ×2,91 à 10.
 */
export function multiplicateur(n: number): number {
  const brut = (k: number) => 1 + PAR_JOUEUR * (Math.max(1, k) - 1);
  return Math.round((brut(n) / brut(JOUEURS_DE_REFERENCE)) * 100) / 100;
}

/** "×1,55" */
export function affiche(m: number): string {
  return `×${m.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}`;
}

/** Points de butin à ×1. */
export const BUDGET = 12;

/** Les objets communs qu'un boss peut lâcher (ceux du monde, plugin combat), avec leur poids de tirage. */
export const COMMUNS: Array<[string, number]> = [["soin", 3], ["munitions", 3], ["pistolet", 2], ["mitraillette", 1.5], ["arbalete", 1]];

/**
 * Le butin d'un boss vaincu à ce multiplicateur : un budget proportionnel, dépensé soit en
 * beaucoup de petits objets, soit en peu d'objets rares (au hasard). Avec une chance qui grandit
 * avec le multiplicateur, un objet unique du boss d'abord.
 */
export function butin(mult: number, uniques: readonly string[], alea: () => number = Math.random): string[] {
  let reste = Math.max(2, Math.round(BUDGET * mult));
  const out: string[] = [];
  if (uniques.length > 0 && alea() < Math.min(0.85, 0.3 * mult)) {
    const u = uniques[Math.floor(alea() * uniques.length)]!;
    out.push(u);
    reste -= valeur(u);
  }
  const qualite = alea() < 0.5; // peu d'objets, mais les meilleurs qu'on peut se payer
  while (reste > 0 && out.length < 24) {
    const abordables = COMMUNS.filter(([s]) => valeur(s) <= reste);
    if (abordables.length === 0) break;
    let choix: string;
    if (qualite) {
      const max = Math.max(...abordables.map(([s]) => valeur(s)));
      const meilleurs = abordables.filter(([s]) => valeur(s) === max);
      choix = meilleurs[Math.floor(alea() * meilleurs.length)]![0];
    } else {
      const total = abordables.reduce((t, [, p]) => t + p, 0);
      let r = alea() * total;
      choix = abordables[abordables.length - 1]![0];
      for (const [s, p] of abordables) if ((r -= p) < 0) {
        choix = s;
        break;
      }
    }
    out.push(choix);
    reste -= valeur(choix);
  }
  return out;
}
