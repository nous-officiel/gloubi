/**
 * Affiche les peeps : le modèle assets/peep.glb, dont chaque os suit la partie du pantin
 * à laquelle il appartient (rig.ts). Les parties sont des entités synchronisées par le
 * serveur ; sans elles (pas de physique), tout le modèle suit la tête.
 */
import { Color3, LoadAssetContainerAsync, Matrix, Quaternion, Vector3, type AssetContainer, type InstantiatedEntries, type TransformNode } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext } from "@gloubi/client/context";
import modelUrl from "./assets/peep.glb?url";
import { BODY_SCALE, HEAD, NECK, PARTS, restPoses, SCALE, type Pose } from "./rig.js";
import "./types.js";

const SMOOTHING = 15; // comme render : plus grand = rattrape plus vite la position serveur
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
  root: TransformNode;
  armature: TransformNode;
  bones: BoneLink[];
  /** Pose affichée (lissée) de chaque partie. */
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
    for (const mesh of root.getChildMeshes()) {
      mesh.alwaysSelectAsActiveMesh = true; // les os l'emmènent loin de sa boîte englobante d'origine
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
    return { entries, root, armature, bones, shown: new Map() };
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

  ctx.onFrame((dt) => {
    const k = 1 - Math.exp((-SMOOTHING * dt) / 1000);
    const transforms = ctx.component("transform");
    for (const [id, info] of ctx.component("peep").entries()) {
      const head = transforms.get(id);
      if (!head || !container) continue;
      let p = peeps.get(id);
      if (!p) peeps.set(id, (p = create(container, id, info.color)));
      const rig = rigs.get(id);

      // 1. Pose de chaque partie : celle de son entité (lissée), ou à défaut collée à la tête.
      const headPose = smooth(p, "head", head, k);
      for (const [name, r] of rest) {
        if (name === "head") continue;
        const t = rig?.get(name) !== undefined ? transforms.get(rig.get(name)!) : undefined;
        const pose = t
          ? smooth(p, name, t, k)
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
      if (!ctx.component("peep").get(id) || !transforms.get(id)) {
        dispose(p);
        peeps.delete(id);
      }
    }

    // La caméra suit le joueur local (render ne le fait plus : il n'a plus de `shape`).
    const self = peeps.get(ctx.selfId)?.shown.get("head");
    if (self && !ctx.component("shape").get(ctx.selfId)) Vector3.LerpToRef(ctx.camera.target, self.pos, k, ctx.camera.target);
  });

  function smooth(p: Peep, name: string, t: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }, k: number): Pose {
    target.pos.set(t.x, t.y, t.z);
    target.rot.set(t.qx, t.qy, t.qz, t.qw);
    const shown = p.shown.get(name);
    if (!shown) return set(p, name, target.pos.clone(), target.rot.clone());
    Vector3.LerpToRef(shown.pos, target.pos, k, shown.pos);
    Quaternion.SlerpToRef(shown.rot, target.rot, k, shown.rot);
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
