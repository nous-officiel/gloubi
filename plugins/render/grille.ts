/**
 * Tri spatial des formes immobiles, pour que Babylon n'examine pas, à chaque image, chacun des
 * milliers d'objets du décor.
 *
 * Babylon passe en revue tous les meshes de la scène à chaque image (matrice, boîte englobante,
 * champ de la caméra) : avec ~3 300 meshes, c'était le premier poste de l'image côté processeur.
 * Les formes figées (le décor) sont rangées dans des cases (24 m, ou 120 m pour les gros morceaux) ; on teste d'abord la boîte
 * de chaque case contre le champ de la caméra, et seules les formes des cases visibles sont
 * proposées à Babylon. Tout le reste (formes qui bougent, meshes des autres plugins) lui est
 * proposé comme avant : rien ne disparaît.
 *
 * Les meshes des autres plugins que leur plugin a figés (`freezeWorldMatrix` : il ne les bougera
 * plus) y entrent aussi, à la passe de `balayer()` ; dégelés, ils en ressortent à la suivante.
 * Les très gros (mer, dessous d'île) restent proposés à chaque image : une case qui les
 * contiendrait serait toujours en vue.
 *
 * Seul l'affichage de la caméra est concerné : la carte d'ombres et le picking ont leurs propres
 * listes (un objet derrière soi projette toujours son ombre devant).
 */
import type { AbstractMesh, Plane, Scene } from "@babylonjs/core";

/** Côté des cases (m) : petites pour le petit décor, grandes pour les gros morceaux (terrain). */
const GRILLES = [24, 120];
/** Au-delà de ce rayon (m), un mesh n'entre dans aucune case. */
const TROP_GROS = 150;

interface Case {
  membres: Set<AbstractMesh>;
  min: [number, number, number];
  max: [number, number, number];
}

export function grilleDeFormes(scene: Scene) {
  /**
   * Sources cachées des instances : jamais proposées (elles ne se dessinent pas, et Babylon les
   * active de lui-même quand une de leurs instances est visible).
   */
  const sources = new WeakSet<AbstractMesh>();
  const cases = new Map<string, Case>();
  const caseDe = new Map<AbstractMesh, Case>();
  const tropGros = new WeakSet<AbstractMesh>();
  const sortir = (m: AbstractMesh) => {
    const c = caseDe.get(m);
    if (!c) return;
    c.membres.delete(m);
    caseDe.delete(m);
  };
  let autres: AbstractMesh[] = [];
  let autresAJour = false;
  const invalider = () => void (autresAJour = false);
  scene.onNewMeshAddedObservable.add(invalider);
  scene.onMeshRemovedObservable.add((m) => {
    sortir(m);
    invalider();
  });

  const candidats = { data: [] as AbstractMesh[], length: 0 };
  const ajoute = (m: AbstractMesh) => {
    candidats.data[candidats.length++] = m;
  };

  const dansLeChamp = (c: Case, plans: Plane[]) => {
    for (const p of plans) {
      const n = p.normal;
      // Coin de la boîte le plus « devant » ce plan : s'il est derrière, toute la boîte l'est.
      const x = n.x >= 0 ? c.max[0] : c.min[0];
      const y = n.y >= 0 ? c.max[1] : c.min[1];
      const z = n.z >= 0 ? c.max[2] : c.min[2];
      if (n.x * x + n.y * y + n.z * z + p.d < 0) return false;
    }
    return true;
  };


  let actif = true;
  const original = scene.getActiveMeshCandidates.bind(scene);
  scene.getActiveMeshCandidates = () => {
    const plans = scene.frustumPlanes;
    if (!actif || !plans || plans.length < 6) return original();
    if (!autresAJour) {
      autres = scene.meshes.filter((m) => !sources.has(m) && !caseDe.has(m));
      autresAJour = true;
    }
    candidats.length = 0;
    for (const m of autres) ajoute(m);
    for (const c of cases.values()) if (c.membres.size && dansLeChamp(c, plans)) for (const m of c.membres) ajoute(m);
    return candidats as never;
  };

  return {
    /** Une source d'instances, cachée. */
    source(m: AbstractMesh) {
      sources.add(m);
      invalider();
    },
    /** La forme est figée (ne bouge plus) : on la range dans sa case. */
    ranger(m: AbstractMesh) {
      sortir(m);
      m.computeWorldMatrix(true);
      const info = m.getBoundingInfo();
      if (info.boundingSphere.radiusWorld > TROP_GROS) {
        tropGros.add(m);
        return invalider();
      }
      const b = info.boundingBox;
      const lo = b.minimumWorld;
      const hi = b.maximumWorld;
      const g = info.boundingSphere.radiusWorld < GRILLES[0]! ? GRILLES[0]! : GRILLES[1]!;
      const cle = `${g}:${Math.floor((lo.x + hi.x) / 2 / g)},${Math.floor((lo.y + hi.y) / 2 / g)},${Math.floor((lo.z + hi.z) / 2 / g)}`;
      let c = cases.get(cle);
      if (!c) cases.set(cle, (c = { membres: new Set(), min: [lo.x, lo.y, lo.z], max: [hi.x, hi.y, hi.z] }));
      c.membres.add(m);
      c.min[0] = Math.min(c.min[0], lo.x);
      c.min[1] = Math.min(c.min[1], lo.y);
      c.min[2] = Math.min(c.min[2], lo.z);
      c.max[0] = Math.max(c.max[0], hi.x);
      c.max[1] = Math.max(c.max[1], hi.y);
      c.max[2] = Math.max(c.max[2], hi.z);
      caseDe.set(m, c);
      invalider();
    },
    /** La forme bouge à nouveau (ou disparaît) : proposée à chaque image comme les autres. */
    sortir(m: AbstractMesh) {
      if (!caseDe.has(m)) return;
      sortir(m);
      invalider();
    },
    /**
     * À appeler de temps en temps (une fois par seconde) : range les meshes figés des autres
     * plugins, ressort ceux qu'on a dégelés. `nos` : les formes, que l'appelant range lui-même.
     */
    balayer(nos: (m: AbstractMesh) => boolean) {
      for (const m of scene.meshes) {
        if (sources.has(m) || nos(m)) continue;
        const range = caseDe.has(m);
        const fige = m.isWorldMatrixFrozen && !m.alwaysSelectAsActiveMesh && !m.infiniteDistance && !tropGros.has(m);
        if (fige && !range) this.ranger(m);
        else if (!fige && range) this.sortir(m);
      }
    },
    /** Pour comparer (console : gloubi.plugins…) ou en cas de doute : tout proposer comme Babylon. */
    set actif(v: boolean) {
      actif = v;
    },
    get actif() {
      return actif;
    },
  };
}
