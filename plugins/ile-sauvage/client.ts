/**
 * L'Île Sauvage, côté client : le relief (calculé ici, le même que sur le serveur), la mer, les
 * forêts (instances, sans entités), les modèles des meubles et objets, et le nom des lieux qu'on
 * traverse. Sous l'eau, tout devient bleu.
 */
import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { altitude, aplatir, haut, planetiser } from "../physics/planete.js";
import { direction, GLOBE, maillageFace, morceaux, versCarte } from "./globe.js";
import { arbres, foret, hasard, hauteur, lieuEn, MER, nuance, rochers, type Lieu } from "./terrain.js";

const modeles = import.meta.glob("./assets/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

// Couleurs du sol, de la plage au sommet.
const SABLE = new Color3(0.86, 0.78, 0.56);
const HERBE = new Color3(0.36, 0.56, 0.24);
const HERBE_SECHE = new Color3(0.55, 0.58, 0.3);
const FORET = new Color3(0.22, 0.4, 0.18);
const ROCHE = new Color3(0.46, 0.43, 0.4);
const NEIGE = new Color3(0.93, 0.94, 0.97);
const FOND = new Color3(0.55, 0.5, 0.36);

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  for (const [chemin, url] of Object.entries(modeles)) {
    ctx.emit("render:modele", { nom: chemin.slice("./assets/".length, -".glb".length), url });
  }

  // Le relief : les morceaux du globe (globe.ts), les mêmes triangles que les collisions.
  const ms = morceaux();
  for (let f = 0; f < 6; f++) ctx.emit("physics:maillage", { id: `planete-${f}`, ...maillageFace(ms, f) });

  // --- Le relief --------------------------------------------------------------------------------
  const solMat = new StandardMaterial("ile-sauvage-sol-mat", scene);
  solMat.diffuseTexture = grain(ctx, 7);
  solMat.specularColor = new Color3(0.03, 0.03, 0.03);
  const bruit = hasard(5);
  const c = new Color3();
  const up = { x: 0, y: 0, z: 0 };
  for (const mo of ms) {
    const m = mo.n + 1;
    const nv = m * m;
    // Une jupe : les sommets du bord, repris 4 m plus près du centre (cache les fentes entre morceaux).
    const bord: number[] = [];
    for (let i = 0; i < m; i++) bord.push(i);
    for (let j = 1; j < m; j++) bord.push(j * m + m - 1);
    for (let i = m - 2; i >= 0; i--) bord.push((m - 1) * m + i);
    for (let j = m - 2; j > 0; j--) bord.push(j * m);
    const total = nv + bord.length;
    const positions = new Float32Array(total * 3);
    positions.set(mo.positions);
    const couleurs = new Float32Array(total * 4);
    const uvs = new Float32Array(total * 2);
    for (let k = 0; k < bord.length; k++) {
      const v = bord[k]!;
      const x = mo.positions[v * 3]! - GLOBE.x;
      const y = mo.positions[v * 3 + 1]! - GLOBE.y;
      const z = mo.positions[v * 3 + 2]! - GLOBE.z;
      const r = Math.hypot(x, y, z);
      const kk = (r - 4) / r;
      positions.set([GLOBE.x + x * kk, GLOBE.y + y * kk, GLOBE.z + z * kk], (nv + k) * 3);
    }
    const nb = bord.length;
    const indices = new Uint32Array(mo.indices.length + nb * 6);
    indices.set(mo.indices);
    let o = mo.indices.length;
    for (let k = 0; k < nb; k++) {
      // Un quad entre deux sommets du bord et leurs copies, dans le même sens que le bord.
      const a = bord[k]!;
      const b = bord[(k + 1) % nb]!;
      const a2 = nv + k;
      const b2 = nv + ((k + 1) % nb);
      indices.set([a, b, a2, b, b2, a2], o);
      o += 6;
    }
    const normales = new Float32Array(total * 3);
    VertexData.ComputeNormals(positions, mo.indices, normales); // le relief seul
    for (let v = 0; v < total; v++) {
      const s = v < nv ? v : bord[v - nv]!;
      const x = mo.carte[s * 2]!;
      const z = mo.carte[s * 2 + 1]!;
      const h = mo.altitudes[s]!;
      uvs.set([x / 6, z / 6], v * 2);
      if (v >= nv) normales.set(normales.subarray(s * 3, s * 3 + 3), v * 3);
      // Pente : écart entre la normale et le haut local.
      haut(mo.positions[s * 3]!, mo.positions[s * 3 + 1]!, mo.positions[s * 3 + 2]!, up, GLOBE);
      const cos = Math.min(1, normales[s * 3]! * up.x + normales[s * 3 + 1]! * up.y + normales[s * 3 + 2]! * up.z);
      const pente = Math.sqrt(Math.max(0, 1 - cos * cos)) / Math.max(0.05, cos);
      const bv = bruit() * 0.08 - 0.04;
      teinte(h, pente, x, z, c);
      couleurs.set([c.r + bv, c.g + bv, c.b + bv, 1], v * 4);
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normales;
    data.colors = couleurs;
    data.uvs = uvs;
    const sol = new Mesh(`ile-sauvage-sol-${mo.face}-${mo.ci}-${mo.cj}`, scene);
    data.applyToMesh(sol);
    sol.material = solMat;
    sol.receiveShadows = true;
    sol.isPickable = false;
    sol.freezeWorldMatrix();
  }

  // --- La mer : une sphère au niveau de la mer, les vagues tracées sur la carte de l'île ---------
  const merMat = new StandardMaterial("ile-sauvage-mer-mat", scene);
  merMat.diffuseColor = new Color3(0.08, 0.32, 0.45);
  merMat.specularColor = new Color3(0.6, 0.6, 0.55);
  merMat.specularPower = 96;
  merMat.alpha = 0.82;
  const vagues = grain(ctx, 3, true);
  vagues.uScale = vagues.vScale = 1 / 15;
  merMat.bumpTexture = vagues;
  merMat.bumpTexture.level = 0.35;
  merMat.backFaceCulling = false;
  const D = 48;
  const dir = { x: 0, y: 0, z: 0 };
  const pc = { x: 0, z: 0, t: 0 };
  for (let f = 0; f < 6; f++) {
    const m = D + 1;
    const positions = new Float32Array(m * m * 3);
    const uvs = new Float32Array(m * m * 2);
    const normales = new Float32Array(m * m * 3);
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) {
        const k = j * m + i;
        direction(f, -1 + (2 * i) / D, -1 + (2 * j) / D, dir);
        versCarte(dir, pc);
        positions.set([GLOBE.x + dir.x * GLOBE.rayon, GLOBE.y + dir.y * GLOBE.rayon, GLOBE.z + dir.z * GLOBE.rayon], k * 3);
        normales.set([dir.x, dir.y, dir.z], k * 3);
        uvs.set([pc.x, pc.z], k * 2);
      }
    }
    const indices = new Uint32Array(D * D * 6);
    let o = 0;
    for (let j = 0; j < D; j++) {
      for (let i = 0; i < D; i++) {
        const a = j * m + i;
        indices.set([a, a + m, a + 1, a + 1, a + m, a + m + 1], o);
        o += 6;
      }
    }
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normales;
    data.uvs = uvs;
    const mer = new Mesh(`ile-sauvage-mer-${f}`, scene);
    data.applyToMesh(mer);
    mer.material = merMat;
    mer.isPickable = false;
    mer.receiveShadows = true;
    mer.freezeWorldMatrix();
  }

  /** Matrice d'un objet posé sur l'île : (x, z) de la carte, y au-dessus du sol, tourné de `rot`, à l'échelle `e`. */
  const poseIle = (x: number, y: number, z: number, rot: number, e: Vector3, out: Matrix) => {
    const t = planetiser({ x, y: MER + hauteur(x, z) + y, z, ...quat(rot) });
    Matrix.ComposeToRef(e, new Quaternion(t.qx, t.qy, t.qz, t.qw), new Vector3(t.x, t.y, t.z), out);
  };

  // --- Les forêts (instances : pas d'entités, les troncs solides viennent du serveur) ----------
  const sapin = arbreModele(ctx, "sapin");
  const feuillu = arbreModele(ctx, "feuillu");
  const listes = { sapin: [] as number[], feuillu: [] as number[] };
  const m = new Matrix();
  for (const a of arbres()) {
    const s = a.h;
    poseIle(a.x, -0.35, a.z, a.rot, new Vector3(s, s, s), m);
    listes[a.sorte].push(...m.toArray());
  }
  sapin.thinInstanceSetBuffer("matrix", new Float32Array(listes.sapin), 16, true);
  feuillu.thinInstanceSetBuffer("matrix", new Float32Array(listes.feuillu), 16, true);

  // --- Les rochers (instances ; leur boîte de collision vient du serveur) ----------------------
  const rocher = rocherModele(ctx);
  const pierres: number[] = [];
  for (const r of rochers()) {
    poseIle(r.x, r.t * 0.25 - 0.05, r.z, r.rot, new Vector3(r.t * 1.4, r.t * 0.95, r.t * 1.2), m);
    pierres.push(...m.toArray());
  }
  rocher.thinInstanceSetBuffer("matrix", new Float32Array(pierres), 16, true);

  // --- Sous l'eau, et le nom des lieux ------------------------------------------------------------
  const panneau = document.createElement("div");
  panneau.style.cssText =
    "position:absolute;top:18%;left:50%;transform:translateX(-50%);font:600 28px system-ui,sans-serif;color:#fff;" +
    "text-shadow:0 2px 8px #000a;letter-spacing:.06em;opacity:0;transition:opacity .8s;text-align:center";
  ctx.ui.appendChild(panneau);
  let efface = 0;
  const annonce = (texte: string, sous = "") => {
    panneau.textContent = texte;
    if (sous) {
      const petit = document.createElement("div");
      petit.style.cssText = "font-size:15px;font-weight:400;opacity:.85;margin-top:4px";
      petit.textContent = sous;
      panneau.appendChild(petit);
    }
    panneau.style.opacity = "1";
    efface = 3500;
  };
  ctx.onMessage<{ reste: number }>("rayon", ({ reste }) => {
    annonce(reste > 0 ? `${reste}…` : "Retour à la Place", reste > 0 ? "Le Rayon te ramène en haut, avec ton sac" : "");
  });

  let dernier: Lieu | undefined;
  let surIle = false;
  let brouillard: { couleur: Color3; densite: number } | undefined;
  const bleu = new Color3(0.05, 0.22, 0.32);
  ctx.onFrame((dt) => {
    if (efface > 0 && (efface -= dt) <= 0) panneau.style.opacity = "0";
    const vrai = ctx.selfId ? ctx.pose(ctx.selfId) : undefined;
    // Sur la carte de l'île (y : la hauteur d'avant, la mer à MER).
    const p = vrai ? aplatir({ x: vrai.x, y: vrai.y, z: vrai.z }) : undefined;
    if (p) {
      const ici = p.y < MER + 100 ? lieuEn(p.x, p.z) : undefined;
      if (ici && ici !== dernier) annonce(ici.nom);
      dernier = ici;
      const enBas = p.y < -60;
      if (enBas && !surIle) annonce("L'Île Sauvage", "Chacun pour soi. Le Rayon du phare ramène en haut.");
      surIle = enBas;
    }
    // Caméra sous l'eau : brouillard bleu et dense (le plugin ciel reprend la main en sortant).
    const cam = ctx.camera.globalPosition;
    const dessous = altitude(cam.x, cam.y, cam.z) < 0;
    if (dessous && !brouillard) {
      brouillard = { couleur: scene.fogColor.clone(), densite: scene.fogDensity };
    }
    if (dessous) {
      scene.fogColor.copyFrom(bleu);
      scene.fogDensity = 0.045;
    } else if (brouillard) {
      scene.fogColor.copyFrom(brouillard.couleur);
      scene.fogDensity = brouillard.densite;
      brouillard = undefined;
    }
  });
}

/** Lacet `rot` (rad) en quaternion. */
function quat(rot: number) {
  return { qx: 0, qy: Math.sin(rot / 2), qz: 0, qw: Math.cos(rot / 2) };
}

/** Couleur du sol : altitude `h`, pente (dénivelé par mètre), au point (x, z) de la carte. */
function teinte(h: number, pente: number, x: number, z: number, c: Color3) {
  if (h < 0) Color3.LerpToRef(SABLE, FOND, Math.min(1, -h / 6), c);
  else if (h < 2.2) c.copyFrom(SABLE);
  else if (h < 4) Color3.LerpToRef(SABLE, HERBE, (h - 2.2) / 1.8, c);
  else if (h < 30) {
    // Herbe grasse ou sèche par plaques, plus sombre sous les arbres.
    Color3.LerpToRef(HERBE, HERBE_SECHE, Math.max(0, Math.min(1, nuance(x, z) * 1.6 + 0.35)), c);
    Color3.LerpToRef(c, FORET, Math.max(0, Math.min(0.85, (foret(x, z) + 0.05) * 3)), c);
  } else if (h < 50) Color3.LerpToRef(FORET, ROCHE, (h - 30) / 20, c);
  else Color3.LerpToRef(ROCHE, NEIGE, Math.min(1, (h - 50) / 12), c);
  // Les pentes raides sont de la roche nue.
  if (h > 2 && pente > 0.55) Color3.LerpToRef(c, ROCHE, Math.min(1, (pente - 0.55) * 2.5), c);
}

/** Une petite texture de grain (gris clair), répétée : donne de la matière au sol et à la mer. */
function grain(ctx: ClientContext, graine: number, relief = false): Texture {
  const taille = 128;
  const tex = new DynamicTexture(`ile-sauvage-grain-${graine}`, taille, ctx.scene, true);
  const c2d = tex.getContext() as CanvasRenderingContext2D;
  const img = c2d.createImageData(taille, taille);
  const r = hasard(graine);
  for (let i = 0; i < taille * taille; i++) {
    const v = relief ? 128 + (r() - 0.5) * 120 : 215 + r() * 40;
    img.data.set([v, relief ? v : v * 0.98, relief ? 255 : v * 0.94, 255], i * 4);
  }
  c2d.putImageData(img, 0, 0);
  tex.update();
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  if (!relief) tex.uScale = tex.vScale = 1;
  return tex;
}

/** Un rocher : une sphère facettée cabossée, grise. */
function rocherModele(ctx: ClientContext): Mesh {
  const mesh = MeshBuilder.CreateIcoSphere("ile-sauvage-rocher", { radius: 1, subdivisions: 2, flat: true, updatable: true }, ctx.scene);
  const pos = mesh.getVerticesData("position")!;
  // Même bosse pour un même point (les faces plates partagent leurs coins).
  const bosse = (x: number, y: number, z: number) => 0.78 + 0.32 * Math.abs(Math.sin(x * 4.1 + y * 2.3) * Math.cos(z * 3.7 - x * 1.3));
  const cols = new Float32Array((pos.length / 3) * 4);
  for (let i = 0; i < pos.length; i += 3) {
    const k = bosse(pos[i]!, pos[i + 1]!, pos[i + 2]!);
    pos[i]! *= k;
    pos[i + 1]! *= k * (pos[i + 1]! < 0 ? 0.6 : 1);
    pos[i + 2]! *= k;
    const g = 0.42 + (k - 0.78) * 0.4;
    cols.set([g, g * 0.98, g * 0.94, 1], (i / 3) * 4);
  }
  mesh.updateVerticesData("position", pos);
  mesh.setVerticesData("color", cols);
  const normales = new Float32Array(pos.length);
  VertexData.ComputeNormals(pos, mesh.getIndices()!, normales);
  mesh.updateVerticesData("normal", normales);
  const mat = new StandardMaterial("ile-sauvage-rocher-mat", ctx.scene);
  mat.specularColor = new Color3(0.05, 0.05, 0.05);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

/** Un arbre en un seul mesh à couleurs par sommet (tronc + feuillage), à instancier. */
function arbreModele(ctx: ClientContext, sorte: "sapin" | "feuillu"): Mesh {
  const { scene } = ctx;
  const parts: Mesh[] = [];
  const teinte = (mesh: Mesh, col: Color3) => {
    const n = mesh.getTotalVertices();
    const cols = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) cols.set([col.r, col.g, col.b, 1], i * 4);
    mesh.setVerticesData("color", cols);
    parts.push(mesh);
  };
  if (sorte === "sapin") {
    const tronc = MeshBuilder.CreateCylinder("t", { diameter: 0.5, height: 3, tessellation: 6 }, scene);
    tronc.position.y = 1.5;
    teinte(tronc, new Color3(0.36, 0.24, 0.14));
    const verts = [new Color3(0.16, 0.36, 0.2), new Color3(0.2, 0.42, 0.23), new Color3(0.25, 0.48, 0.27)];
    for (let i = 0; i < 3; i++) {
      const cone = MeshBuilder.CreateCylinder("c", { diameterBottom: 5 - i * 1.3, diameterTop: 0, height: 3.2, tessellation: 7 }, scene);
      cone.position.y = 3 + i * 1.9;
      teinte(cone, verts[i]!);
    }
  } else {
    const tronc = MeshBuilder.CreateCylinder("t", { diameterBottom: 0.6, diameterTop: 0.4, height: 3.5, tessellation: 6 }, scene);
    tronc.position.y = 1.75;
    teinte(tronc, new Color3(0.4, 0.27, 0.15));
    const touffes: Array<[number, number, number, number]> = [[0, 4.6, 0, 4.2], [1, 5.4, 0.6, 3], [-0.9, 5.2, -0.5, 3.2], [0.2, 6.2, -0.2, 2.6]];
    for (const [x, y, z, d] of touffes) {
      const s = MeshBuilder.CreateIcoSphere("f", { radius: d / 2, subdivisions: 1, flat: true }, scene);
      s.position.set(x, y, z);
      teinte(s, new Color3(0.3 + x * 0.03, 0.5, 0.22));
    }
  }
  const mesh = Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = `ile-sauvage-${sorte}`;
  const mat = new StandardMaterial(`ile-sauvage-${sorte}-mat`, scene);
  mat.specularColor = Color3.Black();
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}
