import { type AbstractMesh, Color3, type InstancedMesh, LoadAssetContainerAsync, type Material, MeshBuilder, PointLight, Quaternion, StandardMaterial, TransformNode, Vector3, type AssetContainer, type InstantiatedEntries, type Mesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose } from "@gloubi/client/context";
import { grilleDeFormes } from "./grille.js";
import "./types.js";

type Shape = { kind: string; sx: number; sy: number; sz: number; color: string; glow: number };

/**
 * Les formes sont dessinées par instances : une géométrie « unité » par sorte de forme et par
 * matériau (couleur, lueur), cachée, et pour chaque entité une instance mise à l'échelle. Babylon
 * dessine alors toutes les instances visibles d'une même source en un seul appel, dans l'image,
 * la carte d'ombres et le halo. Le monde compte ~1 500 formes mais ~200 sources : c'était
 * 1 300 appels de dessin par image (voir `pnpm bench:client`).
 */
type Gabarit = { cle: string; echelle: [number, number, number] };

/** Géométrie unité et mise à l'échelle qui redonnent la forme demandée. */
function gabarit(s: Shape): Gabarit {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  switch (s.kind) {
    case "sphere":
      return { cle: "sphere", echelle: [s.sx, s.sx, s.sx] };
    case "ellipsoid":
      return { cle: "ellipsoid", echelle: [s.sx, s.sy, s.sz] };
    case "cylinder":
      return { cle: "cylinder", echelle: [s.sx, s.sy, s.sx] };
    case "cone":
      // Le rapport haut/bas change la géométrie : une source par rapport (arrondi au centième).
      return { cle: `cone:${s.sx > 0 ? r2(Math.max(0, s.sz) / s.sx) : 0}`, echelle: [s.sx, s.sy, s.sx] };
    case "torus":
      return { cle: `torus:${s.sx > 0 ? r2(s.sy / s.sx) : 0.1}`, echelle: [s.sx, s.sx, s.sx] };
    default:
      return { cle: "box", echelle: [s.sx, s.sy, s.sz] };
  }
}

function construireUnite(ctx: ClientContext, name: string, cle: string): Mesh {
  const scene = ctx.scene;
  const [kind, param] = cle.split(":");
  const k = Number(param);
  switch (kind) {
    case "sphere":
    case "ellipsoid":
      return MeshBuilder.CreateSphere(name, { diameter: 1, segments: 16 }, scene);
    case "cylinder":
      return MeshBuilder.CreateCylinder(name, { diameter: 1, height: 1, tessellation: 32 }, scene);
    case "cone":
      return MeshBuilder.CreateCylinder(name, { diameterBottom: 1, diameterTop: k, height: 1, tessellation: 32 }, scene);
    case "torus":
      return MeshBuilder.CreateTorus(name, { diameter: 1, thickness: k, tessellation: 32 }, scene);
    default:
      return MeshBuilder.CreateBox(name, { size: 1 }, scene);
  }
}

/**
 * Un matériau par couleur (et lueur), partagé par toutes les formes qui la portent : des milliers
 * de matériaux identiques coûtaient cher à chaque image (préparation, liaison des uniformes).
 */
const materiaux = new Map<string, StandardMaterial>();
function cleMateriau(s: Shape): string {
  const couleur = /^#[0-9a-f]{6}$/i.test(s.color) ? s.color.toLowerCase() : "#cccccc";
  const glow = Math.min(1, Math.max(0, s.glow || 0));
  return `${couleur}|${glow}`;
}
function materiau(ctx: ClientContext, cle: string): StandardMaterial {
  let mat = materiaux.get(cle);
  if (mat) return mat;
  const [couleur, g] = cle.split("|");
  const glow = Number(g);
  mat = new StandardMaterial(`shape-mat-${cle}`, ctx.scene);
  mat.diffuseColor = Color3.FromHexString(couleur!);
  mat.specularColor.set(0.08, 0.08, 0.08); // mat, pas plastique
  if (glow > 0) mat.emissiveColor = mat.diffuseColor.scale(glow);
  materiaux.set(cle, mat);
  mat.onDisposeObservable.add(() => void materiaux.delete(cle));
  return mat;
}

/** Sources cachées, une par (géométrie unité, matériau). Leurs instances portent le nom `shape-<id>`. */
const sources = new Map<string, Mesh>();
let grille: ReturnType<typeof grilleDeFormes> | undefined;
function source(ctx: ClientContext, cleForme: string, cleMat: string): Mesh {
  const cle = `${cleForme}#${cleMat}`;
  let m = sources.get(cle);
  if (m && !m.isDisposed()) return m;
  m = construireUnite(ctx, `forme-source-${cle}`, cleForme);
  m.material = materiau(ctx, cleMat);
  m.isVisible = false; // la source ne se dessine pas, ses instances si
  m.isPickable = false;
  // Ellipsoïdes et cônes sont étirés : il faut la vraie matrice des normales pour l'éclairage.
  if (cleForme === "ellipsoid" || cleForme.startsWith("cone")) m.scaling.set(1, 1.0001, 1);
  m.freezeWorldMatrix();
  grille?.source(m);
  sources.set(cle, m);
  return m;
}

/** Instances des formes : rangées dans la grille par ce plugin lui-même (voir `ranger`). */
const formes = new WeakSet<AbstractMesh>();
function createMesh(ctx: ClientContext, id: string, s: Shape): InstancedMesh {
  const g = gabarit(s);
  const inst = source(ctx, g.cle, cleMateriau(s)).createInstance(`shape-${id}`);
  formes.add(inst);
  inst.scaling.set(g.echelle[0] || 1e-3, g.echelle[1] || 1e-3, g.echelle[2] || 1e-3);
  inst.rotationQuaternion = new Quaternion();
  return inst;
}

const memeForme = (a: Shape, b: Shape) =>
  a.kind === b.kind && a.sx === b.sx && a.sy === b.sy && a.sz === b.sz && a.color === b.color && a.glow === b.glow;

/** Après tant d'images sans bouger, une forme est figée (plus aucun calcul de matrice pour elle). */
const IMMOBILE = 30;

export default function setup(ctx: ClientContext) {
  grille = grilleDeFormes(ctx.scene);
  // Babylon cherche l'objet sous la souris à chaque mouvement (un rayon contre ~3 000 meshes,
  // ~2 ms par mouvement chez un joueur) pour des événements que personne n'écoute. La position
  // de la souris (scene.pointerX/Y) reste à jour ; un clic cherche toujours, et `scene.pick`
  // aussi quand un plugin l'appelle.
  ctx.scene.skipPointerMovePicking = true;
  const modeles3d = setupModeles(ctx, grille);
  const lumieres = setupLumieres(ctx);
  const shapes = ctx.component("shape");
  const transforms = ctx.component("transform");
  /** `brut` : le transform reçu du serveur la dernière fois qu'on l'a lu (x y z qx qy qz qw). */
  type Entree = { mesh: InstancedMesh; forme: Shape; immobile: number; brut: Float64Array };
  const meshes = new Map<string, Entree>();

  // La source et le matériau sont partagés : on ne jette que l'instance.
  const drop = (id: string) => {
    const e = meshes.get(id);
    if (e) grille!.sortir(e.mesh);
    e?.mesh.dispose();
    meshes.delete(id);
  };
  shapes.onRemove((_s, id) => drop(id));

  // Chaque mesh est à la pose donnée par le cœur : prédite pour le joueur local,
  // interpolée entre deux états serveur pour tout le reste. Une forme qui ne bouge plus
  // (le décor, presque tout le monde) n'est plus touchée, puis figée : c'était le plus gros
  // coût d'une image (voir la trace de perf).
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  let balayage = 0;
  ctx.onFrame((dt) => {
    for (const [id, s] of shapes.entries()) {
      const tr = transforms.get(id);
      if (!tr) continue;
      let entry = meshes.get(id);
      // (Re)crée le mesh s'il n'existe pas ou si la forme a changé.
      if (!entry || !memeForme(entry.forme, s)) {
        if (entry) grille!.sortir(entry.mesh);
        entry?.mesh.dispose();
        entry = { mesh: createMesh(ctx, id, s), forme: { ...s }, immobile: 0, brut: new Float64Array(7) };
        meshes.set(id, entry);
      }
      // Décor figé dont le serveur n'a rien changé : rien à faire, sans même demander sa pose
      // (des milliers de lectures du tampon d'interpolation par image sinon).
      const b = entry.brut;
      const memeBrut = b[0] === tr.x && b[1] === tr.y && b[2] === tr.z && b[3] === tr.qx && b[4] === tr.qy && b[5] === tr.qz && b[6] === tr.qw;
      if (entry.immobile >= IMMOBILE && memeBrut && id !== ctx.selfId) continue;
      if (!memeBrut) {
        b[0] = tr.x;
        b[1] = tr.y;
        b[2] = tr.z;
        b[3] = tr.qx;
        b[4] = tr.qy;
        b[5] = tr.qz;
        b[6] = tr.qw;
        // Il a bougé côté serveur : on suit sa pose (interpolée) jusqu'à ce qu'elle se pose.
        if (entry.immobile >= IMMOBILE) entry.immobile = 0;
      }
      const p = ctx.pose(id, pose) ?? tr;
      const m = entry.mesh;
      const pos = m.position;
      const rot = m.rotationQuaternion!;
      if (pos.x !== p.x || pos.y !== p.y || pos.z !== p.z || rot.x !== p.qx || rot.y !== p.qy || rot.z !== p.qz || rot.w !== p.qw) {
        if (m.isWorldMatrixFrozen) {
          m.unfreezeWorldMatrix();
          grille!.sortir(m);
        }
        pos.set(p.x, p.y, p.z);
        rot.set(p.qx, p.qy, p.qz, p.qw);
        entry.immobile = 0;
      } else if (entry.immobile < IMMOBILE && ++entry.immobile === IMMOBILE) {
        m.freezeWorldMatrix();
        grille!.ranger(m); // le décor : rangé par case, examiné seulement si la case est en vue
      }
    }
    // Filet de sécurité : rien ne doit survivre à son entité.
    for (const id of meshes.keys()) if (!shapes.get(id) || !transforms.get(id)) drop(id);
    // Une fois par seconde : le décor figé des autres plugins (et des modèles 3D) entre dans la grille.
    if ((balayage -= dt) <= 0) {
      balayage = 1000;
      grille!.balayer((m) => formes.has(m));
    }
    modeles3d(dt);
    lumieres(dt);
    // La caméra suit le joueur local, sans retard : sa pose est prédite.
    const self = meshes.get(ctx.selfId);
    if (self) ctx.camera.target.copyFrom(self.mesh.position);
  });
}

/**
 * Composant `modele` : un .glb chargé une fois par nom, copié (instances) pour chaque entité.
 * Renvoie la fonction à appeler à chaque image.
 */
function setupModeles(ctx: ClientContext, grille: ReturnType<typeof grilleDeFormes>): (dtMs: number) => void {
  const urls = new Map<string, string>();
  ctx.on("render:modele", ({ nom, url }) => void urls.set(nom, url));
  const modeles = ctx.component("modele");
  const transforms = ctx.component("transform");
  const conteneurs = new Map<string, AssetContainer | "charge" | "rate">();
  type Vu = { nom: string; racine: TransformNode; pivot: TransformNode; copie: InstantiatedEntries; immobile: number; fige: boolean };
  const vus = new Map<string, Vu>();
  /** Tout le modèle figé d'un coup (parents d'abord) : la grille le range au prochain balayage. */
  const figer = (v: Vu) => {
    v.fige = true;
    v.racine.computeWorldMatrix(true);
    v.racine.freezeWorldMatrix();
    for (const n of v.racine.getDescendants(false)) (n as TransformNode).freezeWorldMatrix?.();
  };
  const degeler = (v: Vu) => {
    v.fige = false;
    v.racine.unfreezeWorldMatrix();
    for (const n of v.racine.getDescendants(false)) {
      (n as TransformNode).unfreezeWorldMatrix?.();
      grille.sortir(n as AbstractMesh); // sans attendre le balayage : il bouge, il doit rester vu
    }
  };
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };

  const conteneur = (nom: string): AssetContainer | undefined => {
    const c = conteneurs.get(nom);
    if (c) return typeof c === "string" ? undefined : c;
    const url = urls.get(nom);
    if (!url) return undefined; // pas encore annoncé par son plugin
    conteneurs.set(nom, "charge");
    LoadAssetContainerAsync(url, ctx.scene)
      .then((ct) => void conteneurs.set(nom, ct))
      .catch((e: unknown) => {
        conteneurs.set(nom, "rate");
        ctx.log(`modèle « ${nom} » illisible :`, String(e));
      });
    return undefined;
  };
  const jeter = (id: string) => {
    const v = vus.get(id);
    if (!v) return;
    v.copie.dispose(); // la grille oublie d'elle-même les meshes retirés de la scène
    v.pivot.dispose();
    v.racine.dispose();
    vus.delete(id);
  };

  return (dt) => {
    for (const [id, m] of modeles.entries()) {
      const tr = transforms.get(id);
      if (!tr) continue;
      let v = vus.get(id);
      if (v && v.nom !== m.nom) {
        jeter(id);
        v = undefined;
      }
      if (!v) {
        const ct = conteneur(m.nom);
        if (!ct) continue;
        const racine = new TransformNode(`modele-${id}`, ctx.scene);
        racine.rotationQuaternion = new Quaternion();
        const pivot = new TransformNode(`modele-pivot-${id}`, ctx.scene);
        pivot.parent = racine;
        const copie = ct.instantiateModelsToScene((n) => `${n}-${id}`, false, { doNotInstantiate: false });
        for (const n of copie.rootNodes) n.parent = pivot;
        v = { nom: m.nom, racine, pivot, copie, immobile: 0, fige: false };
        vus.set(id, v);
      }
      const p = ctx.pose(id, pose) ?? tr;
      const r = v.racine;
      const q = r.rotationQuaternion!;
      const e = m.echelle || 1;
      const dy = (m.dy || 0) / e;
      // Ne toucher qu'à ce qui change : un modèle immobile est figé (plus aucun calcul de matrice),
      // comme les formes. Un modèle qui tourne sur lui-même ne l'est jamais.
      const bouge = r.position.x !== p.x || r.position.y !== p.y || r.position.z !== p.z || q.x !== p.qx || q.y !== p.qy || q.z !== p.qz || q.w !== p.qw || r.scaling.x !== e || v.pivot.position.y !== dy || !!m.tourne;
      if (bouge) {
        if (v.fige) degeler(v);
        v.immobile = 0;
        r.position.set(p.x, p.y, p.z);
        q.set(p.qx, p.qy, p.qz, p.qw);
        r.scaling.setAll(e);
        v.pivot.position.y = dy;
        if (m.tourne) v.pivot.rotation.y += (m.tourne * dt) / 1000;
      } else if (!v.fige && ++v.immobile >= IMMOBILE) figer(v);
    }
    for (const id of vus.keys()) if (!modeles.get(id) || !transforms.get(id)) jeter(id);
  };
}

/** Combien de lumières `lumiere` éclairent en même temps (les plus proches de la caméra). */
const LAMPES = 6;
/** Lumières par matériau : le ciel, le soleil, nos lampes, et de la marge pour celles des autres. */
const PAR_MATERIAU = LAMPES + 4;

/**
 * Composant `lumiere` : un petit groupe de vraies lumières (PointLight), toujours les mêmes,
 * posées à chaque instant sur les sources les plus proches de la caméra. Les allumer et les
 * éteindre ferait recompiler les matériaux (saccades) : on joue seulement sur leur intensité.
 */
function setupLumieres(ctx: ClientContext): (dtMs: number) => void {
  const { scene } = ctx;
  const sources = ctx.component("lumiere");
  const transforms = ctx.component("transform");
  let nuit = 1; // sans le plugin ciel : toujours allumées
  ctx.on("ciel:heure", (h) => void (nuit = h.nuit));

  // Chaque matériau doit accepter assez de lumières (4 par défaut dans Babylon).
  const ouvre = (m: Material) => {
    const mm = m as Material & { maxSimultaneousLights?: number };
    if (typeof mm.maxSimultaneousLights === "number" && mm.maxSimultaneousLights < PAR_MATERIAU) mm.maxSimultaneousLights = PAR_MATERIAU;
  };
  scene.materials.forEach(ouvre);
  scene.onNewMaterialAddedObservable.add(ouvre);

  const lampes = Array.from({ length: LAMPES }, (_, i) => {
    const l = new PointLight(`lumiere-${i}`, Vector3.Zero(), scene);
    l.intensity = 0;
    l.specular = new Color3(0.15, 0.15, 0.15);
    return { l, id: "", force: 0, fondu: 0 };
  });
  const couleur = new Color3();
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  let choix = 0;
  let temps = 0;

  // Le jour, les lampes sont éteintes pour de bon (aucun coût) ; on ne bascule qu'à l'aube et
  // au crépuscule, car chaque bascule fait recompiler les matériaux.
  let actives = true;
  const bascule = (on: boolean) => {
    if (on === actives) return;
    actives = on;
    for (const x of lampes) x.l.setEnabled(on);
  };

  return (dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    let jour = nuit < 0.1;
    if (jour) for (const [, s] of sources.entries()) if (!s.nuit) {
      jour = false;
      break;
    }
    bascule(!jour);
    if (jour) return;
    // Deux fois par seconde : quelles sources méritent une vraie lumière ?
    if ((choix -= dt) <= 0) {
      choix = 0.5;
      const c = ctx.camera.target;
      const proches: Array<[string, number]> = [];
      for (const [id, s] of sources.entries()) {
        const t = transforms.get(id);
        if (!t || s.intensite <= 0 || (s.nuit && nuit < 0.15)) continue;
        const d = Math.hypot(t.x - c.x, t.y + s.dy - c.y, t.z - c.z) - s.portee;
        if (d < 40) proches.push([id, d]);
      }
      proches.sort((a, b) => a[1] - b[1]);
      const gardes = new Set(proches.slice(0, LAMPES).map(([id]) => id));
      // Une lampe dont la source reste dans le lot la garde ; les autres s'éteignent puis changent.
      const libres = lampes.filter((x) => !gardes.has(x.id));
      const deja = new Set(lampes.map((x) => x.id));
      for (const id of gardes) {
        if (deja.has(id)) continue;
        const x = libres.shift();
        if (x) x.id = id;
        if (x) x.fondu = 0;
      }
      for (const x of libres) x.id = "";
    }
    for (const x of lampes) {
      const s = x.id ? sources.get(x.id) : undefined;
      const p = x.id ? ctx.pose(x.id, pose) ?? transforms.get(x.id) : undefined;
      if (!s || !p) {
        x.l.intensity = 0;
        continue;
      }
      x.fondu = Math.min(1, x.fondu + dt * 2.5);
      x.l.position.set(p.x, p.y + s.dy, p.z);
      x.l.range = s.portee;
      couleur.copyFrom(Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(s.couleur) ? s.couleur : "#ffd59a"));
      x.l.diffuse.copyFrom(couleur);
      const flamme = s.vacille ? 0.82 + 0.18 * Math.sin(temps * 13 + x.l.position.x) * Math.sin(temps * 7.3) : 1;
      x.l.intensity = s.intensite * x.fondu * flamme * (s.nuit ? Math.min(1, nuit * 1.3) : 1);
    }
  };
}
