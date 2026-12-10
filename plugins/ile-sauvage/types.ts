declare module "@gloubi/shared" {
  interface GameEvents {
    /**
     * Côté serveur, à la construction de chaque maison de l'île, avant ses meubles. Repère de la
     * maison : origine au centre du rez-de-chaussée (x, y, z), lacet `rot`, porte vers +z local,
     * largeur `w` (x) et profondeur `d` (z) aux axes des murs (épaisseur 0,3 m), `etages`
     * niveaux de `etage` m. Un écouteur qui meuble la maison met `meublee` à true (sinon l'île
     * pose ses meubles à elle) et peut déplacer `table`, où l'île pose un butin (y = hauteur).
     * Escalier (si 2 étages) : le long du mur gauche, x < -w/2 + 2.
     * Ce repère est sur la carte plate de l'île : pose chaque meuble sur la planète avec
     * `repere({ x, y, z }).versPlanete(t)` (physics/planete.ts), comme les murs.
     */
    "ile-sauvage:maison": {
      x: number;
      y: number;
      z: number;
      rot: number;
      w: number;
      d: number;
      etages: number;
      etage: number;
      meublee: boolean;
      table: { x: number; z: number; y: number };
    };
  }
}
export {};
