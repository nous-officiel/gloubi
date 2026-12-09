import { Color3, MeshBuilder, Quaternion, StandardMaterial, type Mesh } from "@babylonjs/core";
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
  ctx.onFrame(() => {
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
    // La caméra suit le joueur local, sans retard : sa pose est prédite.
    const self = meshes.get(ctx.selfId);
    if (self) ctx.camera.target.copyFrom(self.mesh.position);
  });
}
