import { Color3, LoadAssetContainerAsync, type Material, MeshBuilder, PointLight, Quaternion, StandardMaterial, TransformNode, Vector3, type AssetContainer, type InstantiatedEntries, type Mesh } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose } from "@gloubi/client/context";
import "./types.js";

type Shape = { kind: string; sx: number; sy: number; sz: number; color: string; glow: number };

function buildMesh(ctx: ClientContext, name: string, s: Shape): Mesh {
  const scene = ctx.scene;
  switch (s.kind) {
    case "sphere":
      return MeshBuilder.CreateSphere(name, { diameter: s.sx, segments: 16 }, scene);
    case "ellipsoid":
      return MeshBuilder.CreateSphere(name, { diameterX: s.sx, diameterY: s.sy, diameterZ: s.sz, segments: 16 }, scene);
    case "cylinder":
      return MeshBuilder.CreateCylinder(name, { diameter: s.sx, height: s.sy, tessellation: 32 }, scene);
    case "cone":
      return MeshBuilder.CreateCylinder(name, { diameterBottom: s.sx, diameterTop: Math.max(0, s.sz), height: s.sy, tessellation: 32 }, scene);
    case "torus":
      return MeshBuilder.CreateTorus(name, { diameter: s.sx, thickness: s.sy, tessellation: 32 }, scene);
    default:
      return MeshBuilder.CreateBox(name, { width: s.sx, height: s.sy, depth: s.sz }, scene);
  }
}

function createMesh(ctx: ClientContext, id: string, s: Shape): Mesh {
  const mesh = buildMesh(ctx, `shape-${id}`, s);
  const mat = new StandardMaterial(`shape-mat-${id}`, ctx.scene);
  mat.diffuseColor = Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#cccccc");
  mat.specularColor.set(0.08, 0.08, 0.08); // mat, pas plastique
  const glow = Math.min(1, Math.max(0, s.glow || 0));
  if (glow > 0) mat.emissiveColor = mat.diffuseColor.scale(glow);
  mesh.material = mat;
  mesh.rotationQuaternion = new Quaternion();
  return mesh;
}

export default function setup(ctx: ClientContext) {
  const modeles3d = setupModeles(ctx);
  const lumieres = setupLumieres(ctx);
  const shapes = ctx.component("shape");
  const transforms = ctx.component("transform");
  const meshes = new Map<string, { mesh: Mesh; key: string }>();
  const keyOf = (s: Shape) => `${s.kind}|${s.sx}|${s.sy}|${s.sz}|${s.color}|${s.glow}`;

  const drop = (id: string) => {
    meshes.get(id)?.mesh.material?.dispose();
    meshes.get(id)?.mesh.dispose();
    meshes.delete(id);
  };
  shapes.onRemove((_s, id) => drop(id));

  // Chaque mesh est à la pose donnée par le cœur : prédite pour le joueur local,
  // interpolée entre deux états serveur pour tout le reste.
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  ctx.onFrame((dt) => {
    for (const [id, s] of shapes.entries()) {
      const tr = transforms.get(id);
      if (!tr) continue;
      let entry = meshes.get(id);
      // (Re)crée le mesh s'il n'existe pas ou si la forme a changé.
      if (!entry || entry.key !== keyOf(s)) {
        entry?.mesh.material?.dispose();
        entry?.mesh.dispose();
        entry = { mesh: createMesh(ctx, id, s), key: keyOf(s) };
        meshes.set(id, entry);
      }
      const p = ctx.pose(id, pose) ?? tr;
      entry.mesh.position.set(p.x, p.y, p.z);
      entry.mesh.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw);
    }
    // Filet de sécurité : rien ne doit survivre à son entité.
    for (const id of meshes.keys()) if (!shapes.get(id) || !transforms.get(id)) drop(id);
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
function setupModeles(ctx: ClientContext): (dtMs: number) => void {
  const urls = new Map<string, string>();
  ctx.on("render:modele", ({ nom, url }) => void urls.set(nom, url));
  const modeles = ctx.component("modele");
  const transforms = ctx.component("transform");
  const conteneurs = new Map<string, AssetContainer | "charge" | "rate">();
  const vus = new Map<string, { nom: string; racine: TransformNode; pivot: TransformNode; copie: InstantiatedEntries }>();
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
    v.copie.dispose();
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
        v = { nom: m.nom, racine, pivot, copie };
        vus.set(id, v);
      }
      const p = ctx.pose(id, pose) ?? tr;
      v.racine.position.set(p.x, p.y, p.z);
      v.racine.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw);
      v.racine.scaling.setAll(m.echelle || 1);
      v.pivot.position.y = (m.dy || 0) / (m.echelle || 1);
      if (m.tourne) v.pivot.rotation.y += (m.tourne * dt) / 1000;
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
