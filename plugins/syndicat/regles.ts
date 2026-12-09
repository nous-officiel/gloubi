/** Réglages partagés par le serveur et le client du syndicat. */
export const REGLAGES = {
  minimumGrevistes: 2,
  manifestants: 8,
  renfort: 4,
  maxManifestants: 16,
  /** Prime brute demandée par gréviste, en centimes ; ×1,5 à chaque refus. */
  prime: 2000,
  /** Secondes sans manif après un accord. */
  treve: 600,
  /** Vitesse du cortège (unités/s). */
  vitesse: 1.3,
  /** Cotisations sur la prime (les mêmes que la paie). */
  salariales: 0.22,
  patronales: 0.42,
};
/** Le cortège tourne en ovale autour de la table, en travers du chemin du contrôleur (z ≈ 7). */
export const CENTRE = { x: -9, z: 5 };
export const RX = 5;
export const RZ = 3;
export const PORTEE_TABLE = 2.8;
