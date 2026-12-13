/**
 * L'enclos du Village, sur l'Île Sauvage : c'est là qu'attendent les bestioles qu'on ne porte pas
 * sur soi (on n'en garde que trois, voir `EQUIPE_MAX`), et là qu'on compose son équipe. Où il
 * est, et qui en est assez près : partagé par le serveur (qui juge) et le client (qui dessine).
 */
import { hauteur, LIEUX, MER } from "../ile-sauvage/terrain.js";
import { surPlanete, type Vec } from "../physics/planete.js";

/** Rayon de la barrière (m), et distance à son centre d'où l'on peut changer d'équipe. */
export const ENCLOS_R = 5.5;
export const ENCLOS_PORTEE = 11;

const village = LIEUX.find((l) => l.sorte === "village");
/** Son centre sur la carte plate de l'île : au bord du Village, entre deux maisons. */
export const ENCLOS_CARTE = {
  x: (village?.x ?? 0) + Math.cos((140 * Math.PI) / 180) * 31,
  z: (village?.z ?? 0) + Math.sin((140 * Math.PI) / 180) * 31,
};
/** Un point de l'enclos (dx, dz depuis son centre, sur la carte), posé sur le sol, dans le monde. */
export function pointEnclos<T extends Vec>(dx: number, dz: number, out: T, dessus = 0): T {
  const x = ENCLOS_CARTE.x + dx;
  const z = ENCLOS_CARTE.z + dz;
  return surPlanete(x, MER + Math.max(0, hauteur(x, z)) + dessus, z, out);
}
const centre = pointEnclos(0, 0, { x: 0, y: 0, z: 0 });
/** Assez près de l'enclos pour y composer son équipe ? */
export const presDeLEnclos = (p: Vec) => Math.hypot(p.x - centre.x, p.y - centre.y, p.z - centre.z) < ENCLOS_PORTEE;
