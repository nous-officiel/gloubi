/**
 * Cœur client : moteur Babylon, connexion au monde, chargement des plugins.
 * AUCUNE règle de jeu ici, et rien à afficher à part une caméra et une lumière.
 */
import { type AbstractEngine, ArcRotateCamera, Engine, HemisphericLight, Scene, Vector3, WebGPUEngine } from "@babylonjs/core";
import { Callbacks, Client, type Room } from "@colyseus/sdk";
import {
  CONFIG_DISABLED_REASON,
  CRASH_REPORT_MESSAGE,
  CRASHES_MESSAGE,
  type Crash,
  describeError,
  PluginHost,
  type PluginEntry,
  type PluginManifest,
} from "@gloubi/shared";
import pluginsConfig from "../../../plugins.config.json";
import type { ClientContext, ComponentView } from "./context.js";
import { createCrashBanner, createHud } from "./hud.js";
import { Netcode } from "./netcode.js";

type ClientSetup = (ctx: ClientContext) => unknown;
type AnyFn = (...args: never[]) => unknown;

// En dev, Vite (5173) et le serveur (2567) sont séparés ; en prod, tout est sur le même port.
const SERVER_URL = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:2567` : location.origin;

const NET_DEBUG = new URLSearchParams(location.search).has("net");
const host = new PluginHost();
let loaded: string[] = [];
const hud = createHud(host, () => loaded);
const crashBanner = createCrashBanner();
host.onDisable = () => hud.render();
window.addEventListener("unhandledrejection", (e) => console.error("[gloubi] promesse rejetée non gérée :", e.reason));

// ---------- Découverte des plugins ----------
// Chaque client.ts est importé séparément : s'il plante dès l'import (ou a une
// erreur de syntaxe), seul ce plugin est désactivé.
const manifests = import.meta.glob<PluginManifest>("../../../plugins/*/plugin.json", { eager: true, import: "default" });
const clientLoaders = import.meta.glob<ClientSetup>("../../../plugins/*/client.ts", { import: "default" });
const dirOf = (path: string) => path.split("/").at(-2)!;

async function discover(): Promise<PluginEntry<ClientContext>[]> {
  const loaders = new Map(Object.entries(clientLoaders).map(([p, load]) => [dirOf(p), load]));
  return Promise.all(
    Object.entries(manifests).map(async ([path, manifest]): Promise<PluginEntry<ClientContext>> => {
      const dir = dirOf(path);
      if (manifest?.name !== dir) return { manifest: { name: dir }, error: `plugin.json : "name" doit valoir "${dir}"` };
      const load = loaders.get(dir);
      if (!load) return { manifest };
      try {
        return { manifest, setup: await load() };
      } catch (err) {
        const hint = String(err).includes("dynamically imported module") ? " (erreur de syntaxe ? le détail est dans le terminal de pnpm dev)" : "";
        return { manifest, error: `import de client.ts impossible : ${describeError(err)}${hint}` };
      }
    }),
  );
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

// ---------- Reconnexion ----------
// Quand le serveur redémarre (nouveau déploiement), on attend qu'il revienne
// puis on recharge la page : on récupère ainsi aussi le nouveau client.
async function waitForServerThenReload() {
  hud.setStatus("serveur injoignable, nouvelle tentative…");
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      if ((await fetch(`${SERVER_URL}/version`, { cache: "no-store" })).ok) return location.reload();
    } catch {
      // toujours pas là
    }
  }
}

/**
 * WebGL par défaut (le plus robuste). `?webgpu` dans l'URL essaie WebGPU, avec
 * repli sur WebGL si la machine ne suit pas.
 */
async function createEngine(): Promise<{ engine: AbstractEngine; canvas: HTMLCanvasElement }> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  if (new URLSearchParams(location.search).has("webgpu")) {
    try {
      if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true });
        await engine.initAsync();
        return { engine, canvas };
      }
    } catch (err) {
      console.warn("[gloubi] WebGPU indisponible, repli sur WebGL :", err);
    }
    // Un canvas qui a servi à WebGPU ne peut plus servir à WebGL : on le remplace.
    const fresh = canvas.cloneNode() as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    return { engine: new Engine(fresh, true), canvas: fresh };
  }
  return { engine: new Engine(canvas, true), canvas };
}

async function start() {
  const { engine, canvas } = await createEngine();
  const scene = new Scene(engine);
  const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3, 18, Vector3.Zero(), scene);
  camera.attachControl(canvas, true);
  camera.inputs.removeByType("ArcRotateCameraKeyboardMoveInput"); // le clavier est pour le jeu
  camera.lowerRadiusLimit = 3;
  camera.upperRadiusLimit = 80;
  new HemisphericLight("light", new Vector3(0.3, 1, 0.2), scene);
  window.addEventListener("resize", () => engine.resize());

  // `?net` dans l'URL : panneau réseau de Colyseus (prédiction, latence simulée…), chargé à la demande.
  // Il active aussi la mesure des corrections (gloubi.net.stats()).
  if (NET_DEBUG) await import("@colyseus/sdk/debug").catch((err) => console.warn("[gloubi] panneau réseau indisponible :", err));
  const name = pseudo();
  const [entries, version, room] = await Promise.all([
    discover(),
    fetch(`${SERVER_URL}/version`)
      .then((r) => r.json() as Promise<{ version: string }>)
      .then((v) => v.version)
      .catch(() => "?"),
    new Client(SERVER_URL).joinOrCreate("world", { name }) as Promise<Room>,
  ]);
  const title = (n: string) => `gloubi ${version} — ${n} (${engine.isWebGPU ? "WebGPU" : "WebGL"})`;
  let shownName = name;
  hud.setTitle(title(name));
  room.onLeave(() => void waitForServerThenReload());
  // Les messages d'un plugin sans client.ts (ou désactivé) ne doivent pas polluer la console.
  room.onMessage("*", () => {});
  // Pannes de plugins, chez n'importe qui : bandeau rouge pour tout le monde.
  room.onMessage(CRASHES_MESSAGE, (list: Crash[]) => crashBanner.add(list));
  host.onDisable = (plugin, reason) => {
    hud.render();
    if (!reason.includes(CONFIG_DISABLED_REASON)) room.send(CRASH_REPORT_MESSAGE, { plugin, reason });
  };

  const callbacks = Callbacks.get(room);
  const state = room.state as Record<string, Map<string, unknown> | undefined>;
  const frameFns = new Set<(dt: number) => void>();
  const net = new Netcode(room, state, host);
  const netView = {
    get rtt() {
      return net.rtt();
    },
    get predicting() {
      return net.predicting;
    },
  };

  const componentView = (plugin: string, name: string): ComponentView<never> => ({
    get: (id) => state[name]?.get(id) as never,
    entries: () => (state[name]?.entries() ?? new Map().entries()) as IterableIterator<[string, never]>,
    // Le premier état arrive souvent APRÈS le chargement des plugins (surtout quand leur code est
    // en cache) : la collection n'existe pas encore. Callbacks attend alors qu'elle apparaisse.
    onAdd: (fn) => {
      const g = host.guard(plugin, `component("${name}").onAdd`, fn as AnyFn);
      return (callbacks.onAdd as AnyFn).call(callbacks, name as never, g as never, true as never) as () => void;
    },
    onRemove: (fn) => {
      const g = host.guard(plugin, `component("${name}").onRemove`, fn as AnyFn);
      return (callbacks.onRemove as AnyFn).call(callbacks, name as never, g as never) as () => void;
    },
  });

  const report = await host.load(
    entries,
    (base): ClientContext => {
      const plugin = base.name;
      const ui = document.createElement("div");
      ui.className = "gloubi-ui";
      ui.dataset.plugin = plugin;
      document.body.appendChild(ui);
      return {
        ...base,
        scene,
        engine,
        canvas,
        camera,
        selfId: room.sessionId,
        ui,
        net: netView,
        component: (name) => componentView(plugin, name) as never,
        input: (name) => net.stage(name) as never,
        predict: (predictor) => net.register(plugin, predictor),
        pose: (entity, out) => net.pose(entity, out),
        onFrame: (fn) => {
          const g = host.guard(plugin, "onFrame", fn);
          frameFns.add(g);
          return () => void frameFns.delete(g);
        },
        onMessage: (type, fn) => {
          const g = host.guard(plugin, `onMessage("${type}")`, fn as AnyFn);
          return room.onMessage(`${plugin}:${type}`, g);
        },
        send: (type, payload, options) => {
          if (!host.isActive(plugin)) return;
          // TODO(WebTransport) : options?.reliability === "unreliable" -> room.sendUnreliable(...).
          // En WebSocket, colyseus JETTE les messages non fiables : on envoie tout en fiable.
          void options;
          room.send(`${plugin}:${type}`, payload);
        },
      };
    },
    { disabled: pluginsConfig.disabled },
  );
  loaded = report.loaded;
  hud.render();
  // Pour déboguer depuis la console du navigateur : gloubi.scene, gloubi.room.state, gloubi.plugins, gloubi.net.stats()…
  Object.assign(globalThis, { gloubi: { scene, engine, room, plugins: host, report, net } });
  console.log("[gloubi] plugins chargés :", report.loaded, "désactivés :", report.disabled);

  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime();
    // D'abord le réseau (recalage, entrées dues, pas prédits), puis les plugins lisent des poses fraîches.
    try {
      net.frame(performance.now());
    } catch (err) {
      console.error("[gloubi] réseau :", err);
    }
    for (const fn of frameFns) fn(dt);
    // Un plugin peut changer le pseudo en jeu (composant `player`) : le titre du HUD suit.
    const current = (state.player?.get(room.sessionId) as { name?: string } | undefined)?.name;
    if (current && current !== shownName) hud.setTitle(title((shownName = current)));
    scene.render();
  });
}

start().catch((err) => {
  console.error(err);
  hud.setStatus(`connexion impossible à ${SERVER_URL} : ${err?.message ?? err}`);
  void waitForServerThenReload();
});
