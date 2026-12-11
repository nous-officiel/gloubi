/**
 * Banc de mesure réseau et serveur : démarre le vrai serveur (base en mémoire), fait jouer des
 * bots qui se déplacent et sautent, puis affiche :
 *   - le débit descendant par joueur (octets/s, patchs/s, taille moyenne d'un patch) ;
 *   - ce qui remplit les patchs, par composant (champs modifiés par seconde) ;
 *   - le temps serveur par pas : chaque plugin sur "tick", et l'encodage des patchs.
 *
 *   pnpm bench:net                       # 6 bots, 10 s
 *   BENCH_BOTS=12 BENCH_SECONDS=20 pnpm bench:net
 *   BENCH_SPREAD=0 : tous les bots restent groupés (sinon ils s'éparpillent d'abord)
 */
import { createServer } from "node:net";
import { Client as SdkClient, type Room } from "@colyseus/sdk";
import { $changes } from "@colyseus/schema";
import { startGloubi } from "./app.js";
import { TICK_RATE, WorldRoom } from "./room.js";

const BOTS = Number(process.env.BENCH_BOTS ?? 6);
const SECONDS = Number(process.env.BENCH_SECONDS ?? 10);
const WARMUP = Number(process.env.BENCH_WARMUP ?? 8); // s : arrivée des joueurs, objets qui retombent et se posent

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const port = await freePort();
const gloubi = await startGloubi({ port, dbPath: ":memory:", serveClient: false, version: "bench" });
const rt = gloubi.runtime;
let measuring = false;

// --- Temps par plugin sur "tick" ---
const tickTime = new Map<string, number>();
const listeners = (rt.host as unknown as { listeners: Map<string, Array<{ plugin: string; fn: (d: unknown) => void }>> }).listeners;
for (const l of listeners.get("tick") ?? []) {
  const fn = l.fn;
  l.fn = (d) => {
    const t0 = performance.now();
    fn(d);
    if (measuring) tickTime.set(l.plugin, (tickTime.get(l.plugin) ?? 0) + performance.now() - t0);
  };
}

// --- Encodage + envoi des patchs, octets par client, champs modifiés par composant ---
const room = rt.room as WorldRoom;
let patchMs = 0;
let ticks = 0;
const fieldsByComponent = new Map<string, number>();
const refsByComponent = new Map<string, number>();
const broadcast = room.broadcastPatch.bind(room);
room.broadcastPatch = () => {
  if (measuring) {
    ticks++;
    const root = (room.state as unknown as Record<symbol, { root: { changes: { next?: Node } } }>)[$changes]!.root!;
    type Node = { changeTree?: { ref: object; forEach(cb: (i: number, op: number) => void): void }; next?: Node };
    for (let n = root.changes.next; n; n = n.next) {
      const tree = n.changeTree;
      if (!tree) continue;
      const name = tree.ref.constructor.name.replace(/^C_/, "");
      let c = 0;
      tree.forEach((i, op) => {
        if (i >= 0 && op) c++;
      });
      fieldsByComponent.set(name, (fieldsByComponent.get(name) ?? 0) + c);
      if (name === "transform" && process.env.BENCH_DETAIL) {
        const id = transformIds().get(tree.ref) ?? "?";
        const kind = kindOf(id);
        transformKinds.set(kind, (transformKinds.get(kind) ?? 0) + 1);
      }
      refsByComponent.set(name, (refsByComponent.get(name) ?? 0) + 1);
    }
  }
  const t0 = performance.now();
  const r = broadcast();
  if (measuring) patchMs += performance.now() - t0;
  return r;
};
const transformKinds = new Map<string, number>();
let idCache: Map<object, string> | undefined;
let idCacheTick = -1;
function transformIds() {
  if (!idCache || idCacheTick !== ticks) {
    idCache = new Map([...rt.world.store<object>("transform").entries()].map(([id, t]) => [t, id]));
    idCacheTick = ticks;
  }
  return idCache;
}
function kindOf(id: string): string {
  const defs = rt.world.definitions().map((d) => d.name).filter((n) => !["transform", "body", "shape", "joint", "motion", "modele"].includes(n));
  const has = defs.filter((n) => rt.world.store(n).has(id));
  const b = rt.world.store<{ mass: number; kinematic: boolean }>("body").get(id);
  return `${has.join("+") || "-"} [${b ? (b.mass > 0 ? "dyn" : b.kinematic ? "kin" : "stat") : "nobody"}]`;
}
const sent = new Map<string, { bytes: number; frames: number }>();
const onJoin = room.onJoin.bind(room);
room.onJoin = (client, options) => {
  const raw = client.raw.bind(client);
  const s = { bytes: 0, frames: 0 };
  sent.set(client.sessionId, s);
  client.raw = (data, opts) => {
    if (measuring) {
      s.bytes += data.byteLength;
      s.frames++;
    }
    return raw(data, opts);
  };
  return onJoin(client, options);
};

// --- Bots qui jouent ---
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
}, 1000 / TICK_RATE);

await sleep(WARMUP * 1000);
const cpu0 = process.cpuUsage();
measuring = true;
const t0 = performance.now();
await sleep(SECONDS * 1000);
measuring = false;
const elapsed = (performance.now() - t0) / 1000;
const cpu = process.cpuUsage(cpu0);
clearInterval(loop);

// --- Rapport ---
const per = [...sent.values()];
const bytes = per.reduce((a, s) => a + s.bytes, 0) / per.length / elapsed;
const frames = per.reduce((a, s) => a + s.frames, 0) / per.length / elapsed;
const entities = rt.world.query().length;
console.log(`\n=== bench réseau : ${BOTS} bots, ${elapsed.toFixed(1)} s, ${entities} entités, ${ticks} pas ===`);
console.log(`descendant par joueur : ${(bytes / 1024).toFixed(1)} Ko/s, ${frames.toFixed(1)} trames/s, ${(bytes / frames).toFixed(0)} o/trame`);
console.log(`descendant total serveur : ${((bytes * per.length) / 1024).toFixed(1)} Ko/s`);
console.log(`CPU serveur : ${(((cpu.user + cpu.system) / 1000 / (elapsed * 1000)) * 100).toFixed(0)} % d'un cœur (bots compris)`);
console.log(`\ntemps serveur par pas (budget ${(1000 / TICK_RATE).toFixed(1)} ms) :`);
const rows = [...tickTime].map(([p, ms]) => [p, ms / ticks] as const).sort((a, b) => b[1] - a[1]);
for (const [p, ms] of rows.slice(0, 10)) console.log(`  ${p.padEnd(24)} ${ms.toFixed(3)} ms`);
console.log(`  ${"(encodage + envoi patchs)".padEnd(24)} ${(patchMs / ticks).toFixed(3)} ms`);
console.log(`  ${"TOTAL".padEnd(24)} ${(rows.reduce((a, [, ms]) => a + ms, 0) + patchMs / ticks).toFixed(3)} ms`);
console.log(`\nchamps modifiés par seconde, par composant (objets touchés/s) :`);
const comp = [...fieldsByComponent].sort((a, b) => b[1] - a[1]);
for (const [name, n] of comp.slice(0, 12)) console.log(`  ${name.padEnd(24)} ${(n / elapsed).toFixed(0).padStart(6)} champs/s  ${((refsByComponent.get(name) ?? 0) / elapsed).toFixed(0).padStart(5)} objets/s`);

const PT = (globalThis as { __pt?: Record<string, number> }).__pt;
if (PT) for (const [k, v] of Object.entries(PT)) console.log(`  physics ${k}: ${(v / ticks).toFixed(3)} ms (warmup inclus)`);
console.log(`corps : ${rt.world.store('body').size}, articulations : ${rt.world.store('joint').size}`);
if (process.env.BENCH_DETAIL) {
  console.log(`\ntransforms modifiés par seconde, par sorte d'entité :`);
  for (const [k, n] of [...transformKinds].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${(n / elapsed).toFixed(0).padStart(6)}/s  ${k}`);
}
if (process.env.BENCH_JSON) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(process.env.BENCH_JSON, JSON.stringify({ bots: BOTS, entities, bytesPerPlayer: bytes, framesPerPlayer: frames, tick: Object.fromEntries(rows), patchMs: patchMs / ticks, fields: Object.fromEntries(comp) }, null, 2));
}
for (const b of bots) await b.leave().catch(() => {});
await gloubi.stop();
process.exit(0);
