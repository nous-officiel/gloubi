/** Après pnpm build, lancer pnpm smoke:mobile. */
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { chromium, type Browser } from "playwright";
import { startGloubi } from "../../packages/server/src/app.js";
import { readConfig } from "../../packages/server/src/loader.js";

const port = await new Promise<number>(resolve => {
  const s = createServer().listen(0, () => {
    const p = (s.address() as { port: number }).port;
    s.close(() => resolve(p));
  });
});
const url = "http://127.0.0.1:" + port;
const post = (body: unknown, plugin = "gloubios") => fetch(url + "/api/plugins/" + plugin, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const jeu = await startGloubi({ port, dbPath: ":memory:", serveClient: true, version: "test" });
// Le repli par configuration doit aussi pouvoir passer la CI.
const joueurs: Room[] = [];
let browser: Browser | undefined;
try {
  assert(!jeu.report.loaded.includes("gloubinder"));
  assert.equal((await post({}, "gloubinder")).status, 404);
  if ((await readConfig()).disabled.includes("gloubios")) {
    assert(!jeu.report.loaded.includes("gloubios"));
    assert.equal((await post({})).status, 404);
    console.log("GloubiOS désactivé, route mobile indisponible.");
  } else {
    assert(jeu.report.loaded.includes("gloubios"));
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    await verifierMobile(browser);
  }
} finally {
  await browser?.close();
  await jeu.stop();
}

async function verifierMobile(browser: Browser) {
  const erreurs: string[] = [];
  const refus = await post({});
  assert.equal(refus.status, 403);
  assert.equal(refus.headers.get("cache-control"), "no-store");
  const musique: string[] = [];
  const temoins = new Map<string, Set<string>>();
  const prive = new Map<string, number>();
  for (let i = 0; i < 8; i++) {
    const room = await new Client(url).joinOrCreate("world", { name: "Cupidon" + i });
    joueurs.push(room);
    const id = room.sessionId;
    temoins.set(id, new Set());
    room.onMessage("*", () => {});
    room.onMessage("gloubios:note", (n: { id: string; note: number; instrument: number }) => {
      musique.push([id, n.id, n.note, n.instrument].join("/"));
    });
    room.onMessage("gloubios:rencard", (r: { id: string }) => {
      const vus = temoins.get(id)!;
      assert(!vus.has(r.id), "rendez-vous dupliqué");
      vus.add(r.id);
    });
    room.onMessage("gloubios:chute", () => prive.set(id, (prive.get(id) ?? 0) + 1));
  }
  const qr = (room: Room) => new Promise<string>((resolve, reject) => {
    const delai = setTimeout(() => reject(new Error("QR absent")), 5000);
    room.onMessage("gloubios:qr", ({ secret }: { secret: string }) => {
      clearTimeout(delai);
      resolve(secret);
    });
    room.send("gloubios:ouvrir", {});
  });
  const telephone = await browser.newPage({ viewport: { width: 375, height: 720 }, isMobile: true, hasTouch: true });
  telephone.on("pageerror", e => erreurs.push(e.message));
  const code = await qr(joueurs[0]!);
  await telephone.goto(url + "/gloubios.html#" + code.slice(0, 12));
  async function verifierAccueil() {
    await telephone.locator(".grille").waitFor();
    assert.equal(await telephone.locator(".grille button").count(), 6);
    assert.equal(await telephone.title(), "GloubiOS");
    assert.equal(await telephone.locator(".portrait").count(), 0);
  }
  await verifierAccueil();
  assert.equal(new URL(telephone.url()).hash, "", "Le code doit disparaître de l’URL");
  assert.equal((await post({ action: "lier", secret: code.slice(0, 12) })).status, 403);
  assert.equal(jeu.runtime.compteDe.size, joueurs.length);
  await telephone.getByLabel("Récentes").tap();
  await telephone.getByText(/Aucune appli récente/).waitFor();
  await telephone.getByLabel("Accueil", { exact: true }).tap();
  await telephone.getByLabel("Notifications").tap();
  await telephone.getByText("Notifications", { exact: true }).waitFor();
  await telephone.getByLabel("Retour").tap();
  await telephone.getByRole("button", { name: /GlouP/ }).tap();
  assert.equal(await telephone.locator(".photo").count(), 4);
  await telephone.locator(".photo").first().tap();
  await telephone.getByText(/Boulangerie du/).waitFor();
  await telephone.getByLabel("Accueil").tap();
  await telephone.getByText("Calcul", { exact: false }).tap();
  for (const touche of ["5", "0", "+", "5", "0", "="]) await telephone.getByRole("button", {name:touche, exact:true}).tap();
  assert.equal(await telephone.locator("output").textContent(), "72");
  await telephone.getByLabel("Accueil").tap();
  await telephone.getByRole("button", { name: /Gloubinder/ }).tap();
  await telephone.getByText("Ghislaine, 42").waitFor();
  assert.equal((await post({ secret: code, action: "lier" })).status, 403);
  const cdp = await telephone.context().newCDPSession(telephone);
  for (const [type, x] of [["touchStart", 70], ["touchMove", 240], ["touchEnd", 0]] as const) {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x ? [{ x, y: 200 }] : [] });
  }
  await telephone.getByText("Un dessert").waitFor();
  await telephone.reload();
  await verifierAccueil();
  await telephone.getByRole("button", { name: /Gloubinder/ }).tap();
  await pause(250);
  await telephone.getByText("Un dessert").tap();
  await telephone.getByText(/part fiscale/).waitFor();
  await pause(300);
  assert.deepEqual([...prive.keys()], [joueurs[0]!.sessionId]);
  await telephone.getByText("Accueil GloubiOS").tap();
  await telephone.getByRole("button", { name: /Réglages/ }).tap();
  await telephone.getByText("Déconnecter").tap();
  await telephone.getByText("Téléphone déconnecté.").waitFor();

  // Une redirection de connexion peut faire perdre le fragment du QR.
  const second = await qr(joueurs[0]!);
  await telephone.goto(url + "/gloubios.html");
  await telephone.locator("#code").fill(second.slice(0, 12).toUpperCase().match(/.{4}/g)!.join(" "));
  await telephone.getByText("Me connecter").tap();
  await verifierAccueil();
  await telephone.getByRole("button", { name: /Store/ }).tap();
  await telephone.setViewportSize({ width: 320, height: 640 });
  assert(await telephone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const nom of ["GloubiFlan", "GloubiPif", "GloubiZik"]) {
    await telephone.getByLabel("Installer " + nom).tap();
    await telephone.getByLabel("Ouvrir " + nom).waitFor();
  }
  await telephone.getByLabel("Ouvrir GloubiFlan").tap();
  await telephone.getByText("Lancer la cuisson").tap();
  await telephone.getByText("Démouler", { exact: true }).tap();
  await telephone.getByText("Recuire un flan").waitFor();
  await telephone.reload();
  await telephone.locator(".grille").waitFor();
  assert.equal(await telephone.locator(".grille button").count(), 9);
  await telephone.getByRole("button", { name: /GloubiZik/ }).tap();
  assert.equal(await telephone.locator(".touches button").count(), 8);
  assert(await telephone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const [i, nom] of ["Gloubiano", "Gloubipette", "Gloubifion", "Gloubipoule"].entries()) {
    await telephone.getByRole("button", { name: new RegExp(nom) }).tap();
    await telephone.locator(".touches button").nth(i).tap();
    await pause(180);
  }
  await pause(300);
  for (const room of joueurs.slice(0, 2)) {
    for (let i = 0; i < 4; i++) {
      const cle = [room.sessionId, joueurs[0]!.sessionId, i, i].join("/");
      assert.equal(musique.filter(v => v === cle).length, 1);
    }
  }
  await telephone.getByLabel("Accueil").tap();
  await telephone.getByRole("button", { name: /GloubiPif/ }).tap();
  await telephone.getByLabel("Note de tête").selectOption("Surimi");
  await telephone.getByLabel("Note de fond").selectOption("Siège de bus");
  await telephone.getByText("Vaporiser").tap();
  await telephone.getByText(/Thon de transport/).waitFor();
  await telephone.getByLabel("Accueil").tap();

  await telephone.getByRole("button", { name: /Gloubinder/ }).tap();
  await telephone.getByText("Ghislaine, 42").waitFor();
  assert.equal((await post({ secret: second, action: "lier" })).status, 403);

  const secrets = await Promise.all(joueurs.slice(1).map(async room => {
    const secret = await qr(room);
    const scans = await Promise.all(Array.from({ length: 6 }, () => post({ secret, action: "lier" })));
    assert.equal(scans.filter(r => r.ok).length, 1);
    const mobile = (await scans.find(r => r.ok)!.json()).secret;
    assert((await post({ secret: mobile, action: "aimer", tour: 0 })).ok);
    return mobile;
  }));
  await pause(250);
  await Promise.all(secrets.flatMap(secret => Array.from({ length: 10 }, () =>
    post({ secret, action: "repondre", tour: 1, choix: 1 }))));
  await pause(500);
  assert.equal(jeu.runtime.compteDe.size, joueurs.length);
  for (const j of joueurs) {
    assert.equal(temoins.get(j.sessionId)!.size, joueurs.length);
    assert.equal(prive.get(j.sessionId), 1);
  }
  await Promise.all(joueurs.map(j => j.leave()));
  await pause(300);
  for (const secret of secrets) assert.equal((await post({ secret, action: "etat" })).status, 403);
  assert.deepEqual(erreurs, []);
  assert.equal(jeu.runtime.crashes.size, 0);
  console.log("GloubiOS OK — 8 joueurs, QR, reprise, Store, musique, rencontres et révocation.");
}
