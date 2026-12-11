/**
 * Le ciel de l'archipel, entièrement côté client (aucun réseau) :
 * - un cycle jour/nuit de 20 minutes (16 min de jour, 4 min de nuit), calé sur l'horloge :
 *   tout le monde voit la même heure (ciel/heure.ts), qu'un plugin peut faire avancer
 *   (`ciel:avancer`, côté serveur : la lune abattue ramène le jour) ;
 * - un dôme dégradé (aube rose, jour bleu, nuit étoilée), un soleil, une lune, des étoiles ;
 * - une mer de nuages sous les îles, des nuages qui dérivent, du brouillard ;
 * - des ombres portées, un halo sur tout ce qui brille (`shape.glow`), des lucioles la nuit.
 *
 * - sur la planète (physics/planete.ts) : le dôme, l'horizon et le soleil suivent le haut local
 *   (`camera.upVector`) : partout, il fait jour 80 % du temps (avant, le soleil était le même pour
 *   toute la planète, et les bords de l'île passaient jusqu'à 60 % du temps dans la nuit) ;
 *   les mers de nuages l'enveloppent.
 *
 * Pour les autres plugins : `ciel.heure()` (0 = minuit, 0.5 = midi) via l'événement
 * client "ciel:heure", émis chaque seconde.
 */
import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  GlowLayer,
  HemisphericLight,
  ImageProcessingConfiguration,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
  type AbstractMesh,
  type Nullable,
} from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../qualite/types.js";
import { directionCube, PLANETE, pole, redresse, surCarte } from "../physics/planete.js";
import { directionSoleil, heureDuJour as heure, instant } from "./heure.js";
import "./types.js";

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Heure du ciel (0 = minuit, 0.25 = aube, 0.5 = midi, 0.75 = crépuscule), chaque seconde. */
    "ciel:heure": { heure: number; nuit: number };
    /**
     * Client, à chaque image : où sont les astres (directions dans le monde, longueur 1) et ce
     * qu'il faut en dessiner. Mets `luneVisible = false` pour cacher la lune du ciel (et dessiner
     * la tienne : plugin lune). `nuit` : 0 en plein jour, 1 en pleine nuit, ici.
     */
    "ciel:astres": { soleil: Vector3; lune: Vector3; luneVisible: boolean; nuit: number };
  }
}

const SHADOW_SIZE = 45; // demi-côté de la zone ombrée autour du joueur

const hex = (h: string) => Color3.FromHexString(h);
const SKY = {
  zenith: { nuit: hex("#050817"), jour: hex("#2f6fd0"), couchant: hex("#2d3a7a") },
  horizon: { nuit: hex("#141a3a"), jour: hex("#a9d6f7"), couchant: hex("#ff8f5a") },
  soleil: { jour: hex("#fff1d6"), couchant: hex("#ffae66") },
  lune: hex("#9fb4ff"),
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: Color3, b: Color3, t: number, out = new Color3()): Color3 => {
  Color3.LerpToRef(a, b, t, out);
  return out;
};

/** Une sphère de rayon `r` autour de la planète, vue des deux côtés, UV = carte de l'île en mètres. */
function coquille(scene: Scene, nom: string, r: number): Mesh {
  const P = PLANETE!;
  const D = 32;
  const m = D + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const d = { x: 0, y: 0, z: 0 };
  const c = { x: 0, y: 0, z: 0 };
  for (let f = 0; f < 6; f++) {
    const base = positions.length / 3;
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) {
        directionCube(f, -1 + (2 * i) / D, -1 + (2 * j) / D, d);
        positions.push(P.x + d.x * r, P.y + d.y * r, P.z + d.z * r);
        surCarte(P.x + d.x * r, P.y + d.y * r, P.z + d.z * r, c, P);
        uvs.push(c.x, c.z);
      }
    }
    for (let j = 0; j < D; j++) {
      for (let i = 0; i < D; i++) {
        const a = base + j * m + i;
        indices.push(a, a + m, a + 1, a + 1, a + m, a + m + 1);
      }
    }
  }
  const data = new VertexData();
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  const normales: number[] = [];
  VertexData.ComputeNormals(positions, indices, normales);
  data.normals = normales;
  const mesh = new Mesh(nom, scene);
  data.applyToMesh(mesh);
  return mesh;
}

/** Petite texture ronde et floue (particules, étoiles, nuages). */
function tache(scene: Scene, name: string, size = 64) {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.6)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

/** Texture de mer de nuages (moutonnements doux, raccordable). */
function texNuages(scene: Scene, graine: number) {
  const N = 512;
  const tex = new DynamicTexture(`ciel-mer-${graine}`, { width: N, height: N }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  g.clearRect(0, 0, N, N);
  let s = graine * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * N;
    const y = rnd() * N;
    const r = 18 + rnd() * 60;
    const a = 0.12 + rnd() * 0.25;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, `rgba(255,255,255,${a})`);
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  tex.hasAlpha = true;
  tex.update();
  tex.wrapU = tex.wrapV = 1; // WRAP
  return tex;
}

export default function setup(ctx: ClientContext) {
  const { scene, camera } = ctx;

  // --- Rendu : tons, brouillard, halo. ----------------------------------------------------------
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = 1.05;
  ip.contrast = 1.2;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = 1.2;
  ip.vignetteColor = new Color4(0.05, 0.02, 0.1, 0);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.003;
  scene.ambientColor = new Color3(0.25, 0.25, 0.3);

  const glow = new GlowLayer("ciel-halo", scene, { mainTextureRatio: 0.5, blurKernelSize: 48 });
  glow.intensity = 0.75;

  // --- Lumières : le ciel (hémisphérique, créée par le cœur) et le soleil (ombres). -------------
  const ambiance = scene.lights.find((l): l is HemisphericLight => l instanceof HemisphericLight) ?? new HemisphericLight("ciel-ambiance", Vector3.Up(), scene);
  const soleil = new DirectionalLight("ciel-soleil", new Vector3(-0.4, -1, -0.3), scene);
  soleil.autoUpdateExtends = false;
  soleil.orthoLeft = soleil.orthoBottom = -SHADOW_SIZE;
  soleil.orthoRight = soleil.orthoTop = SHADOW_SIZE;
  soleil.shadowMinZ = 1;
  soleil.shadowMaxZ = 260;
  const ombres = new ShadowGenerator(2048, soleil);
  ombres.usePercentageCloserFiltering = true;
  ombres.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  ombres.bias = 0.0015;
  ombres.normalBias = 0.02;
  ombres.setDarkness(0.25);

  // Babylon ne trie pas les porteurs d'ombre : sans ce filtre, la carte d'ombres redessinait à
  // chaque image tous les objets du monde (≈ 1 500), même loin hors de la zone ombrée. On ne garde
  // que ceux dont la sphère touche la boîte d'ombre du soleil (voir la trace de perf).
  const visibles: AbstractMesh[] = [];
  const rel = new Vector3();
  const LARGEUR = SHADOW_SIZE * Math.SQRT2; // le carré d'ombre tient dans ce cercle
  const filtrer = (_couche: number, liste: Nullable<readonly AbstractMesh[]>, n: number) => {
    visibles.length = 0;
    if (!liste) return visibles;
    const dir = soleil.direction;
    const lg = dir.length() || 1;
    for (let i = 0; i < n; i++) {
      const m = liste[i]!;
      const sphere = m.getBoundingInfo().boundingSphere;
      sphere.centerWorld.subtractToRef(soleil.position, rel);
      const le = Vector3.Dot(rel, dir) / lg; // profondeur le long du rayon
      const r = sphere.radiusWorld;
      if (le < soleil.shadowMinZ - r || le > soleil.shadowMaxZ + r) continue;
      const travers = Math.sqrt(Math.max(0, rel.lengthSquared() - le * le));
      if (travers <= LARGEUR + r) visibles.push(m);
    }
    return visibles;
  };
  ombres.getShadowMap()!.getCustomRenderList = filtrer;

  // Qualité (plugin qualite, s'il est là) : taille de la carte d'ombres, ombres ou pas, halo.
  ctx.on("qualite:niveau", (q) => {
    glow.isEnabled = q.halo;
    soleil.shadowEnabled = q.ombres > 0;
    if (q.ombres > 0 && ombres.mapSize !== q.ombres) {
      ombres.mapSize = q.ombres; // recrée la carte : on lui remet notre filtre
      ombres.getShadowMap()!.getCustomRenderList = filtrer;
    }
    ombres.filteringQuality = q.ombres >= 2048 ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW;
  });

  // Tout ce que le plugin render affiche porte et reçoit des ombres (sauf les très grands objets :
  // le dessous des îles ne fait pas d'ombre utile et coûterait cher).
  const ombrable = (m: AbstractMesh) => {
    try {
      if (!m.name.startsWith("shape-")) return;
      // Les formes sont des instances : recevoir les ombres se règle sur leur source commune.
      const porteur = (m as AbstractMesh & { sourceMesh?: AbstractMesh }).sourceMesh ?? m;
      porteur.receiveShadows = true;
      m.computeWorldMatrix(true);
      if (m.getBoundingInfo().boundingSphere.radiusWorld < 20) ombres.addShadowCaster(m, false);
    } catch (err) {
      console.warn("[ciel] ombre impossible :", err);
    }
  };
  scene.meshes.forEach(ombrable);
  // Le mesh vient d'être créé : sa taille n'est connue qu'après la construction, d'où le délai.
  const obs = scene.onNewMeshAddedObservable.add((m) => queueMicrotask(() => ombrable(m)));
  void obs;

  // --- Dôme du ciel (dégradé recalculé par sommets). ------------------------------------------
  const dome = MeshBuilder.CreateSphere("ciel-dome", { diameter: 1800, segments: 32, sideOrientation: Mesh.BACKSIDE, updatable: true }, scene);
  const domeMat = new StandardMaterial("ciel-dome-mat", scene);
  domeMat.disableLighting = true;
  domeMat.emissiveColor = Color3.White();
  domeMat.diffuseColor = Color3.Black();
  domeMat.specularColor = Color3.Black();
  domeMat.fogEnabled = false;
  dome.material = domeMat;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.applyFog = false;
  const domeDirs = (() => {
    const pos = dome.getVerticesData(VertexBuffer.PositionKind)!;
    const dirs: Vector3[] = [];
    for (let i = 0; i < pos.length; i += 3) dirs.push(new Vector3(pos[i]!, pos[i + 1]!, pos[i + 2]!).normalize());
    return dirs;
  })();
  const domeColors = new Float32Array(domeDirs.length * 4);
  dome.setVerticesData(VertexBuffer.ColorKind, domeColors, true, 4);
  dome.useVertexColors = true;

  // --- Soleil, lune, étoiles. --------------------------------------------------------------------
  const astre = (name: string, d: number, c: Color3) => {
    const m = MeshBuilder.CreateSphere(name, { diameter: d, segments: 16 }, scene);
    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = c;
    mat.fogEnabled = false;
    m.material = mat;
    m.isPickable = false;
    m.applyFog = false;
    return m;
  };
  const disqueSoleil = astre("ciel-astre-soleil", 46, hex("#fff6dd"));
  const disqueLune = astre("ciel-astre-lune", 30, hex("#dfe6ff"));

  const etoiles = MeshBuilder.CreatePlane("ciel-etoiles", { size: 3.2 }, scene);
  const etoilesMat = new StandardMaterial("ciel-etoiles-mat", scene);
  etoilesMat.disableLighting = true;
  etoilesMat.emissiveColor = Color3.White();
  etoilesMat.opacityTexture = tache(scene, "ciel-etoile-tex", 32);
  etoilesMat.fogEnabled = false;
  etoilesMat.backFaceCulling = false;
  etoiles.material = etoilesMat;
  etoiles.isPickable = false;
  etoiles.alwaysSelectAsActiveMesh = true; // ses instances sont loin de son centre
  // Il suit la caméra à chaque image : sans ça, Babylon recalcule la boîte de ses milliers
  // d'instances à chaque image (inutile, il est toujours dessiné).
  etoiles.doNotSyncBoundingInfo = true;
  {
    const n = 650;
    const mats = new Float32Array(n * 16);
    const m = new Matrix();
    const q = new Quaternion();
    for (let i = 0; i < n; i++) {
      // Points répartis sur la sphère (hémisphère haut surtout).
      const y = Math.random() * 1.1 - 0.1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const p = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r).scaleInPlace(820);
      // La plaque regarde le centre.
      Quaternion.FromLookDirectionLHToRef(p.normalizeToNew().negate(), Vector3.Up(), q);
      const s = 0.4 + Math.random() ** 3 * 1.6;
      Matrix.ComposeToRef(new Vector3(s, s, s), q, p, m);
      m.copyToArray(mats, i * 16);
    }
    etoiles.thinInstanceSetBuffer("matrix", mats, 16, true);
  }

  // --- Mer de nuages et nuages. --------------------------------------------------------------
  const mers = [
    { y: -42, scale: 10, speed: 0.0016, alpha: 0.8, graine: 1 },
    { y: -30, scale: 6, speed: -0.0025, alpha: 0.55, graine: 2 },
  ].map(({ y, scale, speed, alpha, graine }) => {
    // Sur la planète : une coquille autour d'elle, à la même altitude (UV : la carte, en mètres).
    const sol = PLANETE ? coquille(scene, `ciel-mer-${graine}`, PLANETE.rayon + y - pole(PLANETE)) : MeshBuilder.CreateGround(`ciel-mer-${graine}`, { width: 4000, height: 4000 }, scene);
    if (!PLANETE) sol.position.y = y;
    const mat = new StandardMaterial(`ciel-mer-mat-${graine}`, scene);
    const tex = texNuages(scene, graine);
    tex.uScale = tex.vScale = PLANETE ? (scale * 4) / 4000 : scale * 4;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.disableLighting = true;
    mat.alpha = alpha;
    mat.backFaceCulling = false;
    sol.material = mat;
    sol.isPickable = false;
    return { sol, mat, tex, speed };
  });
  // Un fond opaque tout en bas : on ne voit jamais le vide (l'Île Sauvage est à y = -150).
  const fond = MeshBuilder.CreateGround("ciel-fond", { width: 4000, height: 4000 }, scene);
  fond.position.y = -400;
  const fondMat = new StandardMaterial("ciel-fond-mat", scene);
  fondMat.disableLighting = true;
  fondMat.specularColor = Color3.Black();
  fond.material = fondMat;
  fond.isPickable = false;
  fond.setEnabled(!PLANETE); // sur la planète, il y a toujours le sol en dessous

  const nuages = new TransformNode("ciel-nuages", scene);
  const bouffee = MeshBuilder.CreateSphere("ciel-bouffee", { diameter: 1, segments: 10 }, scene);
  const bouffeeMat = new StandardMaterial("ciel-bouffee-mat", scene);
  bouffeeMat.diffuseColor = new Color3(1, 1, 1);
  bouffeeMat.specularColor = Color3.Black();
  bouffeeMat.emissiveColor = new Color3(0.35, 0.35, 0.4);
  bouffee.material = bouffeeMat;
  bouffee.parent = nuages;
  bouffee.isPickable = false;
  bouffee.alwaysSelectAsActiveMesh = true;
  bouffee.doNotSyncBoundingInfo = true; // les nuages dérivent : pas de boîte à recalculer à chaque image
  {
    const mats: number[] = [];
    const m = new Matrix();
    for (let c = 0; c < 34; c++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 95 + Math.random() * 230;
      const cy = c % 3 === 0 ? -22 + Math.random() * 10 : 18 + Math.random() * 55;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      const taille = 5 + Math.random() * 9;
      const puffs = 4 + Math.floor(Math.random() * 4);
      for (let p = 0; p < puffs; p++) {
        const s = taille * (0.6 + Math.random() * 0.6) * (p === 0 ? 1.3 : 1);
        Matrix.ComposeToRef(
          new Vector3(s * 1.4, s * 0.75, s),
          Quaternion.Identity(),
          new Vector3(cx + (p - puffs / 2) * taille * 0.7, cy + Math.random() * taille * 0.3, cz + (Math.random() - 0.5) * taille),
          m,
        );
        mats.push(...m.toArray());
      }
    }
    bouffee.thinInstanceSetBuffer("matrix", new Float32Array(mats), 16, true);
  }
  for (const m of [dome, disqueSoleil, disqueLune, etoiles, fond, bouffee, ...mers.map((x) => x.sol)]) glow.addExcludedMesh(m);

  // --- Lucioles (la nuit) et pollen (le jour), autour du joueur. ----------------------------
  const lucioles = new ParticleSystem("ciel-lucioles", 400, scene);
  lucioles.particleTexture = tache(scene, "ciel-luciole-tex");
  lucioles.emitter = new Vector3();
  lucioles.minEmitBox = new Vector3(-28, 0.3, -28);
  lucioles.maxEmitBox = new Vector3(28, 5, 28);
  lucioles.minLifeTime = 3;
  lucioles.maxLifeTime = 7;
  lucioles.minSize = 0.12;
  lucioles.maxSize = 0.3;
  lucioles.direction1 = new Vector3(-0.3, 0.15, -0.3);
  lucioles.direction2 = new Vector3(0.3, 0.35, 0.3);
  lucioles.minEmitPower = 0.2;
  lucioles.maxEmitPower = 0.6;
  lucioles.blendMode = ParticleSystem.BLENDMODE_ADD;
  lucioles.gravity = Vector3.Zero();
  lucioles.addColorGradient(0, new Color4(0, 0, 0, 0));
  lucioles.addColorGradient(0.2, new Color4(1, 0.95, 0.5, 1));
  lucioles.addColorGradient(0.8, new Color4(0.6, 1, 0.5, 1));
  lucioles.addColorGradient(1, new Color4(0, 0, 0, 0));
  lucioles.start();

  // --- Animation. ----------------------------------------------------------------------------
  const sun = new Vector3();
  const sunL = new Vector3();
  const versLocal = new Quaternion();
  const versMonde = new Quaternion();
  const tmp = new Color3();
  const zen = new Color3();
  const hor = new Color3();
  const lumiere = new Color3();
  let domeEnRetard = 0;
  let annonce = 0;

  const horloges = ctx.component("horloge");
  const astres = { soleil: sun, lune: new Vector3(), luneVisible: true, nuit: 0 };

  ctx.onFrame((dt) => {
    let horloge;
    for (const [, h] of horloges.entries()) horloge = h;
    const heureCiel = heure(instant(horloge));
    // Le soleil suit l'heure dans le repère local (haut = celui de la caméra, le haut local sur la
    // planète) : il fait jour en même temps partout, 80 % du temps. « sun » : le même, dans le monde.
    directionSoleil(heureCiel, sunL);
    redresse(camera.upVector, versLocal);
    versLocal.conjugateToRef(versMonde);
    sunL.rotateByQuaternionToRef(versLocal, sun);
    dome.rotationQuaternion = versLocal;
    ambiance.direction.copyFrom(camera.upVector);
    const h = sunL.y;
    const jour = smooth(-0.12, 0.28, h); // 0 la nuit, 1 en plein jour
    const nuit = 1 - jour;
    const couchant = Math.exp(-(((h - 0.02) / 0.16) ** 2)); // pic à l'horizon

    // Couleurs du ciel.
    mix(SKY.zenith.nuit, SKY.zenith.jour, jour, zen);
    mix(zen, SKY.zenith.couchant, couchant * 0.6, zen);
    mix(SKY.horizon.nuit, SKY.horizon.jour, jour, hor);
    mix(hor, SKY.horizon.couchant, couchant * 0.8, hor);
    scene.fogColor.copyFrom(hor);
    scene.clearColor.set(hor.r, hor.g, hor.b, 1);

    // Soleil ou lune : c'est elle qui éclaire (et fait les ombres) quand le soleil est couché.
    const parLaLune = h < -0.05;
    const source = parLaLune ? sunL.negate() : sunL.clone();
    if (parLaLune) source.y = Math.max(0.35, source.y); // la lune reste assez haute pour éclairer
    source.normalize().rotateByQuaternionToRef(versLocal, source);
    soleil.direction.copyFrom(source.negate());
    mix(SKY.soleil.jour, SKY.soleil.couchant, couchant, lumiere);
    soleil.diffuse.copyFrom(parLaLune ? SKY.lune : lumiere);
    soleil.intensity = parLaLune ? 0.32 : 0.25 + 1.05 * smooth(-0.05, 0.3, h);
    soleil.specular.copyFrom(soleil.diffuse).scaleInPlace(0.3);
    ambiance.intensity = 0.38 + 0.42 * jour;
    ambiance.diffuse.copyFrom(mix(hex("#6f7fc4"), hex("#e8f1ff"), jour, tmp));
    ambiance.groundColor.copyFrom(mix(hex("#1c1a33"), hex("#6b5f4a"), jour, tmp));
    const cible = camera.target;
    soleil.position.copyFrom(cible).subtractInPlace(soleil.direction.scale(120));

    // Astres et étoiles (ils suivent la caméra : à l'infini).
    disqueSoleil.position.copyFrom(camera.position).addInPlace(sun.scale(780));
    disqueLune.position.copyFrom(camera.position).addInPlace(sun.scale(-780));
    disqueSoleil.isVisible = h > -0.15;
    astres.lune.copyFrom(sun).scaleInPlace(-1);
    astres.nuit = nuit;
    astres.luneVisible = h < 0.2;
    ctx.emit("ciel:astres", astres);
    disqueLune.isVisible = astres.luneVisible;
    (disqueSoleil.material as StandardMaterial).emissiveColor.copyFrom(mix(hex("#ffffff"), hex("#ff9a4a"), couchant, tmp));
    etoiles.position.copyFrom(camera.position);
    etoilesMat.alpha = smooth(0.35, 0.9, nuit);
    etoiles.isVisible = etoilesMat.alpha > 0.01;
    etoiles.rotation.y = heureCiel * Math.PI * 2;

    // Mer de nuages : couleur du ciel, défile lentement.
    for (const m of mers) {
      m.tex.uOffset = (m.tex.uOffset + m.speed * (dt / 1000)) % 1;
      m.tex.vOffset = (m.tex.vOffset + m.speed * 0.6 * (dt / 1000)) % 1;
      mix(hor, Color3.White(), 0.45 * jour + 0.1, m.mat.emissiveColor);
      if (couchant > 0.05) mix(m.mat.emissiveColor, SKY.horizon.couchant, couchant * 0.35, m.mat.emissiveColor);
    }
    mix(hor, Color3.Black(), 0.25, fondMat.emissiveColor);
    nuages.rotation.y += (dt / 1000) * 0.006;
    bouffeeMat.emissiveColor.copyFrom(mix(hex("#2a2f55"), hex("#8c8ca0"), jour, tmp));
    if (couchant > 0.05) mix(bouffeeMat.emissiveColor, hex("#ff9f7a"), couchant * 0.5, bouffeeMat.emissiveColor);

    // Lucioles autour du joueur, surtout la nuit.
    (lucioles.emitter as Vector3).copyFrom(cible);
    lucioles.emitRate = 4 + 60 * smooth(0.3, 0.9, nuit);
    glow.intensity = 0.55 + 0.45 * nuit;

    // Le dôme : recalculé 4 fois par seconde (650 sommets).
    domeEnRetard -= dt;
    if (domeEnRetard <= 0) {
      domeEnRetard = 250;
      const sc = mix(SKY.soleil.jour, SKY.horizon.couchant, couchant, new Color3());
      for (let i = 0; i < domeDirs.length; i++) {
        const d = domeDirs[i]!;
        const y = d.y;
        const c = y >= 0 ? mix(hor, zen, smooth(0, 0.55, y), tmp) : mix(hor, Color3.Black(), smooth(0, -0.5, y) * 0.5, tmp);
        const s = Math.max(0, Vector3.Dot(d, sunL));
        const halo = s ** 80 * 1.5 + s ** 8 * (0.25 + couchant * 0.6) * (0.3 + 0.7 * jour);
        const l = Math.max(0, -Vector3.Dot(d, sunL));
        const halol = l ** 60 * 0.4 * nuit;
        domeColors[i * 4] = c.r + sc.r * halo + 0.6 * halol;
        domeColors[i * 4 + 1] = c.g + sc.g * halo + 0.65 * halol;
        domeColors[i * 4 + 2] = c.b + sc.b * halo + 0.8 * halol;
        domeColors[i * 4 + 3] = 1;
      }
      dome.updateVerticesData(VertexBuffer.ColorKind, domeColors);
    }

    annonce -= dt;
    if (annonce <= 0) {
      annonce = 1000;
      ctx.emit("ciel:heure", { heure: heureCiel, nuit });
    }
  });
}
