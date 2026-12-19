import type { PhysicsBody } from "@babylonjs/core";

/**
 * Ce que reçoit un conducteur (événement `physics:conducteur`) pour un corps piloté, à un pas.
 * Le même objet resservi à chaque appel : n'en garde rien.
 */
export interface Conduite {
  /** L'entité (elle a `body` et `move`). */
  id: string;
  /** Son corps Havok : lis sa position et sa rotation (`body.transformNode`), impose ses vitesses. */
  body: PhysicsBody;
  /** Durée du pas (s). */
  dt: number;
  /** Appui sur saut à ce pas. */
  saut: boolean;
  /**
   * Côté client, pour le joueur local : toutes ses entrées de ce pas (`entree.move`, les tiennes…),
   * y compris quand la prédiction rejoue un pas. Côté serveur : undefined, lis `ctx.input(nom, id)`.
   * Côté client, pour un autre joueur simulé parce qu'il est tout près : undefined aussi (on ne
   * connaît pas ses entrées : laisse-le sur sa lancée).
   */
  entree?: Readonly<Record<string, unknown>>;
}

declare module "@gloubi/shared" {
  interface Components {
    /**
     * Corps physique. `shape` : "box" (sx, sy, sz = dimensions) | "sphere" (sx = diamètre)
     * | "capsule" (sx = diamètre, sy = longueur totale le long de l'axe Y local, bouts compris)
     * | "cylinder" (sx = diamètre, sy = hauteur, axe Y local).
     * `mass` 0 = immobile (sol, murs). `lockRotation` : ne tourne jamais (personnages).
     * Filtres de collision (masques de bits) : deux corps se touchent si
     * `a.layers & b.collidesWith` et `b.layers & a.collidesWith` sont non nuls.
     * Par défaut tout le monde est sur la couche 1 et touche tout.
     * `kinematic` (avec mass 0) : objet qui bouge parce qu'un plugin modifie son `transform` à
     * chaque tick (plateforme, bras tournant) ; il pousse ce qu'il touche et porte ce qui est dessus.
     * `gravity` : facteur de pesanteur du corps (1 = normal, 0 = flotte, -1 = tombe vers le haut).
     * Il peut changer à tout moment, sans recréer le corps.
     */
    body: {
      shape: string;
      sx: number;
      sy: number;
      sz: number;
      mass: number;
      friction: number;
      restitution: number;
      lockRotation: boolean;
      layers: number;
      collidesWith: number;
      kinematic: boolean;
      gravity: number;
    };
    /**
     * Articulation : attache CETTE entité (qui a un `body`) à l'entité `to` (qui a un `body`).
     * Pivot : `px py pz` dans le repère local de cette entité, `tx ty tz` dans celui de `to`.
     * Rotation : `swing` = angle max de pliage (radians), `twist` = torsion max autour de
     * l'axe Y local de cette entité ; 0 ou moins = libre.
     * Pose de repos : `rx ry rz rw`, la rotation de cette entité dans le repère de `to`. Laissée
     * à 0, le serveur la prend dans la pose du moment où il crée l'articulation et l'écrit ici :
     * les clients (prédiction) articulent ainsi le corps exactement comme lui.
     * Les deux corps ne se touchent plus entre eux.
     * Une seule articulation par entité : de quoi faire des chaînes et des pantins.
     */
    joint: {
      to: string;
      px: number;
      py: number;
      pz: number;
      tx: number;
      ty: number;
      tz: number;
      swing: number;
      twist: number;
      rx: number;
      ry: number;
      rz: number;
      rw: number;
    };
    /**
     * Mouvement d'un corps du joueur (et de ce qui lui est articulé), pour que son client
     * puisse reprendre la simulation exactement là où en est le serveur (prédiction).
     * Vitesse linéaire (vx vy vz, m/s), angulaire (wx wy wz, rad/s), et vol après un
     * lancer : `fly` = secondes écoulées (-1 = pas en vol), `fvx fvy fvz` = vitesse horizontale tenue (monde).
     * Saut (voir `Flight` dans sim.ts) : `air` = secondes depuis le sol, `lift` = sol ignoré
     * juste après un saut, `wantJump` = appui gardé en attendant le sol.
     * Posé et lu par le plugin physics seulement.
     */
    motion: {
      vx: number; vy: number; vz: number; wx: number; wy: number; wz: number;
      fly: number; fvx: number; fvy: number; fvz: number; air: number; lift: number; wantJump: number;
    };
  }
  interface GameEvents {
    /** Demande d'impulsion (ex. explosion, saut). Ignoré si l'entité n'a pas de corps. */
    "physics:impulse": { id: string; x: number; y: number; z: number };
    /**
     * Fixe la vitesse d'un corps (tremplin, canon, rebond). Si la vitesse a une composante
     * horizontale, un joueur vole sans contrôle jusqu'à ce qu'il retouche le sol.
     */
    "physics:launch": { id: string; x: number; y: number; z: number };
    /**
     * Un sol en relief, immobile (serveur ET client, pour la prédiction : émets-le des deux
     * côtés avec les mêmes hauteurs). Grille de n × n hauteurs, centrée sur (x, z), de côté
     * `size` m ; `heights[iz * n + ix]` est la hauteur (ajoutée à y) au point
     * (x - size/2 + ix·size/(n-1), z - size/2 + iz·size/(n-1)). Même `id` : remplace le précédent.
     */
    "physics:terrain": { id: string; x: number; y: number; z: number; size: number; n: number; heights: Float32Array };
    /**
     * Un sol immobile fait de triangles quelconques (le relief d'une planète), à émettre des deux
     * côtés comme `physics:terrain`. `positions` : x, y, z de chaque sommet (monde) ; `indices` :
     * trois sommets par triangle. Même `id` : remplace le précédent, et il partage la place des
     * terrains (un `physics:terrain` du même id le remplace aussi).
     */
    "physics:maillage": { id: string; positions: Float32Array; indices: Uint32Array };
    /**
     * Conduire soi-même un corps piloté (un véhicule : bateau, luge…), à la place de la marche et
     * du saut de `move`. À émettre une fois, au setup, côté serveur ET côté client (pour que le
     * joueur soit prédit chez lui) avec le même code des deux côtés. À chaque pas, pour chaque corps
     * dynamique qui a `move`, physics appelle `conduire` juste avant de simuler : rends `false` si
     * ce corps n'est pas à toi (il marche comme d'habitude), ou impose ses vitesses
     * (`body.setLinearVelocity`, `setAngularVelocity`) et rends `true`. La pesanteur s'ajoute
     * ensuite, comme pour tout le monde. Ne garde pas d'état caché : après chaque état du serveur,
     * le client repart de la position, de la rotation et des vitesses du corps (`motion`), rien
     * d'autre. Une exception dans `conduire` retire ce conducteur (physics continue).
     */
    "physics:conducteur": { conduire: (c: Conduite) => boolean };
    /**
     * Lancer de rayon, rempli par le plugin physics pendant l'appel à emit : après
     * `ctx.emit("physics:raycast", q)`, `q.hit` dit ce qui a été touché en premier (rien :
     * undefined). `hit.id` : l'entité touchée ("" pour un terrain). `ignore` : entités à traverser.
     * Côté client, ne voit que ce qui est simulé localement (le décor, et ce qui bouge autour).
     */
    "physics:raycast": {
      from: { x: number; y: number; z: number };
      to: { x: number; y: number; z: number };
      ignore?: string[];
      hit?: { id: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; distance: number };
    };
  }
}
export {};
