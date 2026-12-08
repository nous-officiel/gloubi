import { Color3, MeshBuilder, StandardMaterial, type Mesh } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";

const RADIUS = 0.5;
const SMOOTHING = 12; // plus grand = rattrape plus vite la position serveur

/** Couleur stable dérivée de l'id du joueur. */
function colorFor(id: string): Color3 {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Color3.FromHSV(h % 360, 0.7, 0.95);
}

export default function setup(ctx: ClientContext) {
  const spheres = new Map<string, { mesh: Mesh; player: { x: number; y: number; z: number } }>();

  ctx.players.onAdd((player, id) => {
    if (spheres.has(id)) return;
    const mesh = MeshBuilder.CreateSphere(`player-${id}`, { diameter: RADIUS * 2 }, ctx.scene);
    const mat = new StandardMaterial(`player-mat-${id}`, ctx.scene);
    mat.diffuseColor = colorFor(id);
    if (id === ctx.selfId) mat.emissiveColor = colorFor(id).scale(0.3);
    mesh.material = mat;
    mesh.position.set(player.x, player.y + RADIUS, player.z);
    spheres.set(id, { mesh, player });
  });

  ctx.players.onRemove((_player, id) => {
    const s = spheres.get(id);
    if (!s) return;
    s.mesh.material?.dispose();
    s.mesh.dispose();
    spheres.delete(id);
  });

  ctx.onFrame((dt) => {
    const t = 1 - Math.exp((-SMOOTHING * dt) / 1000);
    for (const { mesh, player } of spheres.values()) {
      mesh.position.x += (player.x - mesh.position.x) * t;
      mesh.position.y += (player.y + RADIUS - mesh.position.y) * t;
      mesh.position.z += (player.z - mesh.position.z) * t;
    }
  });
}
