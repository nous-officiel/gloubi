/**
 * Mesure de la prédiction : sert le client buildé avec le vrai serveur, ajoute des bots autour,
 * ouvre un navigateur qui court dans les quatre directions en sautant, et relève les corrections
 * de prédiction (écart entre ce que le client avait prédit et ce que le serveur a décidé).
 * Une hausse nette après un changement de netcode ou de physique = régression.
 *
 *   pnpm build && pnpm bench:prediction
 *   CHROMIUM_PATH=/chemin/vers/chromium BENCH_BOTS=3 pnpm bench:prediction
 */
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { Client as SdkClient, type Room } from "@colyseus/sdk";
import { chromium } from "playwright";
import { startGloubi } from "../packages/server/src/app.js";
import { ROOT } from "../packages/server/src/loader.js";

const BOTS = Number(process.env.BENCH_BOTS ?? 3);
if (!existsSync(join(ROOT, "packages/client/dist/index.html"))) {
  console.error("[bench:prediction] client non buildé : lance d'abord `pnpm build`.");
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

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
// `?net` : le cœur mesure alors les corrections (gloubi.net.stats()).
await page.goto(`http://localhost:${port}/?net`);
await page.waitForFunction("'gloubi' in globalThis", null, { timeout: 60_000 });
// Le rendu logiciel du navigateur sans écran est trop lent (quelques images par seconde) : on ne
// garde que le JavaScript (réseau, prédiction, plugins), comme sur une vraie machine.
await page.evaluate("gloubi.scene.render = () => {}");
await page.waitForTimeout(8000); // Havok, modèles, objets qui retombent et s'endorment
await page.evaluate(`(() => {
  globalThis.__corrections = [];
  setInterval(() => {
    const p = gloubi.net.stats().predictions[0];
    if (p) globalThis.__corrections.push([p.position, p.first]);
  }, 50);
})()`);
await page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()");
for (const [key, ms] of [["z", 1500], ["d", 800], ["s", 1200], ["q", 800]] as const) {
  await page.keyboard.down(key);
  for (let t = 0; t < ms; t += 400) {
    await page.keyboard.press(" ");
    await page.waitForTimeout(400);
  }
  await page.keyboard.up(key);
}
await page.waitForTimeout(1000);
const c = (await page.evaluate("globalThis.__corrections")) as Array<[number, number]>;

const stats = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  const at = (p: number) => ((v[Math.floor(p * (v.length - 1))] ?? 0) * 1000).toFixed(1);
  return `médiane ${at(0.5)} mm, p95 ${at(0.95)} mm, max ${at(1)} mm`;
};
console.log(`\n=== bench prédiction : ${BOTS} bots autour, ${c.length} mesures ===`);
console.log(`tête du joueur : ${stats(c.map((x) => x[1]))}`);
console.log(`tout le pantin : ${stats(c.map((x) => x[0]))}`);
if (errors.length) console.log(`erreurs de page : ${errors.slice(0, 5).join(" | ")}`);

await browser.close();
for (const b of bots) await b.leave().catch(() => {});
await gloubi.stop();
process.exit(0);
