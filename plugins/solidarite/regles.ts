/** Réglages de la solidarité (partagés par le serveur, le client et les tests). */
export const REGLAGES = {
  /** Secondes entre deux versements de l'activité partielle. */
  intervalle: 30,
  /** Part de ce qu'on doit au gréviste, versée par l'État à chaque fois. */
  part: 0.2,
  /** Versement minimal, en centimes (pour finir les petites dettes). */
  minimum: 100,
  /** Distance (m) pour payer un camarade en gloubis. */
  portee: 3,
};

/** « Mme Lefèvre » → 421MMELEFEVRE. Même règle que plugins/salaires (compteSalarie). */
export function compteSalarie(nom: string): string {
  const n = nom
    .normalize("NFD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12);
  return `421${n || "SALARIE"}`;
}

/** Ce que l'État verse à un gréviste à qui l'on doit `du` centimes. */
export function allocation(du: number): number {
  return Math.min(du, Math.max(REGLAGES.minimum, Math.round(du * REGLAGES.part)));
}

export const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
