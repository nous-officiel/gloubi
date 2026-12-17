/**
 * La pile des notifications : logique pure (testée dans ecran.test.ts), sans DOM.
 * Les plus récentes en haut, MAX à la fois ; une notification de même clé remplace l'ancienne.
 */
import type { Notif } from "./types.js";

export const MAX = 3;
export const DUREE = 6;

export interface Carte {
  n: Notif;
  /** Moment (ms) où elle est apparue, et où elle doit partir. */
  debut: number;
  fin: number;
}

/** Un emoji en tête du texte devient l'icône : « 🏦 Prêt accordé » → icône 🏦, texte « Prêt accordé ». */
export function separerIcone(n: Notif): { icone?: string; texte: string } {
  if (n.icone) return { icone: n.icone, texte: n.texte };
  const m = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u.exec(n.texte);
  return m && m[0].length < n.texte.length ? { icone: m[1], texte: n.texte.slice(m[0].length) } : { texte: n.texte };
}

export class Pile {
  cartes: Carte[] = [];

  /** Ajoute une notification ; renvoie les cartes qui sortent (remplacées ou poussées dehors). */
  ajouter(n: Notif, maintenant: number): Carte[] {
    const sortent: Carte[] = [];
    if (n.cle) {
      const i = this.cartes.findIndex((c) => c.n.cle === n.cle);
      if (i >= 0) sortent.push(...this.cartes.splice(i, 1));
    }
    const duree = Number.isFinite(n.duree) && n.duree! > 0 ? n.duree! : DUREE;
    this.cartes.unshift({ n, debut: maintenant, fin: maintenant + duree * 1000 });
    while (this.cartes.length > MAX) sortent.push(this.cartes.pop()!);
    return sortent;
  }

  /** Retire les cartes expirées et les renvoie. */
  expirer(maintenant: number): Carte[] {
    const sortent = this.cartes.filter((c) => c.fin <= maintenant);
    if (sortent.length) this.cartes = this.cartes.filter((c) => c.fin > maintenant);
    return sortent;
  }
}
