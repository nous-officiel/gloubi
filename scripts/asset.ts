/**
 * pnpm asset : trouver des assets gratuits (CC0) et les mettre dans un plugin, prêts à charger.
 *
 *   pnpm asset cherche <mots en anglais…> [--type modele|texture|ciel|son] [--n 15]
 *   pnpm asset prends <id> <plugin> [--nom nom-du-fichier] [--max 1024] [--anims Idle,Walk]
 *   pnpm asset optimise <fichier.glb|.gltf> [--max 1024] [--anims Idle,Walk]   (tes modèles : Meshy, Blender…)
 *
 * --max : côté maximal des textures, en pixels. --anims : animations à garder (les autres sont retirées).
 *
 * Sources, toutes sans compte ni clé : Poly Haven (modèles réalistes, textures, ciels HDRI),
 * ambientCG (textures), et des packs low-poly sur GitHub (KayKit, Kenney, avec quelques sons).
 * Pour en ajouter un : une ligne dans PACKS (un dépôt GitHub qui contient des .glb/.gltf/.ogg).
 * L'index est gardé une semaine dans node_modules/.cache/gloubi-asset (--frais pour le refaire).
 */
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Logger, NodeIO, getBounds, type Document } from "@gltf-transform/core";
import { dedup, prune, textureCompress, weld } from "@gltf-transform/functions";
import { unzipSync } from "fflate";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative } from "node:path";
import sharp from "sharp";

type Kind = "modele" | "texture" | "ciel" | "son";
interface Entry {
  id: string;
  kind: Kind;
  name: string;
  /** Mots-clés (nom, tags, catégories), en minuscules. */
  words: string;
  /** Auteur ou source, pour les crédits. */
  by: string;
  /** Page web de l'asset, ou fichier à télécharger pour les packs GitHub. */
  url: string;
}

/** Packs GitHub servis par jsDelivr : [préfixe d'id, dépôt, auteur]. */
const PACKS: [string, string, string][] = [
  ["kaykit-prototype", "KayKit-Game-Assets/KayKit-Prototype-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-city", "KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-dungeon", "KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-adventures", "KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-furniture", "KayKit-Game-Assets/KayKit-Furniture-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-restaurant", "KayKit-Game-Assets/KayKit-Restaurant-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-halloween", "KayKit-Game-Assets/KayKit-Halloween-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-space", "KayKit-Game-Assets/KayKit-Space-Base-Bits-1.0", "KayKit (Kay Lousberg)"],
  ["kaykit-hex", "KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0", "KayKit (Kay Lousberg)"],
  ["kenney-city", "KenneyNL/Starter-Kit-City-Builder", "Kenney"],
  ["kenney-platformer", "KenneyNL/Starter-Kit-3D-Platformer", "Kenney"],
  ["kenney-racing", "KenneyNL/Starter-Kit-Racing", "Kenney"],
  ["kenney-fps", "KenneyNL/Starter-Kit-FPS", "Kenney"],
];

const ROOT = join(import.meta.dirname, "..");
const CACHE = join(ROOT, "node_modules", ".cache", "gloubi-asset", "index.json");
const WEEK = 7 * 24 * 3600 * 1000;
const UA = { "User-Agent": "gloubi-asset (jeu libre, https://github.com/nous-officiel/gloubi)" };
const BIG = 1.5 * 1024 * 1024;

// ---------------------------------------------------------------- réseau

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} : ${url}`);
  return res;
}
const json = async <T = any>(url: string): Promise<T> => (await get(url)).json() as Promise<T>;
const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer());

// ---------------------------------------------------------------- index

async function polyhaven(): Promise<Entry[]> {
  const kinds: [string, Kind][] = [["models", "modele"], ["textures", "texture"], ["hdris", "ciel"]];
  const out: Entry[] = [];
  for (const [t, kind] of kinds) {
    const all = await json<Record<string, { name: string; tags?: string[]; categories?: string[] }>>(
      `https://api.polyhaven.com/assets?t=${t}`,
    );
    for (const [id, a] of Object.entries(all)) {
      out.push({
        id: `polyhaven:${id}`, kind, name: a.name, by: "Poly Haven", url: `https://polyhaven.com/a/${id}`,
        words: [id, a.name, ...(a.tags ?? []), ...(a.categories ?? [])].join(" ").toLowerCase(),
      });
    }
  }
  return out;
}

async function ambientcg(): Promise<Entry[]> {
  const d = await json<{ foundAssets: { assetId: string; displayName: string; tags?: string[]; category?: string }[] }>(
    "https://ambientcg.com/api/v2/full_json?type=Material&limit=5000&include=tagData",
  );
  return d.foundAssets.map((a) => ({
    id: `ambientcg:${a.assetId}`, kind: "texture" as const, name: a.displayName, by: "ambientCG",
    url: `https://ambientcg.com/view?id=${a.assetId}`,
    words: [a.assetId, a.displayName, a.category ?? "", ...(a.tags ?? [])].join(" ").toLowerCase(),
  }));
}

const KIND_OF_EXT: Record<string, Kind> = { ".glb": "modele", ".gltf": "modele", ".ogg": "son", ".wav": "son", ".mp3": "son" };

async function pack([prefix, repo, by]: [string, string, string]): Promise<Entry[]> {
  const d = await json<{ files: { name: string }[] }>(`https://data.jsdelivr.com/v1/packages/gh/${repo}@main?structure=flat`);
  const byId = new Map<string, Entry>();
  for (const { name: path } of d.files) {
    const ext = path.endsWith(".gltf.glb") ? ".glb" : extname(path).toLowerCase();
    const kind = KIND_OF_EXT[ext];
    if (!kind) continue;
    // Id court : le chemin sans le préfixe commun du pack ni l'extension.
    const short = path
      .replace(/^\/addons\/[^/]+\//, "/")
      .replace(/^\/([A-Za-z]+\/)?gltf\//, "/")
      .replace(/^\/(models|sounds|audio)\//, "/")
      .replace(/^\//, "")
      .replace(/(\.gltf)?\.(glb|gltf|ogg|wav|mp3)$/i, "");
    const id = `${prefix}:${short}`;
    if (byId.has(id) && ext !== ".glb") continue; // le .glb (autonome) l'emporte sur le .gltf
    byId.set(id, {
      id, kind, name: basename(short), by, url: `https://cdn.jsdelivr.net/gh/${repo}@main${path}`,
      words: `${short.replace(/[/_-]/g, " ")} ${prefix.replace("-", " ")}`.toLowerCase(),
    });
  }
  return [...byId.values()];
}

async function index(fresh: boolean): Promise<Entry[]> {
  if (!fresh && existsSync(CACHE) && Date.now() - statSync(CACHE).mtimeMs < WEEK) {
    return JSON.parse(readFileSync(CACHE, "utf8")) as Entry[];
  }
  console.error("Construction de l'index (une fois par semaine)…");
  const sources: [string, () => Promise<Entry[]>][] = [
    ["Poly Haven", polyhaven], ["ambientCG", ambientcg], ...PACKS.map((p) => [p[1], () => pack(p)] as [string, () => Promise<Entry[]>]),
  ];
  const results = await Promise.all(sources.map(async ([name, fn]) => {
    try { return await fn(); } catch (e) { console.error(`  ${name} injoignable (${(e as Error).message}), ignoré.`); return []; }
  }));
  const all = results.flat();
  mkdirSync(dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(all));
  return all;
}

// ---------------------------------------------------------------- recherche

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

function search(all: Entry[], query: string[], kind: Kind | undefined, n: number) {
  const words = query.map(norm).filter(Boolean);
  const scored = all.flatMap((e) => {
    if (kind && e.kind !== kind) return [];
    const tokens = e.words.split(/[^a-z0-9]+/);
    const name = norm(e.name);
    let hit = 0, score = 0;
    for (const w of words) {
      const ok = tokens.some((t) => t === w || (w.length >= 3 && t.startsWith(w)) || (t.length >= 4 && w.startsWith(t)));
      if (ok) { hit++; score += name.includes(w) ? 2 : 1; }
    }
    return hit ? [{ e, hit, score }] : [];
  });
  scored.sort((a, b) => b.hit - a.hit || b.score - a.score || a.e.id.length - b.e.id.length);
  const best = scored.filter((s) => s.hit === scored[0]?.hit);
  for (const { e } of best.slice(0, n)) console.log(`${e.id.padEnd(44)} ${e.kind.padEnd(7)} ${e.name}`);
  if (!best.length) console.log("Rien trouvé. Essaie d'autres mots, en anglais (crate, tree, wood, explosion…).");
  else if (best.length > n) console.log(`… et ${best.length - n} autres (--n ${best.length} pour tout voir, ou précise la recherche).`);
}

// ---------------------------------------------------------------- optimisation glTF

async function optimise(input: string, output: string, max: number, keep?: string[]) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc: Document = await io.read(input);
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  const total = doc.getRoot().listAnimations().length;
  const unknown = keep?.filter((k) => !doc.getRoot().listAnimations().some((a) => a.getName() === k)) ?? [];
  if (unknown.length) console.log(`--anims : introuvable(s) dans ce modèle : ${unknown.join(", ")}`);
  for (const a of doc.getRoot().listAnimations()) {
    if (!keep || keep.includes(a.getName())) continue;
    // Retirer aussi les échantillons, sinon leurs données restent dans le fichier.
    for (const s of a.listSamplers()) s.dispose(); // prune() retire ensuite les données orphelines
    for (const c of a.listChannels()) c.dispose();
    a.dispose();
  }
  await doc.transform(dedup(), prune(), weld(), textureCompress({ encoder: sharp, resize: [max, max] }));
  await io.write(output, doc);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const size = scene ? (({ min, max: M }) => M.map((v, i) => +(v - min[i]!).toFixed(2)))(getBounds(scene)) : undefined;
  return { bytes: statSync(output).size, size, total, anims: doc.getRoot().listAnimations().map((a) => a.getName()) };
}

/**
 * Télécharge un .gltf ou un .glb et les fichiers qu'il cite (textures, .bin, relatifs à son
 * adresse ou donnés par `files`) dans dir ; renvoie le chemin local du modèle.
 */
async function fetchModel(url: string, dir: string, files?: Record<string, { url: string }>): Promise<string> {
  const main = join(dir, basename(new URL(url).pathname));
  const data = await bytes(url);
  writeFileSync(main, data);
  // Un .glb commence par 12 octets d'en-tête, puis le bloc JSON (longueur sur 4 octets, type, contenu).
  const isGlb = new TextDecoder().decode(data.subarray(0, 4)) === "glTF";
  const text = isGlb ? new TextDecoder().decode(data.subarray(20, 20 + new DataView(data.buffer).getUint32(12, true))) : new TextDecoder().decode(data);
  const doc = JSON.parse(text) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
  const uris = [...(doc.buffers ?? []), ...(doc.images ?? [])].map((x) => x.uri).filter((u): u is string => !!u && !u.startsWith("data:"));
  await Promise.all(uris.map(async (uri) => {
    const rel = decodeURIComponent(uri);
    const dest = join(dir, rel);
    if (relative(dir, dest).startsWith("..")) throw new Error(`chemin refusé dans le modèle : ${uri}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, await bytes(files?.[rel]?.url ?? new URL(uri, url).href));
  }));
  return main;
}

// ---------------------------------------------------------------- prendre un asset

const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "asset";
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} Mo` : `${Math.ceil(n / 1024)} Ko`);

function report(r: Awaited<ReturnType<typeof optimise>>) {
  if (r.anims.length) console.log(`animations (${r.anims.length}${r.total > r.anims.length ? ` sur ${r.total}` : ""}) : ${r.anims.join(", ")}`);
  if (r.bytes <= BIG) return;
  console.log(r.anims.length > 5
    ? "Gros fichier : chaque joueur le télécharge. Garde seulement tes animations : --anims Idle,Walk,…"
    : "Gros fichier : chaque joueur le télécharge. Essaie --max 512 (textures plus petites).");
}

async function take(e: Entry, plugin: string, nom: string, max: number, keep?: string[]) {
  const dir = join(ROOT, "plugins", plugin);
  if (!existsSync(join(dir, "plugin.json"))) throw new Error(`plugins/${plugin} n'existe pas (pnpm new-plugin ${plugin}).`);
  const assets = join(dir, "assets");
  mkdirSync(assets, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "gloubi-asset-"));
  const [source, ref] = [e.id.slice(0, e.id.indexOf(":")), e.id.slice(e.id.indexOf(":") + 1)];
  let made: string;
  try {
    if (e.kind === "modele") {
      let input: string;
      if (source === "polyhaven") {
        const f = await json(`https://api.polyhaven.com/files/${ref}`);
        const g = f.gltf["1k"].gltf as { url: string; include: Record<string, { url: string }> };
        input = await fetchModel(g.url, tmp, g.include);
      } else input = await fetchModel(e.url, tmp);
      made = `${nom}.glb`;
      const r = await optimise(input, join(assets, made), max, keep);
      console.log(`plugins/${plugin}/assets/${made} (${kb(r.bytes)})${r.size ? `, taille ${r.size.join(" × ")} m (l × h × p)` : ""}`);
      report(r);
      console.log(`
import { LoadAssetContainerAsync } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import url from "./assets/${made}?url";
const modele = await LoadAssetContainerAsync(url, ctx.scene); // puis modele.instantiateModelsToScene() par copie`);
    } else if (e.kind === "texture") {
      const want: Record<string, string> = { couleur: "", normale: "", rugosite: "" };
      const out = join(assets, nom);
      mkdirSync(out, { recursive: true });
      if (source === "polyhaven") {
        const f = await json(`https://api.polyhaven.com/files/${ref}`);
        const pick = (k: string) => f[k]?.["1k"]?.jpg?.url as string | undefined;
        for (const [to, from] of [["couleur", "Diffuse"], ["normale", "nor_gl"], ["rugosite", "Rough"]] as const) {
          const u = pick(from);
          if (u) { writeFileSync(join(out, `${to}.jpg`), await bytes(u)); want[to] = "ok"; }
        }
      } else {
        const zip = unzipSync(await bytes(`https://ambientcg.com/get?file=${ref}_1K-JPG.zip`));
        for (const [file, data] of Object.entries(zip)) {
          const to = /_Color\.jpg$/.test(file) ? "couleur" : /_NormalGL\.jpg$/.test(file) ? "normale" : /_Roughness\.jpg$/.test(file) ? "rugosite" : "";
          if (to) { writeFileSync(join(out, `${to}.jpg`), data); want[to] = "ok"; }
        }
      }
      made = `${nom}/`;
      const got = Object.keys(want).filter((k) => want[k]);
      console.log(`plugins/${plugin}/assets/${nom}/ : ${got.map((k) => `${k}.jpg`).join(", ")}`);
      console.log(`
import { StandardMaterial, Texture } from "@babylonjs/core";
import couleur from "./assets/${nom}/couleur.jpg?url";${got.includes("normale") ? `\nimport normale from "./assets/${nom}/normale.jpg?url";` : ""}
const mat = new StandardMaterial("${nom}", ctx.scene);
mat.diffuseTexture = new Texture(couleur, ctx.scene);${got.includes("normale") ? `\nmat.bumpTexture = new Texture(normale, ctx.scene);` : ""}
// Pour répéter la texture : (mat.diffuseTexture as Texture).uScale = (…).vScale = 4;`);
    } else if (e.kind === "ciel") {
      const f = await json(`https://api.polyhaven.com/files/${ref}`);
      made = `${nom}.hdr`;
      writeFileSync(join(assets, made), await bytes(f.hdri["1k"].hdr.url));
      console.log(`plugins/${plugin}/assets/${made} (${kb(statSync(join(assets, made)).size)})
import { HDRCubeTexture } from "@babylonjs/core";
import url from "./assets/${made}?url";
ctx.scene.environmentTexture = new HDRCubeTexture(url, ctx.scene, 256); // reflets ; createDefaultSkybox pour le voir`);
    } else {
      made = `${nom}${extname(new URL(e.url).pathname)}`;
      writeFileSync(join(assets, made), await bytes(e.url));
      console.log(`plugins/${plugin}/assets/${made} (${kb(statSync(join(assets, made)).size)})
import url from "./assets/${made}?url";
ctx.emit("son:jouer", { son: url, sur: entityId }); // plugin son (dependsOn: ["son"]) ; sur = d'où vient le son`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const credits = join(assets, "CREDITS.md");
  if (!existsSync(credits)) writeFileSync(credits, "# D'où viennent ces fichiers\n\n");
  appendFileSync(credits, `- \`${made}\` : ${e.name}, ${e.by} (CC0), ${e.url.includes("cdn.jsdelivr") ? `${e.id}` : e.url}\n`);
}

// ---------------------------------------------------------------- ligne de commande

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const [, v] = args.splice(i, 2);
  return v ?? "";
}

const USAGE = `pnpm asset cherche <mots en anglais…> [--type modele|texture|ciel|son] [--n 15]
pnpm asset prends <id> <plugin> [--nom nom] [--max 1024] [--anims Idle,Walk]
pnpm asset optimise <fichier.glb|.gltf> [--max 1024] [--anims Idle,Walk]`;

async function main() {
  const args = process.argv.slice(2);
  const fresh = args.includes("--frais");
  if (fresh) args.splice(args.indexOf("--frais"), 1);
  const type = flag(args, "type") as Kind | undefined;
  const n = Number(flag(args, "n") ?? 15);
  const max = Number(flag(args, "max") ?? 1024);
  const nomFlag = flag(args, "nom");
  const keep = flag(args, "anims")?.split(",").map((s) => s.trim()).filter(Boolean);
  const [cmd, ...rest] = args;

  if (cmd === "cherche" && rest.length) {
    if (type && !["modele", "texture", "ciel", "son"].includes(type)) throw new Error("--type : modele, texture, ciel ou son");
    search(await index(fresh), rest, type, n);
  } else if (cmd === "prends" && rest.length === 2) {
    const [id, plugin] = rest as [string, string];
    const e = (await index(fresh)).find((x) => x.id === id);
    if (!e) throw new Error(`${id} introuvable : copie un id donné par « pnpm asset cherche ».`);
    await take(e, plugin, slug(nomFlag ?? e.name), max, keep);
  } else if (cmd === "optimise" && rest.length === 1) {
    const input = rest[0]!;
    const before = statSync(input).size;
    const output = input.replace(/\.gltf$/i, ".glb");
    const tmp = join(mkdtempSync(join(tmpdir(), "gloubi-asset-")), "out.glb");
    const r = await optimise(input, tmp, max, keep);
    writeFileSync(output, readFileSync(tmp));
    rmSync(dirname(tmp), { recursive: true, force: true });
    console.log(`${output} : ${kb(before)} → ${kb(r.bytes)}${r.size ? `, taille ${r.size.join(" × ")} m` : ""}`);
    report(r);
  } else {
    console.log(USAGE);
    process.exitCode = cmd ? 1 : 0;
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
