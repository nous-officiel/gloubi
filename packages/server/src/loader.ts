import type { Router } from "express";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describeError, type LoadReport, type PluginEntry, type PluginManifest } from "@gloubi/shared";
import type { ServerContext } from "./context.js";
import type { Runtime } from "./runtime.js";

export const ROOT = resolve(import.meta.dirname, "../../..");
export const PLUGINS_DIR = join(ROOT, "plugins");

export async function readConfig(): Promise<{ disabled: string[] }> {
  try {
    const raw = JSON.parse(await readFile(join(ROOT, "plugins.config.json"), "utf8"));
    return { disabled: Array.isArray(raw?.disabled) ? raw.disabled.map(String) : [] };
  } catch (err) {
    console.error(`[gloubi] plugins.config.json illisible, ignoré : ${describeError(err)}`);
    return { disabled: [] };
  }
}

/** Lit plugins/<nom>/plugin.json et importe server.ts. Ne lève jamais d'exception. */
export async function discoverPlugins(): Promise<PluginEntry<ServerContext>[]> {
  const dirs = (await readdir(PLUGINS_DIR, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  const entries: PluginEntry<ServerContext>[] = [];
  for (const dir of dirs.sort()) {
    const manifestPath = join(PLUGINS_DIR, dir, "plugin.json");
    if (!existsSync(manifestPath)) continue;
    let manifest: PluginManifest;
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    } catch (err) {
      entries.push({ manifest: { name: dir }, error: `plugin.json illisible : ${describeError(err)}` });
      continue;
    }
    if (manifest?.name !== dir) {
      entries.push({
        manifest: { name: dir },
        error: `plugin.json : "name" doit valoir "${dir}" (le nom du dossier), reçu ${JSON.stringify(manifest?.name)}`,
      });
      continue;
    }
    const serverFile = join(PLUGINS_DIR, dir, "server.ts");
    if (!existsSync(serverFile)) {
      entries.push({ manifest });
      continue;
    }
    try {
      const mod = await import(pathToFileURL(serverFile).href);
      entries.push({ manifest, setup: mod.default });
    } catch (err) {
      entries.push({ manifest, error: `import de server.ts impossible : ${describeError(err)}` });
    }
  }
  return entries;
}

export async function loadPlugins(rt: Runtime, api: Router): Promise<LoadReport> {
  const [entries, config] = await Promise.all([discoverPlugins(), readConfig()]);
  const { host, world } = rt;
  rt.knownPlugins = new Set(entries.map((e) => e.manifest.name));
  return host.load(
    entries,
    (base): ServerContext => {
      const name = base.name;
      return {
        ...base,
        defineComponent(component, spec, options) {
          world.define(name, component, spec as never, options);
          return world.store(component);
        },
        component(component) {
          return world.has(component) ? world.store(component) : undefined;
        },
        defineInput(input, spec) {
          rt.inputs.define(name, input, spec as never);
        },
        input(input, player) {
          return rt.inputs.get(input, player) as never;
        },
        world: {
          create: () => world.create(),
          destroy: (id) => world.destroy(id),
          exists: (id) => world.exists(id),
          query: (...c) => world.query(...c),
        },
        onMessage(type: string, a: unknown, b?: unknown) {
          const [schema, handler] = b === undefined ? [undefined, a] : [a, b];
          return rt.registerMessage(name, type, { schema: schema as never, handler: handler as never });
        },
        onPost(handler) {
          if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error("Nom de route invalide");
          const post = host.guard(name, "onPost", (body: unknown, reply: (value: unknown) => void) => {
            reply(handler(body));
          });
          api.post("/" + name, (req, res) => {
            if (!host.isActive(name)) return void res.sendStatus(404);
            let result: unknown;
            post(req.body, value => { result = value; });
            res.setHeader("Cache-Control", "no-store");
            if (result === undefined) res.sendStatus(403);
            else res.json(result);
          });
        },
        broadcast(type, payload, options) {
          if (!host.isActive(name) || !rt.room) return;
          const except = options?.except ? rt.clientOf(options.except) : undefined;
          rt.room.broadcast(`${name}:${type}`, payload, except ? { except } : {});
        },
        sendTo(player, type, payload) {
          if (!host.isActive(name)) return;
          rt.clientOf(player)?.send(`${name}:${type}`, payload);
        },
        store: rt.db.storeFor(name),
        compte: (player) => rt.compteDe.get(player),
      };
    },
    { disabled: config.disabled },
  );
}

export function printReport(report: LoadReport): void {
  console.log(`[gloubi] plugins chargés (${report.loaded.length}) : ${report.loaded.join(", ") || "aucun"}`);
  for (const d of report.disabled) console.log(`[gloubi] plugin désactivé : ${d.name} -> ${d.reason}`);
}
