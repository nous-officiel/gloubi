/**
 * Smoke test du client (CI) : sert le client buildé avec le vrai serveur,
 * ouvre deux navigateurs, et échoue si un plugin est désactivé côté client
 * (import, setup, onFrame…) ou si la page ne démarre pas.
 *
 *   pnpm build && pnpm smoke:client
 *   CHROMIUM_PATH=/chemin/vers/chromium pnpm smoke:client   # navigateur déjà installé
 */
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright";
import { startGloubi } from "../packages/server/src/app.js";
import { ROOT } from "../packages/server/src/loader.js";

const SECONDS = Number(process.env.SMOKE_SECONDS ?? 4);
if (!existsSync(join(ROOT, "packages/client/dist/index.html"))) {
  console.error("[smoke:client] client non buildé : lance d'abord `pnpm build`.");
  process.exit(1);
}
const port = await new Promise<number>((resolve) => {
  const s = createServer().listen(0, () => {
    const p = (s.address() as { port: number }).port;
    s.close(() => resolve(p));
  });
});
const gloubi = await startGloubi({ port, dbPath: ":memory:", serveClient: true, version: "smoke" });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const problems: string[] = [];

type Report = { disabled: Array<[string, string]>; loaded: string[]; meshes: number };
const pages = await Promise.all(
  [0, 1].map(async (i) => {
    const page = await browser.newPage();
    page.on("pageerror", (e) => problems.push(`page ${i} : exception non rattrapée : ${e.message}`));
    await page.goto(`http://localhost:${port}/`);
    try {
      await page.waitForFunction(() => "gloubi" in globalThis, null, { timeout: 30_000 });
    } catch {
      problems.push(`page ${i} : le client n'a pas démarré. HUD : ${await page.textContent("#gloubi-hud").catch(() => "?")}`);
    }
    return page;
  }),
);
await new Promise((r) => setTimeout(r, SECONDS * 1000));

for (const [i, page] of pages.entries()) {
  const r = (await page
    .evaluate(() => {
      const g = (globalThis as unknown as { gloubi?: { plugins: { disabled: Map<string, string> }; report: { loaded: string[] }; scene: { meshes: unknown[] } } }).gloubi;
      return g ? { disabled: [...g.plugins.disabled], loaded: g.report.loaded, meshes: g.scene.meshes.length } : null;
    })
    .catch(() => null)) as Report | null;
  if (!r) continue;
  for (const [name, reason] of r.disabled) {
    if (!reason.includes("plugins.config.json")) problems.push(`page ${i} : plugin "${name}" désactivé : ${reason}`);
  }
  if (i === 0) console.log(`[smoke:client] ${r.loaded.length} plugin(s) chargés côté client, ${r.meshes} mesh(es) dans la scène`);
}

await browser.close();
await gloubi.stop();
if (problems.length > 0) {
  console.error(`\n[smoke:client] ÉCHEC :\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log("[smoke:client] OK");
process.exit(0);
