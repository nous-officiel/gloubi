/**
 * Banc de mesure du client : sert le client buildé avec le vrai serveur, fait jouer des bots
 * (Node) qui courent et sautent, ouvre un navigateur, puis mesure :
 *   - le temps JavaScript par image (hors rendu GPU) et les images lentes ;
 *   - le temps passé à décoder les patchs reçus ;
 *   - les fonctions qui coûtent le plus (profil CPU), par fichier.
 *
 *   pnpm build && pnpm bench:client
 *   BENCH_BOTS=8 BENCH_SECONDS=10 pnpm bench:client
 *   BENCH_SANS_GPU=1 pnpm bench:client   (temps processeur seul : la mesure stable, voir plus bas)
 *   BENCH_QUALITE=basse                  (niveau du plugin qualite ; « haute » par défaut)
 *   BENCH_TAILLE=1280x720                (taille de la fenêtre, 960x540 par défaut)
 *   (pour des noms de fonctions lisibles : pnpm --filter @gloubi/client exec vite build --minify false)
 */
import { existsSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { Client as SdkClient, type Room } from "@colyseus/sdk";
import { chromium } from "playwright";
import { startGloubi } from "../packages/server/src/app.js";
import { ROOT } from "../packages/server/src/loader.js";

const BOTS = Number(process.env.BENCH_BOTS ?? 6);
const SECONDS = Number(process.env.BENCH_SECONDS ?? 8);
if (!existsSync(join(ROOT, "packages/client/dist/index.html"))) {
  console.error("[bench:client] client non buildé : lance d'abord `pnpm build`.");
  process.exit(1);
}
const port = await new Promise<number>((resolve) => {
  const s = createServer().listen(0, () => {
    const p = (s.address() as { port: number }).port;
    s.close(() => resolve(p));
  });
});
const gloubi = await startGloubi({ port, dbPath: ":memory:", serveClient: true, version: "bench" });

const bots: Room[] = [];
for (let i = 0; i < BOTS; i++) {
  const r = await new SdkClient(`http://localhost:${port}`).joinOrCreate("world", { name: `bench${i}` });
  r.onMessage("*", () => {});
  bots.push(r);
}
const inputs = bots.map((b) => b.input({ mode: "reliable" }) as unknown as { data: Record<string, unknown>; send(): void });
const SPREAD = Number(process.env.BENCH_SPREAD ?? 4); // s de course en ligne droite (0 : tous groupés)
const started = performance.now();
const loop = setInterval(() => {
  const t = (performance.now() - started) / 1000;
  inputs.forEach((input, i) => {
    // D'abord chacun part dans sa direction (les joueurs s'éparpillent), puis tourne en rond.
    const a = t < SPREAD ? (i * 2 * Math.PI) / inputs.length : t * 0.7 + i;
    input.data.move_x = Math.cos(a);
    input.data.move_z = Math.sin(a);
    input.data.move_jump = Math.random() < 0.03;
    input.send();
  });
}, 1000 / 30);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const [largeur, hauteur] = (process.env.BENCH_TAILLE ?? "960x540").split("x").map(Number);
const page = await browser.newPage({ viewport: { width: largeur!, height: hauteur! } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
// Qualité fixe (plugin qualite) : en auto, le rendu logiciel du headless la ferait tomber au minimum.
await page.addInitScript(`localStorage.setItem("gloubi.qualite", ${JSON.stringify(process.env.BENCH_QUALITE ?? "haute")})`);
// BENCH_LATENCE=40 : ms ajoutées dans chaque sens entre le navigateur et le serveur (un relais
// TCP qui retient les paquets), comme un vrai serveur distant. La prédiction rejoue alors
// autant d'entrées qu'il y en a en vol : c'est là qu'elle coûte.
const latence = Number(process.env.BENCH_LATENCE ?? 0);
let portPage = port;
if (latence > 0) {
  const relais = createServer((client) => {
    const serveur = connect(port, "127.0.0.1");
    const retarde = (de: Socket, vers: Socket) => {
      de.on("data", (b) => setTimeout(() => vers.writable && vers.write(b), latence));
      de.on("close", () => setTimeout(() => vers.destroy(), latence));
      de.on("error", () => vers.destroy());
    };
    retarde(client, serveur);
    retarde(serveur, client);
  });
  portPage = await new Promise<number>((r) => relais.listen(0, () => r((relais.address() as { port: number }).port)));
}
await page.goto(`http://localhost:${portPage}/`);
await page.waitForFunction(() => "gloubi" in globalThis, null, { timeout: 60_000 });
await new Promise((r) => setTimeout(r, 4000)); // Havok, modèles, premières chutes

// BENCH_SANS_GPU=1 : les appels de dessin sont comptés mais pas exécutés. En headless le rendu
// est logiciel (lent, et il dispute le processeur au reste) : sans lui, le temps par image est celui
// du processeur seul (Babylon, plugins, réseau). C'est la mesure stable pour comparer deux versions.
// Instrumentation dans la page (en texte : le code transpilé par tsx ne tourne pas tel quel dans la page).
await page.evaluate(`(() => {
  const g = globalThis.gloubi;
  const m = { frames: [], render: 0, decode: 0, decodes: 0, bytes: 0 };
  globalThis.__m = m;
  const dec = g.room.serializer && g.room.serializer.decoder;
  if (dec) {
    const orig = dec.decode.bind(dec);
    dec.decode = function (...a) {
      const t0 = performance.now();
      const r = orig(...a);
      m.decode += performance.now() - t0;
      m.decodes++;
      m.bytes += (a[0] && a[0].byteLength) || 0;
      return r;
    };
  }
  m.draws = 0;
  // Appels de dessin par passe : l'image, et chaque texture de rendu (carte d'ombres, halo…).
  m.passes = {};
  let passe = "image";
  const suivre = (rtt) => {
    if (!rtt || rtt.__bench) return;
    rtt.__bench = 1;
    rtt.onBeforeRenderObservable.add(() => { passe = rtt.name; });
    rtt.onAfterRenderObservable.add(() => { passe = "image"; });
  };
  setInterval(() => {
    for (const l of g.scene.lights) suivre(l.getShadowGenerator && l.getShadowGenerator() && l.getShadowGenerator().getShadowMap());
    for (const e of g.scene.effectLayers || []) suivre(e._mainTexture);
    for (const t of g.scene.customRenderTargets) suivre(t);
  }, 500);
  const gl = g.engine._gl;
  if (gl) for (const k of ["drawElements", "drawElementsInstanced", "drawArrays", "drawArraysInstanced"]) {
    const o = gl[k].bind(gl);
    gl[k] = function (...a) { m.draws++; m.passes[passe] = (m.passes[passe] || 0) + 1; ${process.env.BENCH_SANS_GPU ? "" : "return o(...a);"} };
  }
  const render = g.scene.render.bind(g.scene);
  g.scene.render = function (...a) {
    const t0 = performance.now();
    const r = render(...a);
    m.render += performance.now() - t0;
    return r;
  };
  let last = performance.now();
  function raf() {
    const now = performance.now();
    m.frames.push(now - last);
    last = now;
    requestAnimationFrame(raf);
  }
  requestAnimationFrame(raf);
})()`);

const cdp = await page.context().newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
await cdp.send("Profiler.start");
await new Promise((r) => setTimeout(r, SECONDS * 1000));
const { profile } = (await cdp.send("Profiler.stop")) as {
  profile: { nodes: Array<{ id: number; callFrame: { functionName: string; url: string; lineNumber: number }; children?: number[] }>; samples: number[]; timeDeltas: number[] };
};
const m = (await page.evaluate("({ ...globalThis.__m, frames: globalThis.__m.frames.slice(1) })")) as { frames: number[]; render: number; decode: number; decodes: number; bytes: number; draws: number; passes: Record<string, number> };
const scene = (await page.evaluate(`(() => {
  const g = globalThis.gloubi, s = g.scene;
  return { meshes: s.meshes.length, examines: s.getActiveMeshCandidates().length, actifs: s.getActiveMeshes().length, materiaux: s.materials.length, textures: s.textures.length, lumieres: s.lights.length,
    sommets: s.getTotalVertices(), entites: Object.keys(g.room.state.transform ? Object.fromEntries(g.room.state.transform) : {}).length };
})()`)) as Record<string, number>;
clearInterval(loop);

// Profil : temps propre par fonction, et temps total par fichier.
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map<number, number>();
for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i]!, (self.get(profile.samples[i]!) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
const fn = new Map<string, number>();
const files = new Map<string, number>();
let total = 0;
for (const [id, ms] of self) {
  const n = byId.get(id)!;
  const { functionName, url, lineNumber } = n.callFrame;
  if (["(idle)", "(program)", "(garbage collector)"].includes(functionName)) {
    fn.set(functionName, (fn.get(functionName) ?? 0) + ms);
    continue;
  }
  total += ms;
  const file = url.split("/").pop() || "(natif)";
  const key = `${functionName || "(anonyme)"} ${file}:${lineNumber + 1}`;
  fn.set(key, (fn.get(key) ?? 0) + ms);
  files.set(file, (files.get(file) ?? 0) + ms);
}

const frames = m.frames.sort((a, b) => a - b);
const pct = (p: number) => frames[Math.min(frames.length - 1, Math.floor(p * frames.length))]!;
console.log(`\n=== bench client : ${BOTS} bots, ${SECONDS} s, ${frames.length} images ===`);
console.log(`images : médiane ${pct(0.5).toFixed(1)} ms, p95 ${pct(0.95).toFixed(1)} ms, max ${pct(1).toFixed(1)} ms, > 50 ms : ${frames.filter((f) => f > 50).length}`);
console.log(`décodage des patchs : ${(m.decode / SECONDS).toFixed(1)} ms/s (${m.decodes} patchs, ${(m.bytes / SECONDS / 1024).toFixed(1)} Ko/s)`);
console.log(`scene.render (CPU, rendu logiciel en headless) : ${(m.render / frames.length).toFixed(1)} ms/image`);
console.log(`scène : ${JSON.stringify(scene)}`);
console.log(`appels de dessin par image : ${(m.draws / frames.length).toFixed(0)} (${Object.entries(m.passes).map(([k, n]) => `${k} ${(n / frames.length).toFixed(0)}`).join(", ")})`);
console.log(`JS actif (profil) : ${((total / (SECONDS * 1000)) * 100).toFixed(0)} %, soit ${(total / frames.length).toFixed(1)} ms par image, GC ${(((fn.get("(garbage collector)") ?? 0) / (SECONDS * 1000)) * 100).toFixed(0)} %`);
console.log(`\nfonctions les plus coûteuses (temps propre, ms/s) :`);
for (const [k, ms] of [...fn].filter(([k]) => !k.startsWith("(")).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${(ms / SECONDS).toFixed(1).padStart(6)}  ${k}`);
console.log(`\npar fichier (ms/s) :`);
for (const [k, ms] of [...files].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${(ms / SECONDS).toFixed(1).padStart(6)}  ${k}`);
if (errors.length) console.log(`\nerreurs de page : ${errors.slice(0, 5).join(" | ")}`);
if (process.env.BENCH_PROFILE) writeFileSync(process.env.BENCH_PROFILE, JSON.stringify(profile));

await browser.close();
for (const b of bots) await b.leave().catch(() => {});
await gloubi.stop();
process.exit(0);
