/** Les règles d'un pseudo, en fonctions pures (testées dans pseudo.test.ts). */

/** Comme le cœur à l'arrivée (packages/server/src/room.ts). */
export const LONGUEUR_MAX = 24;
export const LONGUEUR_MIN = 2;
/** Délai entre deux changements, pour qu'on ne puisse pas se faire passer pour tout le monde à la chaîne. */
export const DELAI_MS = 10_000;

/** Ce qu'on garde de ce que le joueur a tapé : sans caractères invisibles, espaces resserrés. */
export function nettoyer(brut: string): string {
  return brut
    .normalize("NFC")
    .replace(/[\p{C}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * La forme qui sert à comparer deux pseudos : sans accents, sans casse, sans ponctuation.
 * « Zoé », « zoe » et « Z.O.E » se confondent à l'écran, et dans la compta (compte 421ZOE).
 */
export function cle(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** `null` si `nom` (déjà nettoyé) est acceptable, sinon la raison à montrer au joueur. */
export function verifier(nom: string, avant: string, autres: readonly string[]): string | null {
  if (!nom) return "Ton pseudo ne peut pas être vide.";
  const longueur = [...nom].length;
  if (longueur < LONGUEUR_MIN) return `Il faut au moins ${LONGUEUR_MIN} caractères.`;
  if (longueur > LONGUEUR_MAX) return `${LONGUEUR_MAX} caractères au maximum.`;
  if (!cle(nom)) return "Il faut au moins une lettre ou un chiffre.";
  if (nom === avant) return "C'est déjà ton pseudo.";
  const k = cle(nom);
  const pris = autres.find((a) => cle(a) === k);
  if (pris !== undefined) return `« ${pris} » est déjà là : choisis un autre pseudo.`;
  return null;
}
