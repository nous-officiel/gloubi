/**
 * La voile au-dessus des joueurs sous parachute : un dôme à bandes de couleur, des suspentes,
 * qui se déploie en une demi-seconde et se balance un peu.
 */
import { Color3, Mesh, MeshBuilder, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../peeps/types.js";
import type {} from "../son/types.js";
import "./types.js";

const HAUT = 4.2; // hauteur de la voile au-dessus de la tête
const LARGE = 5.5;

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  const parachutes = ctx.component("parachute");
  const voiles = new Map<string, { racine: TransformNode; mat: StandardMaterial; t: number }>();
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };

  const creer = (id: string) => {
    const racine = new TransformNode(`parachute-${id}`, scene);
    const dome = MeshBuilder.CreateSphere(`parachute-dome-${id}`, { diameter: LARGE, slice: 0.5, segments: 12, sideOrientation: Mesh.DOUBLESIDE }, scene);
    dome.scaling.y = 0.45;
    dome.position.y = HAUT;
    dome.parent = racine;
    // Bandes de couleur : la couleur du joueur et du blanc, par secteur.
    const couleur = Color3.FromHexString(ctx.component("peep").get(id)?.color ?? "#ff6b4a");
    const pos = dome.getVerticesData("position")!;
    const cols = new Float32Array((pos.length / 3) * 4);
    for (let i = 0; i < pos.length / 3; i++) {
      const a = Math.atan2(pos[i * 3 + 2]!, pos[i * 3]!);
      const blanc = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8) % 2 === 0;
      const c = blanc ? new Color3(0.96, 0.95, 0.9) : couleur;
      cols.set([c.r, c.g, c.b, 1], i * 4);
    }
    dome.setVerticesData("color", cols);
    const mat = new StandardMaterial(`parachute-mat-${id}`, scene);
    mat.specularColor = new Color3(0.1, 0.1, 0.1);
    mat.backFaceCulling = false;
    dome.material = mat;
    // Suspentes : de la tête au bord de la voile.
    const lignes: Vector3[][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      lignes.push([new Vector3(0, 0.4, 0), new Vector3(Math.cos(a) * LARGE * 0.48, HAUT, Math.sin(a) * LARGE * 0.48)]);
    }
    const fils = MeshBuilder.CreateLineSystem(`parachute-fils-${id}`, { lines: lignes }, scene);
    fils.color = new Color3(0.2, 0.2, 0.2);
    fils.parent = racine;
    for (const m of [dome, fils]) m.isPickable = false;
    racine.scaling.setAll(0.05);
    voiles.set(id, { racine, mat, t: 0 });
    ctx.emit("son:jouer", { son: [1.4, 0.1, 140, 0.02, 0.08, 0.25, 4, 0.5, 4, 0, 0, 0, 0, 0.8, 0, 0, 0, 0.5, 0.1], sur: id, volume: 0.8 });
  };
  const jeter = (id: string) => {
    const v = voiles.get(id);
    if (!v) return;
    v.racine.getChildMeshes().forEach((m) => m.dispose());
    v.mat.dispose();
    v.racine.dispose();
    voiles.delete(id);
  };
  parachutes.onRemove((_p, id) => jeter(id));

  ctx.onFrame((dt) => {
    for (const [id, p] of parachutes.entries()) {
      if (p.ouvert && !voiles.has(id)) creer(id);
      if (!p.ouvert && voiles.has(id)) jeter(id);
    }
    for (const [id, v] of voiles) {
      const q = ctx.pose(id, pose);
      if (!q) continue;
      v.t += dt / 1000;
      v.racine.position.set(q.x, q.y, q.z);
      const s = Math.min(1, v.t / 0.5);
      v.racine.scaling.set(s, 0.3 + 0.7 * s, s);
      // Un léger balancement.
      v.racine.rotation.set(Math.sin(v.t * 1.3) * 0.08, v.t * 0.2, Math.cos(v.t * 1.1) * 0.08);
    }
  });
}
