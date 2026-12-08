/**
 * Cœur client : scène Babylon, connexion Colyseus, chargement des plugins.
 * AUCUNE règle de jeu ici.
 */
import { ArcRotateCamera, Color3, Engine, HemisphericLight, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { PluginHost, type PluginEntry, type PluginManifest } from "@gloubi/shared";
import type { GameState, Player } from "@gloubi/shared/state";
import { Client, getStateCallbacks } from "colyseus.js";
import pluginsConfig from "../../../plugins.config.json";
import type { ClientContext } from "./context.js";
import { createHud } from "./hud.js";

type PlayerFn = (player: Player, id: string) => void | Promise<void>;
type ClientSetup = (ctx: ClientContext) => unknown;

// ---------- Scène ----------
const canvas = document.getElementById("game") as HTMLCanvasElement;
const engine = new Engine(canvas, true);
const scene = new Scene(engine);
const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3, 20, Vector3.Zero(), scene);
camera.attachControl(canvas, true);
// Les flèches servent au jeu, pas à faire tourner la caméra.
camera.inputs.removeByType("ArcRotateCameraKeyboardMoveInput");
new HemisphericLight("light", new Vector3(0.3, 1, 0.2), scene);
const ground = MeshBuilder.CreateGround("ground", { width: 40, height: 40 }, scene);
const groundMat = new StandardMaterial("groundMat", scene);
groundMat.diffuseColor = new Color3(0.25, 0.3, 0.25);
ground.material = groundMat;
window.addEventListener("resize", () => engine.resize());

// ---------- Découverte des plugins ----------
// Eager : tous les client.ts sont évalués au démarrage du bundle.
const manifests = import.meta.glob<PluginManifest>("../../../plugins/*/plugin.json", { eager: true, import: "default" });
const clientModules = import.meta.glob<ClientSetup>("../../../plugins/*/client.ts", { eager: true, import: "default" });
const dirOf = (path: string) => path.split("/").at(-2)!;

const entries: PluginEntry<ClientContext>[] = [];
const clientByDir = new Map(Object.entries(clientModules).map(([p, setup]) => [dirOf(p), setup]));
for (const [path, manifest] of Object.entries(manifests)) {
  const dir = dirOf(path);
  if (manifest?.name !== dir) {
    entries.push({ manifest: { name: dir }, error: `plugin.json : "name" doit valoir "${dir}" (le nom du dossier)` });
    continue;
  }
  entries.push({ manifest, setup: clientByDir.get(dir) });
}

// ---------- Pseudo ----------
function pseudo(): string {
  const key = "gloubi:name";
  let name = localStorage.getItem(key);
  if (!name) {
    const a = ["Gloubi", "Boulga", "Zorg", "Pixel", "Bidule", "Truc", "Patate", "Moustache"];
    name = `${a[Math.floor(Math.random() * a.length)]}${Math.floor(Math.random() * 1000)}`;
    localStorage.setItem(key, name);
  }
  return name;
}

// ---------- Démarrage ----------
const host = new PluginHost();
let loaded: string[] = [];
const name = pseudo();
const hud = createHud(host, () => loaded, `gloubi — ${name}`);
// Dernier filet : une erreur hors des callbacks protégés ne doit rien casser de plus.
window.addEventListener("unhandledrejection", (e) => console.error("[gloubi] promesse rejetée non gérée :", e.reason));

async function start() {
  const client = new Client(`ws://${location.hostname}:2567`);
  const room = await client.joinOrCreate<GameState>("game", { name });

  const frameFns = new Set<(dt: number) => void | Promise<void>>();
  const addFns = new Set<PlayerFn>();
  const removeFns = new Set<PlayerFn>();
  let subscribed = false;

  const register = <F>(set: Set<F>, plugin: string, fn: F) => {
    set.add(fn);
    const off = () => void set.delete(fn);
    host.addCleanup(plugin, off);
    return off;
  };

  const report = await host.load(
    entries,
    (base): ClientContext => ({
      ...base,
      scene,
      canvas,
      room,
      selfId: room.sessionId,
      onFrame: (fn) => register(frameFns, base.name, host.guard(base.name, "onFrame", fn)),
      players: {
        onAdd: (fn) => {
          const g = host.guard(base.name, "players.onAdd", fn);
          // Si on s'abonne après coup, on rejoue les joueurs déjà là.
          if (subscribed) room.state.players.forEach((p, id) => void g(p, id));
          return register(addFns, base.name, g);
        },
        onRemove: (fn) => register(removeFns, base.name, host.guard(base.name, "players.onRemove", fn)),
      },
      send: (type, payload, opts) => {
        if (!host.isActive(base.name)) return;
        // TODO(WebTransport): si opts?.reliability === "unreliable", utiliser
        // room.sendUnreliable(type, payload). En WebSocket, colyseus.js 0.16
        // JETTE ces messages avec un warning, donc on envoie tout en fiable.
        void opts;
        room.send(type, payload);
      },
    }),
    { disabled: pluginsConfig.disabled },
  );
  loaded = report.loaded;
  hud.render();
  console.log("[gloubi] plugins chargés :", report.loaded, "désactivés :", report.disabled);

  // Abonnement APRÈS le chargement : les plugins voient aussi les joueurs déjà présents.
  const $ = getStateCallbacks(room);
  $(room.state).players.onAdd((player, id) => {
    for (const fn of addFns) void fn(player, id);
  });
  $(room.state).players.onRemove((player, id) => {
    for (const fn of removeFns) void fn(player, id);
  });
  subscribed = true;

  room.onLeave((code) => hud.setError(`déconnecté du serveur (code ${code})`));

  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime();
    for (const fn of frameFns) void fn(dt);
    scene.render();
  });
}

start().catch((err) => {
  console.error(err);
  hud.setError(`connexion impossible à ws://${location.hostname}:2567 : ${err?.message ?? err}`);
  engine.runRenderLoop(() => scene.render());
});
