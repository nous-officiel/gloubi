/**
 * Affiche les piétons : le modèle assets/pieton.glb, debout sur la boule (invisible) du joueur,
 * tourné vers où il va, et animé d'après son mouvement (gestes.ts). Rien n'est envoyé par le
 * serveur pour l'animer : marche, saut, chute et atterrissage se lisent dans la pose affichée
 * (`ctx.pose` : prédite pour soi, interpolée pour les autres).
 *
 * En plus : une ombre ronde sous lui (on voit où il va retomber), un nuage de poussière à
 * l'atterrissage, et le « pouf » quand un joueur se change (message du serveur).
 */
import {
  BoundingInfo,
  Color3,
  Color4,
  DynamicTexture,
  LoadAssetContainerAsync,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type AssetContainer,
  type InstantiatedEntries,
  type Mesh,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose as NetPose } from "@gloubi/client/context";
import type { GameEvents } from "@gloubi/shared";
import { appliquer, sat, squelette, type Squelette } from "../bestioles/squelette.js";
import type {} from "../parachute/types.js";
import { HEAD, SCALE as SCALE_PEEP } from "../peeps/rig.js";
import type {} from "../peeps/types.js";
import { haut } from "../physics/planete.js";
import type {} from "../physics/types.js";
import type {} from "../son/types.js";
import modelUrl from "./assets/pieton.glb?url";
import { OS, pose, REPOS, type Etat, type Os } from "./gestes.js";
import "./types.js";

/**
 * Taille : le modèle mesure 1,9 de haut, comme celui du peep, et on lui donne la même échelle.
 * Le piéton fait donc 1,43 m (le peep, corps grossi, en fait 1,75), et son gros ventre a la
 * taille de la tête du peep.
 */
const ECHELLE = SCALE_PEEP;
/** Rayon de la boule physique du joueur : ses pieds sont juste dessous. */
const RAYON = HEAD.radius * SCALE_PEEP;
/** Part de la couleur du joueur sur le modèle pâle (comme pour le peep). */
const TEINTE = 0.65;
/** Il se tourne vers où il va à cette vitesse (1/s) : assez vite pour répondre, assez doux pour ne pas claquer. */
const TOURNE = 12;
/** Vitesse (m/s) à partir de laquelle il court à fond, et en dessous de laquelle il ne se tourne plus. */
const COURSE = 4.5;
const IMMOBILE = 0.6;
/** L'ombre se voit jusqu'à cette hauteur au-dessus du sol (m). */
const OMBRE_PORTEE = 9;
/** Au-delà de cette distance de la caméra, on ne cherche plus le sol au rayon (le décor n'y est pas simulé). */
const RAYON_PORTEE = 36;
/** Durée du « pop » d'apparition (s). */
const POP = 0.38;
/** Le disque de l'ombre est créé face à -z. */
const FACE_DU_DISQUE = new Vector3(0, 0, -1);

interface Pieton {
  entries: InstantiatedEntries;
  /** Aux pieds, orienté (regard, haut local), à l'échelle. */
  pivot: TransformNode;
  meshes: AbstractMesh[];
  sq: Squelette<Os>;
  ombre: Mesh;
  etat: Etat;
  /** Vers où il regarde (monde, horizontale locale). */
  face: Vector3;
  /** Dernière position vue, et vitesse lissée (m/s). */
  avant?: Vector3;
  vitesse: Vector3;
  /** Secondes sans sol sous lui, et plus grande vitesse de chute de ce vol (m/s). */
  enLAir: number;
  chute: number;
  vole: boolean;
  /** Secondes depuis son apparition. */
  age: number;
}

const approche = (de: number, vers: number, k: number, dt: number) => de + (vers - de) * (1 - Math.exp(-k * dt));
/** 0 → 1 en dépassant un peu (le « pop »). */
const rebond = (u: number) => {
  const v = sat(u) - 1;
  return 1 + 2.4 * v * v * v + 1.4 * v * v;
};

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  let container: AssetContainer | undefined;
  LoadAssetContainerAsync(modelUrl, scene)
    .then((c) => (container = c))
    .catch((err) => console.error("[pieton] modèle introuvable :", err));

  const pietons = ctx.component("pieton");
  const affiches = new Map<string, Pieton>();

  // --- Ombre et particules : une texture ronde et douce pour tout le monde. ---------------------
  const tache = new DynamicTexture("pieton-tache", { width: 64, height: 64 }, scene, false);
  {
    const g = tache.getContext() as CanvasRenderingContext2D;
    const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    d.addColorStop(0, "rgba(255,255,255,1)");
    d.addColorStop(0.55, "rgba(255,255,255,0.55)");
    d.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = d;
    g.fillRect(0, 0, 64, 64);
    tache.hasAlpha = true;
    tache.update();
  }
  const matOmbre = new StandardMaterial("pieton-ombre", scene);
  matOmbre.diffuseColor = Color3.Black();
  matOmbre.specularColor = Color3.Black();
  matOmbre.disableLighting = true;
  matOmbre.emissiveColor = Color3.Black();
  matOmbre.backFaceCulling = false;
  matOmbre.zOffset = -2; // posée sur le sol, sans scintiller avec lui

  /** Un nuage qui part d'un point puis se dissipe : `n` particules lâchées d'un coup. */
  const nuage = (nom: string, taille: [number, number], vie: [number, number], force: [number, number], couleurs: [Color4, Color4, Color4]) => {
    const p = new ParticleSystem(nom, 160, scene);
    p.particleTexture = tache;
    p.emitter = new Vector3();
    p.createSphereEmitter(0.35, 1);
    p.minSize = taille[0];
    p.maxSize = taille[1];
    p.minLifeTime = vie[0];
    p.maxLifeTime = vie[1];
    p.minEmitPower = force[0];
    p.maxEmitPower = force[1];
    p.gravity = Vector3.Zero();
    p.addColorGradient(0, couleurs[0]);
    p.addColorGradient(0.35, couleurs[1]);
    p.addColorGradient(1, couleurs[2]);
    p.addSizeGradient(0, 0.4);
    p.addSizeGradient(0.25, 1);
    p.addSizeGradient(1, 1.7);
    p.addDragGradient(0, 0.2);
    p.addDragGradient(1, 0.9);
    p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    p.emitRate = 0;
    p.manualEmitCount = 0;
    p.start();
    return (ou: Vector3, n: number) => {
      (p.emitter as Vector3).copyFrom(ou);
      p.manualEmitCount = n;
    };
  };
  const pouf = nuage("pieton-pouf", [0.55, 1.15], [0.35, 0.7], [1.6, 3.6], [new Color4(1, 1, 1, 0.95), new Color4(0.97, 0.95, 0.88, 0.7), new Color4(0.95, 0.93, 0.86, 0)]);
  const poussiere = nuage("pieton-poussiere", [0.25, 0.6], [0.3, 0.6], [0.8, 2.2], [new Color4(0.86, 0.8, 0.68, 0.7), new Color4(0.86, 0.8, 0.68, 0.4), new Color4(0.86, 0.8, 0.68, 0)]);

  // Le « pouf » de la transformation (dans les deux sens), là où est le joueur.
  const net: NetPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const ici = new Vector3();
  ctx.onMessage<{ id: string; pieton: boolean }>("pouf", ({ id, pieton }) => {
    const q = ctx.pose(id, net);
    if (!q) return;
    pouf(ici.set(q.x, q.y, q.z), 26);
    ctx.emit("son:jouer", { son: "pop", sur: id, volume: 0.8, hauteur: pieton ? 0.8 : 1.25 });
  });

  function creer(c: AssetContainer, id: string, couleur: string): Pieton | undefined {
    const entries = c.instantiateModelsToScene((n) => `pieton-${id}-${n}`, true, { doNotInstantiate: true });
    const noeuds = entries.rootNodes.flatMap((r) => [r, ...r.getDescendants(false)]).filter((x): x is TransformNode => x instanceof TransformNode);
    const sq = squelette<Os>(noeuds, OS, "bassin");
    if (!sq) {
      entries.dispose();
      return undefined;
    }
    const pivot = new TransformNode(`pieton-${id}`, scene);
    pivot.rotationQuaternion = new Quaternion();
    for (const r of entries.rootNodes) r.parent = pivot;
    const teinte = Color3.Lerp(Color3.White(), Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(couleur) ? couleur : "#ffffff"), TEINTE);
    const meshes = pivot.getChildMeshes();
    for (const mesh of meshes) {
      mesh.isPickable = false;
      // Bras levés, corps étiré : il sort un peu de sa boîte au repos.
      const { minimum, maximum } = mesh.getBoundingInfo();
      const marge = maximum.subtract(minimum).scaleInPlace(0.5);
      mesh.setBoundingInfo(new BoundingInfo(minimum.subtract(marge), maximum.add(marge)));
      const mat = mesh.material as unknown as Record<string, unknown> | null;
      if (mat && "albedoColor" in mat) mat.albedoColor = teinte;
      else if (mat && "baseColor" in mat) mat.baseColor = teinte;
    }
    // Un disque noir, opaque au centre, transparent au bord (le centre est son premier sommet).
    const ombre = MeshBuilder.CreateDisc(`pieton-ombre-${id}`, { radius: 0.5, tessellation: 20 }, scene);
    const n = ombre.getTotalVertices();
    const couleurs = new Float32Array(n * 4);
    couleurs[3] = 1;
    ombre.setVerticesData("color", couleurs);
    ombre.hasVertexAlpha = true;
    ombre.material = matOmbre;
    ombre.isPickable = false;
    ombre.rotationQuaternion = new Quaternion();
    return { entries, pivot, meshes, sq, ombre, etat: { ...REPOS }, face: new Vector3(0, 0, 1), vitesse: new Vector3(), enLAir: 0, chute: 0, vole: false, age: 0 };
  }

  function jeter(p: Pieton) {
    for (const mesh of p.meshes) mesh.material?.dispose(false, false); // les textures restent au conteneur
    p.entries.dispose();
    p.pivot.dispose();
    p.ombre.dispose();
  }

  // Tampons réutilisés à chaque image.
  const pos = new Vector3();
  const up = new Vector3();
  const inst = new Vector3();
  const plat = new Vector3();
  const pieds = new Vector3();
  const croix = new Vector3();
  const tour = new Quaternion();
  const tenue: GameEvents["pieton:tenue"] = { id: "", assis: 0, dx: 0, dy: 0, dz: 0, penche: 0 };
  const debout = new Vector3();
  const requete: GameEvents["physics:raycast"] = { from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, ignore: [] };

  /** Ce qu'il y a sous un joueur, à moins de `portee` m de son centre. */
  function rayon(id: string, q: NetPose, portee: number): GameEvents["physics:raycast"]["hit"] {
    Object.assign(requete.from, { x: q.x, y: q.y, z: q.z });
    Object.assign(requete.to, { x: q.x - up.x * portee, y: q.y - up.y * portee, z: q.z - up.z * portee });
    requete.ignore![0] = id;
    requete.hit = undefined;
    ctx.emit("physics:raycast", requete);
    return (requete as GameEvents["physics:raycast"]).hit; // rempli pendant emit
  }

  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    if (!container || dt <= 0) return;
    const cam = ctx.camera.globalPosition;
    const plans = scene.frustumPlanes;
    const voiles = ctx.component("parachute");

    for (const [id] of pietons.entries()) {
      const q = ctx.pose(id, net);
      if (!q) continue;
      let p = affiches.get(id);
      if (!p) {
        p = creer(container, id, ctx.component("peep").get(id)?.color ?? "#ffffff");
        if (!p) continue;
        affiches.set(id, p);
      }
      pos.set(q.x, q.y, q.z);
      haut(q.x, q.y, q.z, up);
      p.age += dt;

      // 1. Sa vitesse, lue dans la pose affichée (une téléportation ne compte pas).
      if (p.avant && Vector3.DistanceSquared(p.avant, pos) < 36) {
        pos.subtractToRef(p.avant, inst).scaleInPlace(1 / dt);
        Vector3.LerpToRef(p.vitesse, inst, 1 - Math.exp(-18 * dt), p.vitesse);
      } else p.vitesse.setAll(0);
      (p.avant ??= new Vector3()).copyFrom(pos);
      const monte = Vector3.Dot(p.vitesse, up);
      up.scaleToRef(monte, plat);
      p.vitesse.subtractToRef(plat, plat);
      const allure = plat.length();

      // Un autre plugin l'a peut-être installé quelque part (assis sur un bateau…).
      Object.assign(tenue, { id, assis: 0, face: undefined, haut: undefined, dx: 0, dy: 0, dz: 0, penche: 0 });
      ctx.emit("pieton:tenue", tenue);
      const assis = sat(tenue.assis);
      if (tenue.face) p.face.set(tenue.face.x, tenue.face.y, tenue.face.z);

      // 2. Il se tourne vers où il va, autour du haut local.
      up.scaleToRef(Vector3.Dot(p.face, up), croix);
      p.face.subtractInPlace(croix);
      if (p.face.lengthSquared() < 1e-6) Vector3.CrossToRef(up, Vector3.RightReadOnly, p.face);
      p.face.normalize();
      let virage = 0;
      if (allure > IMMOBILE && !tenue.face) {
        plat.scaleInPlace(1 / allure);
        Vector3.CrossToRef(p.face, plat, croix);
        const angle = Math.atan2(Vector3.Dot(croix, up), Vector3.Dot(p.face, plat));
        const pas = angle * (1 - Math.exp(-TOURNE * dt));
        Quaternion.RotationAxisToRef(up, pas, tour);
        p.face.applyRotationQuaternionInPlace(tour);
        virage = -pas / dt; // > 0 : vers sa gauche
      }

      // 3. A-t-il le sol sous lui ? Un rayon vers le bas, qui sert aussi à poser l'ombre.
      const pres = id === ctx.selfId || Vector3.DistanceSquared(pos, cam) < RAYON_PORTEE * RAYON_PORTEE;
      const h = pres && assis < 0.5 ? rayon(id, q, RAYON + OMBRE_PORTEE) : undefined;
      const sol = h ? h.distance - RAYON : Infinity;
      // Sans rayon qui touche (trop loin, trop haut, pas de physique ici) : au sol s'il ne monte ni ne descend.
      const pose_ = assis >= 0.5 || (h ? sol < 0.3 : Math.abs(monte) < 1.2);
      p.enLAir = pose_ ? 0 : p.enLAir + dt;
      const vole = p.enLAir > 0.09;
      const voile = voiles.get(id)?.ouvert === true;
      if (vole) p.chute = Math.max(p.chute, -monte);
      if (vole !== p.vole) {
        p.vole = vole;
        if (!vole) {
          // Atterrissage : il s'écrase d'autant plus qu'il tombait vite, dans un nuage de poussière.
          const force = sat((p.chute - 2.5) / 9);
          if (force > 0 && p.age > 0.3 && assis < 0.5) {
            p.etat.choc = Math.max(p.etat.choc, 0.35 + 0.65 * force);
            pos.subtractToRef(up.scaleToRef(RAYON - 0.1, pieds), pieds);
            poussiere(pieds, 6 + Math.round(12 * force));
            ctx.emit("son:jouer", { son: "atterrir", sur: id, volume: 0.35 + 0.5 * force });
          }
          p.chute = 0;
        } else if (monte > 3 && !voile) ctx.emit("son:jouer", { son: "saut", sur: id, volume: 0.45 });
      }

      // 4. Les poids de ses gestes, en fondu.
      const e = p.etat;
      e.t += dt;
      e.air = approche(e.air, vole ? 1 : 0, 16, dt);
      e.monte = approche(e.monte, Math.max(-1, Math.min(1, monte / 3)), 12, dt);
      e.marche = approche(e.marche, sat(allure / 1.2), 10, dt);
      e.course = approche(e.course, sat((allure - 1.5) / (COURSE - 1.5)), 6, dt);
      e.voile = approche(e.voile, voile ? 1 : 0, 8, dt);
      e.choc *= Math.exp(-5.5 * dt);
      e.virage = approche(e.virage, virage, 8, dt);
      e.assis = approche(e.assis, assis, 10, dt);
      e.penche = approche(e.penche, Math.max(-1, Math.min(1, tenue.penche)), 8, dt);
      e.pas += dt * Math.PI * 2 * (1.25 + 1.15 * e.course) * e.marche;

      // 5. Le modèle : aux pieds, debout selon le haut local, tourné vers où il va.
      pos.subtractToRef(up.scaleToRef(RAYON, pieds), pieds);
      // Repère (droite, haut, regard) : le modèle regarde vers +z. Porté par autre chose, il penche avec.
      if (tenue.haut) debout.set(tenue.haut.x, tenue.haut.y, tenue.haut.z).normalize();
      else debout.copyFrom(up);
      Vector3.CrossToRef(debout, p.face, croix);
      if (croix.lengthSquared() < 1e-6) Vector3.CrossToRef(up, p.face, croix);
      croix.normalize();
      Vector3.CrossToRef(croix, debout, plat); // le regard, perpendiculaire à son haut
      Quaternion.RotationQuaternionFromAxisToRef(croix, debout, plat, p.pivot.rotationQuaternion!);
      pieds.addInPlaceFromFloats(
        croix.x * tenue.dx + debout.x * tenue.dy + plat.x * tenue.dz,
        croix.y * tenue.dx + debout.y * tenue.dy + plat.y * tenue.dz,
        croix.z * tenue.dx + debout.z * tenue.dy + plat.z * tenue.dz,
      );
      p.pivot.position.copyFrom(pieds);
      const visible = id === ctx.selfId || !plans || p.meshes.some((m) => m.isInFrustum(plans));
      const g = pose(e);
      const pop = ECHELLE * (0.25 + 0.75 * rebond(p.age / POP));
      p.pivot.scaling.set(pop * (1 - g.etire / 2), pop * (1 + g.etire), pop * (1 - g.etire / 2));
      if (visible) appliquer(p.sq, g);

      // 6. L'ombre : sur le sol sous lui, plus petite et plus pâle quand il est haut.
      const haute = h && assis < 0.5 ? sat(1 - sol / OMBRE_PORTEE) : 0;
      p.ombre.setEnabled(haute > 0);
      if (haute > 0 && h) {
        // Normale du sol (vers le haut), ou à défaut le haut local.
        const n = h.nx * up.x + h.ny * up.y + h.nz * up.z > 0.2 ? croix.set(h.nx, h.ny, h.nz) : croix.copyFrom(up);
        p.ombre.position.set(h.x + n.x * 0.03, h.y + n.y * 0.03, h.z + n.z * 0.03);
        // Le disque regarde -z : on le couche, sa face vers le haut.
        Quaternion.FromUnitVectorsToRef(FACE_DU_DISQUE, n, p.ombre.rotationQuaternion!);
        p.ombre.scaling.setAll(1.7 * (0.55 + 0.45 * haute));
        p.ombre.visibility = 0.85 * haute * sat(p.age / POP);
      }
    }

    // Ceux qui ne sont plus piétons (remontés, partis, hors de portée).
    for (const [id, p] of affiches) {
      if (!pietons.get(id) || !ctx.component("transform").get(id)) {
        jeter(p);
        affiches.delete(id);
      }
    }
  });
}
