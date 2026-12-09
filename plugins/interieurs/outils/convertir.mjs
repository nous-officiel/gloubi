/**
 * Convertit un modèle FBX du pack Cozy Interiors en .glb prêt pour gloubi (hors du jeu, à la main).
 *
 *   node convertir.mjs CI_Living_Sofa_ThreeSeat.fbx CI_Theme_Honey.png ../assets/Living_Sofa_ThreeSeat.glb
 *
 * Il faut three et @gltf-transform (dans un dossier à part : npm i three @gltf-transform/core @gltf-transform/functions).
 * Ce que ça fait : garde le LOD0 (pas les _LOD1 ni les _COL de collision), met la palette du
 * thème en texture (filtre « nearest » : une couleur unie par face), inverse le V des UV pour
 * glTF, garde l'occlusion du pack (canal R des couleurs de sommet) en gris, et choisit le
 * matériau d'après celui du pack (Emissive : brille, Glass : transparent, TwoSided : deux faces).
 */
import { readFileSync } from "node:fs";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { Document, NodeIO, TextureInfo } from "@gltf-transform/core";
import { weld, dedup, prune } from "@gltf-transform/functions";
globalThis.self = globalThis; globalThis.window = globalThis;
async function convert(inp, pal, out) {
const buf = readFileSync(inp);
const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
root.updateMatrixWorld(true);
const doc = new Document(); const B = doc.createBuffer();
const tex = doc.createTexture("palette").setImage(readFileSync(pal)).setMimeType("image/png");
const mats = {};
function mat(name) {
  if (mats[name]) return mats[name];
  const m = doc.createMaterial(name).setBaseColorTexture(tex).setRoughnessFactor(0.85).setMetallicFactor(0);
  m.getBaseColorTextureInfo().setMagFilter(TextureInfo.MagFilter.NEAREST).setMinFilter(TextureInfo.MinFilter.NEAREST);
  if (/Emissive/.test(name)) { m.setEmissiveTexture(tex).setEmissiveFactor([1, 1, 1]);
    m.getEmissiveTextureInfo().setMagFilter(TextureInfo.MagFilter.NEAREST).setMinFilter(TextureInfo.MinFilter.NEAREST); }
  if (/Glass/.test(name)) m.setAlphaMode("BLEND").setBaseColorFactor([1, 1, 1, 0.35]);
  if (/TwoSided/.test(name)) m.setDoubleSided(true);
  return (mats[name] = m);
}
const scene = doc.createScene("scene");
let n = 0;
root.traverse(o => {
  if (!o.isMesh) return;
  if (/_LOD[1-9]|_COL$/.test(o.name)) return;            // garde seulement le LOD0
  const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
  const P = g.attributes.position.array, N = g.attributes.normal?.array, U = g.attributes.uv.array, C = g.attributes.color?.array;
  const cnt = g.attributes.position.count;
  const uv = new Float32Array(cnt * 2);
  for (let i = 0; i < cnt; i++) { uv[2*i] = U[2*i]; uv[2*i+1] = 1 - U[2*i+1]; }
  let col;
  if (C) { col = new Float32Array(cnt * 3); for (let i = 0; i < cnt; i++) { const ao = 0.35 + 0.65 * C[3*i]; col[3*i] = col[3*i+1] = col[3*i+2] = ao; } }
  const acc = (a, t) => doc.createAccessor().setArray(a).setType(t).setBuffer(B);
  const mesh = doc.createMesh(o.name);
  const mlist = [].concat(o.material);
  const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : cnt, materialIndex: 0 }];
  const pos = acc(new Float32Array(P), "VEC3"), nor = N && acc(new Float32Array(N), "VEC3"), tc = acc(uv, "VEC2"), cc = col && acc(col, "VEC3");
  for (const gr of groups) {
    const idx = new Uint32Array(gr.count);
    for (let i = 0; i < gr.count; i++) idx[i] = g.index ? g.index.array[gr.start + i] : gr.start + i;
    const p = doc.createPrimitive().setAttribute("POSITION", pos).setAttribute("TEXCOORD_0", tc).setIndices(acc(idx, "SCALAR"))
      .setMaterial(mat(mlist[gr.materialIndex]?.name || "CI_M_Soft"));
    if (nor) p.setAttribute("NORMAL", nor); if (cc) p.setAttribute("COLOR_0", cc);
    mesh.addPrimitive(p);
  }
  scene.addChild(doc.createNode(o.name).setMesh(mesh)); n++;
});
await doc.transform(dedup(), weld(), prune());
const { getBounds } = await import("@gltf-transform/core");
const bb = getBounds(scene);
await new NodeIO().write(out, doc);
return { meshes: n, min: bb.min, max: bb.max };
}

const [inp, pal, out] = process.argv.slice(2);
const r = await convert(inp, pal, out);
console.log(out, "taille (m) :", [0, 1, 2].map((i) => (r.max[i] - r.min[i]).toFixed(2)).join(" x "));
