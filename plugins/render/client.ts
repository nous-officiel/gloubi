import { Color3, MeshBuilder, Quaternion, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import "./types.js";

const SMOOTHING = 15; // plus grand = rattrape plus vite la position serveur

function createMesh(ctx: ClientContext, id: string, s: { kind: string; sx: number; sy: number; sz: number; color: string }): Mesh {
  const mesh =
    s.kind === "sphere"
      ? MeshBuilder.CreateSphere(`shape-${id}`, { diameter: s.sx, segments: 16 }, ctx.scene)
      : s.kind === "cylinder"
        ? MeshBuilder.CreateCylinder(`shape-${id}`, { diameter: s.sx, height: s.sy }, ctx.scene)
        : MeshBuilder.CreateBox(`shape-${id}`, { width: s.sx, height: s.sy, depth: s.sz }, ctx.scene);
  const mat = new StandardMaterial(`shape-mat-${id}`, ctx.scene);
  mat.diffuseColor = Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#cccccc");
  mesh.material = mat;
  mesh.rotationQuaternion = new Quaternion();
  return mesh;
}

export default function setup(ctx: ClientContext) {
  const shapes = ctx.component("shape");
  const transforms = ctx.component("transform");
  const meshes = new Map<string, { mesh: Mesh; key: string }>();
  const keyOf = (s: { kind: string; sx: number; sy: number; sz: number; color: string }) => `${s.kind}|${s.sx}|${s.sy}|${s.sz}|${s.color}`;

  const drop = (id: string) => {
    meshes.get(id)?.mesh.material?.dispose();
    meshes.get(id)?.mesh.dispose();
    meshes.delete(id);
  };
  shapes.onRemove((_s, id) => drop(id));

  const target = new Vector3();
  const q = new Quaternion();
  ctx.onFrame((dt) => {
    const t = 1 - Math.exp((-SMOOTHING * dt) / 1000);
    for (const [id, s] of shapes.entries()) {
      const tr = transforms.get(id);
      if (!tr) continue;
      let entry = meshes.get(id);
      // (Re)crée le mesh s'il n'existe pas ou si la forme a changé.
      if (!entry || entry.key !== keyOf(s)) {
        entry?.mesh.material?.dispose();
        entry?.mesh.dispose();
        entry = { mesh: createMesh(ctx, id, s), key: keyOf(s) };
        entry.mesh.position.set(tr.x, tr.y, tr.z);
        meshes.set(id, entry);
      }
      target.set(tr.x, tr.y, tr.z);
      Vector3.LerpToRef(entry.mesh.position, target, t, entry.mesh.position);
      q.set(tr.qx, tr.qy, tr.qz, tr.qw);
      Quaternion.SlerpToRef(entry.mesh.rotationQuaternion!, q, t, entry.mesh.rotationQuaternion!);
    }
    // Filet de sécurité : rien ne doit survivre à son entité.
    for (const id of meshes.keys()) if (!shapes.get(id) || !transforms.get(id)) drop(id);
    // La caméra suit le joueur local.
    const self = meshes.get(ctx.selfId);
    if (self) Vector3.LerpToRef(ctx.camera.target, self.mesh.position, t, ctx.camera.target);
  });
}
