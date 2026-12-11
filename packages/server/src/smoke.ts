/**
 * Smoke test (CI) : démarre le vrai serveur (base en mémoire), connecte des
 * joueurs simulés qui envoient des messages et des entrées (déplacement…) valides
 * ET absurdes à tous les plugins pendant quelques secondes, puis vérifie :
 *   - qu'aucun plugin n'a été désactivé (au chargement ou en cours de jeu) ;
 *   - que chaque joueur voit les autres ;
 *   - que les joueurs partis disparaissent de l'état.
 * Les plugins éteints dans plugins.config.json sont tolérés.
 * (Un message de plus de ~4 Ko fait déconnecter le client par Colyseus : on reste en dessous.)
 *
 *   pnpm smoke                 # 3 bots, 4 s
 *   SMOKE_SECONDS=20 pnpm smoke
 */
import { createServer } from "node:net";
import { Client, type Room } from "@colyseus/sdk";
import { CODE_COMPTE_AILLEURS, CODE_COMPTE_DOUBLON, CONFIG_DISABLED_REASON } from "@gloubi/shared";
import { startGloubi } from "./app.js";

const BOTS = Number(process.env.SMOKE_BOTS ?? 3);
const SECONDS = Number(process.env.SMOKE_SECONDS ?? 4);

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PAYLOADS: unknown[] = [
  undefined, null, 0, -1, 1e9, Number.NaN, "", "x".repeat(1000), true, [], [1, 2],
  {}, { x: 1, z: -1 }, { x: "a", z: {} }, { x: 1e9, z: -1e9, y: 3 }, { text: "salut" }, { text: 42 },
];

const problems: string[] = [];
const port = await freePort();
const gloubi = await startGloubi({ port, dbPath: ":memory:", serveClient: false, version: "smoke" });
const { host } = gloubi.runtime;
const messageTypes = [...gloubi.runtime.messages.keys()];
console.log(`[smoke] ${messageTypes.length} type(s) de message à tester : ${messageTypes.join(", ") || "aucun"}`);

const bots: Room[] = [];
const inputs: { data: Record<string, unknown>; send(): number }[] = [];
const INPUT_VALUES: unknown[] = [0, 1, -1, 0.5, 1e9, -1e9, Number.NaN, Number.POSITIVE_INFINITY, true, false];
for (let i = 0; i < BOTS; i++) {
  const room = await new Client(`http://localhost:${port}`).joinOrCreate("world", { name: `bot${i}` });
  room.onMessage("*", () => {});
  bots.push(room);
  try {
    inputs.push(room.input({ mode: "reliable" }) as never);
  } catch {
    // aucun plugin ne déclare d'entrée
  }
}
const inputFields = inputs[0] ? Object.values((inputs[0].data.constructor as unknown as Record<symbol, Record<string, { name: string }>>)[Symbol.metadata] ?? {}).map((f) => f.name) : [];
console.log(`[smoke] ${inputFields.length} champ(s) d'entrée à tester : ${inputFields.join(", ") || "aucun"}`);

const started = Date.now();
while (Date.now() - started < SECONDS * 1000) {
  for (const input of inputs) {
    // Entrées : n'importe quoi, plusieurs fois par tour (comme un client trop rapide).
    for (let k = 0; k < 2; k++) {
      for (const f of inputFields) {
        try {
          input.data[f] = INPUT_VALUES[Math.floor(Math.random() * INPUT_VALUES.length)];
        } catch {
          // valeur refusée par le schéma : sans intérêt
        }
      }
      try {
        input.send();
      } catch {
        // valeur non encodable : sans intérêt
      }
    }
  }
  for (const bot of bots) {
    for (const type of messageTypes) {
      const payload = PAYLOADS[Math.floor(Math.random() * PAYLOADS.length)];
      try {
        bot.send(type, payload);
      } catch {
        // payload non encodable : sans intérêt
      }
    }
  }
  await sleep(50);
}

const playersSeen = bots.map((b) => (b.state as { player?: Map<string, unknown> }).player?.size ?? 0);
if (playersSeen.some((n) => n !== BOTS)) problems.push(`chaque bot devrait voir ${BOTS} joueurs, vus : ${playersSeen.join(", ")}`);

const observer = bots.pop()!;
for (const b of bots) await b.leave();
await sleep(500);
const left = (observer.state as { player?: Map<string, unknown> }).player?.size ?? -1;
if (left !== 1) problems.push(`après le départ des autres bots, l'observateur devrait voir 1 joueur, il en voit ${left}`);
await observer.leave();

// Comptes : un compte invité ne joue que dans un onglet ; un compte connecté qui entre ailleurs
// fait sortir l'ancien ; le compte suit le jeton d'une connexion à l'autre.
{
  const url = `http://localhost:${port}`;
  const s = (await (await fetch(`${url}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { jeton: string };
  const a = await new Client(url).joinOrCreate("world", { name: "compteA", session: s.jeton });
  a.onMessage("*", () => {});
  const compte = gloubi.runtime.compteDe.get(a.sessionId);
  const refus = await new Client(url).joinOrCreate("world", { session: s.jeton }).then(
    (r) => (void r.leave(), 0),
    (err: { code?: number }) => err.code,
  );
  if (refus !== CODE_COMPTE_DOUBLON) problems.push(`un 2e onglet du même invité devrait être refusé (${CODE_COMPTE_DOUBLON}), reçu ${refus}`);
  gloubi.runtime.comptes.lier("smoke", "sujet", "smoke", compte!);
  const sortie = new Promise<number>((r) => a.onLeave((code) => r(code)));
  const b = await new Client(url).joinOrCreate("world", { session: s.jeton });
  b.onMessage("*", () => {});
  const code = await Promise.race([sortie, sleep(2000).then(() => -1)]);
  if (code !== CODE_COMPTE_AILLEURS) problems.push(`un compte connecté qui entre ailleurs devrait faire sortir l'ancien (${CODE_COMPTE_AILLEURS}), reçu ${code}`);
  if (gloubi.runtime.compteDe.get(b.sessionId) !== compte) problems.push("le compte devrait suivre le jeton de session");
  await b.leave();
}

const broken = [...host.disabled].filter(([, reason]) => !reason.includes(CONFIG_DISABLED_REASON));
for (const [name, reason] of broken) problems.push(`plugin "${name}" désactivé : ${reason}`);

await gloubi.stop();
if (problems.length > 0) {
  console.error(`\n[smoke] ÉCHEC :\n  - ${problems.join("\n  - ")}`);
  process.exit(1);
}
console.log(`[smoke] OK : ${gloubi.report.loaded.length} plugin(s), ${BOTS} bots pendant ${SECONDS} s, aucun plugin désactivé.`);
process.exit(0);
