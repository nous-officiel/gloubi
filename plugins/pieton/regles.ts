/**
 * Quand est-on piéton ? Partagé par server.ts (qui décide) et les tests.
 *
 * Les hauteurs sont comptées « à plat » (`aplatir`, plugin physics) : la Place est à 0, la mer de
 * l'Île Sauvage à -150, ses plus hauts sommets vers -57.
 */

/** Sous cette hauteur, on a quitté les îles flottantes : on peut se changer en piéton. */
export const SOUS_LES_ILES = -50;
/** Au-dessus, on est remonté (Rayon du phare, réapparition) : on redevient un peep. */
export const REMONTE = -40;
/** On se change quand le sol est à moins de tant de mètres sous soi (le parachute s'ouvre seul à 35 m). */
export const SOL_PROCHE = 25;
/** Filet de sécurité : sous cette hauteur (15 m au-dessus de la mer), on se change même sans sol dessous. */
export const TOUT_EN_BAS = -135;

/**
 * Faut-il être piéton ? `hauteur` : à plat ; `sol` : distance du sol sous le joueur (Infinity si
 * rien à portée). Entre SOUS_LES_ILES et REMONTE, on reste ce qu'on est.
 * `surPlanete` faux : une salle hors du monde (celles du boss), où l'on reste un peep.
 */
export function doitMarcher(pieton: boolean, hauteur: number, sol: number, surPlanete = true): boolean {
  if (!surPlanete) return false;
  if (pieton) return hauteur < REMONTE;
  return hauteur < TOUT_EN_BAS || (hauteur < SOUS_LES_ILES && sol < SOL_PROCHE);
}
