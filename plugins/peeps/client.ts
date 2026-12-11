/**
 * Affiche les peeps : le modèle assets/peep.glb, dont chaque os suit la partie du pantin
 * à laquelle il appartient (rig.ts). Les parties sont des entités synchronisées par le
 * serveur ; sans elles (pas de physique), tout le modèle suit la tête.
 */
import { BoundingInfo, Color3, LoadAssetContainerAsync, Matrix, Quaternion, Vector3, type AbstractMesh, type AssetContainer, type InstantiatedEntries, type TransformNode } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose as NetPose } from "@gloubi/client/context";
import modelUrl from "./assets/peep.glb?url";
import { BODY_SCALE, HEAD, NECK, PARTS, restPoses, SCALE, type Pose } from "./rig.js";
import "./types.js";

/** Distances (m) au-delà desquelles les os d'un pantin ne sont recalculés qu'une image sur 2, puis sur 4. */
const LOD_PRES = 25;
const LOD_LOIN = 60;

/** Part de la couleur du joueur sur le modèle blanc (le reste : blanc, pour garder les détails). */
const TINT = 0.65;

interface BoneLink {
  node: TransformNode;
  part: string;
  /** Matrice os (monde) = offset × matrice de la partie (monde), constante. */
  offset: Matrix;
  /** Indice du parent dans la liste (-1 = l'os racine, sous l'armature). */
  parent: number;
}

interface Peep {
  entries: InstantiatedEntries;
  meshes: AbstractMesh[];
  /** Images restantes avant de recalculer les os (pantins lointains : pas à chaque image). */
  attente: number;
  root: TransformNode;
  armature: TransformNode;
  bones: BoneLink[];
  /** Pose affichée de chaque partie (prédite pour le joueur local, interpolée sinon). */
  shown: Map<string, Pose>;
}

export default function setup(ctx: ClientContext) {
  const rest = restPoses();
  const headRest = rest.get("head")!;
  const partOfBone = new Map<string, string>(HEAD.bones.map((b) => [b, "head"]));
  for (const p of PARTS) for (const b of p.bones) partOfBone.set(b, p.name);

  let container: AssetContainer | undefined;
  LoadAssetContainerAsync(modelUrl, ctx.scene)
    .then((c) => (container = c))
    .catch((err) => console.error("[peeps] modèle introuvable :", err));

  // joueur -> (partie -> entité), tenu à jour par les composants peepPart.
  const rigs = new Map<string, Map<string, string>>();
  const parts = ctx.component("peepPart");
  parts.onAdd((p, e) => {
    let rig = rigs.get(p.owner);
    if (!rig) rigs.set(p.owner, (rig = new Map()));
    rig.set(p.part, e);
  });
  parts.onRemove((p) => rigs.get(p.owner)?.delete(p.part));

  const peeps = new Map<string, Peep>();

  function create(c: AssetContainer, id: string, color: string): Peep {
    const entries = c.instantiateModelsToScene((n) => `peep-${id}-${n}`, true, { doNotInstantiate: true });
    const root = entries.rootNodes[0] as TransformNode;
    root.position.setAll(0);
    const tint = Color3.Lerp(Color3.White(), Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(color) ? color : "#ffffff"), TINT);
    const meshes = root.getChildMeshes();
    for (const mesh of meshes) {
      // Les os emmènent le corps loin de sa boîte englobante de repos (il pend, se retourne avec la
      // tête) : on l'agrandit de sa propre taille dans chaque direction plutôt que de dessiner
      // le pantin toujours, même dans le dos de la caméra.
      const { minimum, maximum } = mesh.getBoundingInfo();
      const marge = maximum.subtract(minimum);
      mesh.setBoundingInfo(new BoundingInfo(minimum.subtract(marge), maximum.add(marge)));
      const mat = mesh.material as unknown as Record<string, unknown> | null;
      if (mat && "albedoColor" in mat) mat.albedoColor = tint;
      else if (mat && "baseColor" in mat) mat.baseColor = tint;
    }
    root.scaling.scaleInPlace(SCALE); // en gardant le miroir posé par le chargeur glTF

    // Pose de repos : le modèle à l'origine, à l'échelle. On en déduit, pour chaque os,
    // sa place relative à la partie du pantin qui le porte.
    const skeleton = entries.skeletons[0]!;
    const nodes = skeleton.bones.map((b) => b.getTransformNode()!).filter(Boolean);
    const depth = (n: TransformNode) => {
      let d = 0;
      for (let p = n.parent; p; p = p.parent) d++;
      return d;
    };
    nodes.sort((a, b) => depth(a) - depth(b));
    for (const n of [root, ...root.getDescendants(false)].sort((a, b) => depth(a as TransformNode) - depth(b as TransformNode))) n.computeWorldMatrix(true);
    const armature = nodes[0]!.parent as TransformNode;

    // Le corps est grossi de BODY_SCALE autour du cou (comme dans rig.ts) : ses os aussi.
    const neck = new Vector3(NECK[0], NECK[1], NECK[2]).scaleInPlace(SCALE);
    const grow = Matrix.Translation(-neck.x, -neck.y, -neck.z)
      .multiply(Matrix.Scaling(BODY_SCALE, BODY_SCALE, BODY_SCALE))
      .multiply(Matrix.Translation(neck.x, neck.y, neck.z));
    const bones: BoneLink[] = [];
    for (const node of nodes) {
      const boneName = node.name.slice(`peep-${id}-`.length);
      const part = partOfBone.get(boneName) ?? "torso";
      const r = rest.get(part)!;
      const partRest = Matrix.Compose(Vector3.One(), r.rot, r.pos);
      const boneRest = part === "head" ? node.getWorldMatrix() : node.getWorldMatrix().multiply(grow);
      const offset = boneRest.multiply(partRest.invert());
      bones.push({ node, part, offset, parent: nodes.indexOf(node.parent as TransformNode) });
    }
    return { entries, meshes, attente: 0, root, armature, bones, shown: new Map() };
  }

  function dispose(p: Peep) {
    for (const mesh of p.root.getChildMeshes()) mesh.material?.dispose(false, false); // les textures restent au conteneur
    p.entries.dispose();
  }

  // Tampons réutilisés à chaque image.
  const target: Pose = { pos: new Vector3(), rot: new Quaternion() };
  const partMatrices = new Map<string, Matrix>();
  const worlds: Matrix[] = [];
  const inv = new Matrix();
  const local = new Matrix();

  ctx.onFrame(() => {
    const transforms = ctx.component("transform");
    const cam = ctx.camera.globalPosition;
    const plans = ctx.scene.frustumPlanes;
    for (const [id, info] of ctx.component("peep").entries()) {
      const head = transforms.get(id);
      if (!head || !container) continue;
      if (!info.pantin) continue; // rangé : un autre plugin affiche ce joueur (voir types.ts)
      let p = peeps.get(id);
      if (!p) peeps.set(id, (p = create(container, id, info.color)));
      const rig = rigs.get(id);

      // 1. Pose de chaque partie : celle de son entité, ou à défaut collée à la tête.
      const headPose = follow(p, "head", id, head);

      // Niveau de détail : la tête suit à chaque image, mais les os d'un pantin hors champ ne sont
      // pas recalculés, et ceux d'un pantin lointain une image sur 2 ou 4 (on ne voit pas la
      // différence à cette taille ; c'est ~20 os × 4 matrices par pantin et par image).
      if (id !== ctx.selfId) {
        const d = Vector3.Distance(headPose.pos, cam);
        const visible = !plans || p.meshes.some((m) => m.isInFrustum(plans));
        if (!visible || --p.attente > 0) {
          p.root.position.copyFrom(headPose.pos);
          continue;
        }
        p.attente = d < LOD_PRES ? 1 : d < LOD_LOIN ? 2 : 4;
      }
      for (const [name, r] of rest) {
        if (name === "head") continue;
        const e = rig?.get(name);
        const t = e !== undefined ? transforms.get(e) : undefined;
        const pose = t
          ? follow(p, name, e!, t)
          : set(p, name, r.pos.subtract(headRest.pos).applyRotationQuaternionInPlace(headPose.rot).addInPlace(headPose.pos), headPose.rot.multiply(r.rot));
        let m = partMatrices.get(name);
        if (!m) partMatrices.set(name, (m = new Matrix()));
        Matrix.ComposeToRef(Vector3.OneReadOnly, pose.rot, pose.pos, m);
      }
      let hm = partMatrices.get("head");
      if (!hm) partMatrices.set("head", (hm = new Matrix()));
      Matrix.ComposeToRef(Vector3.OneReadOnly, headPose.rot, headPose.pos, hm);

      // 2. Les os : monde voulu, puis local par rapport au parent (c'est ce que lit le squelette).
      p.root.position.copyFrom(headPose.pos);
      p.root.computeWorldMatrix(true);
      p.armature.computeWorldMatrix(true);
      p.bones.forEach((b, i) => {
        const w = (worlds[i] ??= new Matrix());
        b.offset.multiplyToRef(partMatrices.get(b.part)!, w);
        (b.parent >= 0 ? worlds[b.parent]! : p.armature.getWorldMatrix()).invertToRef(inv);
        w.multiplyToRef(inv, local);
        local.decompose(b.node.scaling, b.node.rotationQuaternion!, b.node.position);
      });
    }

    // Les peeps partis.
    for (const [id, p] of peeps) {
      if (!ctx.component("peep").get(id)?.pantin || !transforms.get(id)) {
        dispose(p);
        peeps.delete(id);
      }
    }

    // La caméra suit le joueur local (render ne le fait plus : il n'a plus de `shape`).
    const self = peeps.get(ctx.selfId)?.shown.get("head");
    if (self && !ctx.component("shape").get(ctx.selfId)) ctx.camera.target.copyFrom(self.pos);
  });

  /** Pose d'affichage de l'entité (donnée par le cœur), ou à défaut son transform brut. */
  const net: NetPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  function follow(p: Peep, name: string, entity: string, raw: NetPose): Pose {
    const t = ctx.pose(entity, net) ?? raw;
    target.pos.set(t.x, t.y, t.z);
    target.rot.set(t.qx, t.qy, t.qz, t.qw);
    const shown = p.shown.get(name);
    if (!shown) return set(p, name, target.pos.clone(), target.rot.clone());
    shown.pos.copyFrom(target.pos);
    shown.rot.copyFrom(target.rot);
    return shown;
  }

  function set(p: Peep, name: string, pos: Vector3, rot: Quaternion): Pose {
    const shown = p.shown.get(name);
    if (!shown) {
      const fresh = { pos, rot };
      p.shown.set(name, fresh);
      return fresh;
    }
    shown.pos.copyFrom(pos);
    shown.rot.copyFrom(rot);
    return shown;
  }
}
