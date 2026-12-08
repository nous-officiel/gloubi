import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describeError, type LoadReport, type PluginEntry, type PluginManifest } from "@gloubi/shared";
import type { RoomClass, ServerContext } from "./context.js";
import { host } from "./host.js";

export const ROOT = resolve(import.meta.dirname, "../../..");
export const PLUGINS_DIR = join(ROOT, "plugins");

async function readConfig(): Promise<{ disabled: string[] }> {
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
    let manifest: PluginManifest = { name: dir };
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      if (manifest?.name !== dir) {
        entries.push({
          manifest: { name: dir },
          error: `plugin.json : "name" doit valoir "${dir}" (le nom du dossier), reçu ${JSON.stringify(manifest?.name)}`,
        });
        continue;
      }
    } catch (err) {
      entries.push({ manifest: { name: dir }, error: `plugin.json illisible : ${describeError(err)}` });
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

export interface LoadResult {
  report: LoadReport;
  rooms: Array<{ name: string; room: RoomClass; plugin: string }>;
}

export async function loadPlugins(): Promise<LoadResult> {
  const [entries, config] = await Promise.all([discoverPlugins(), readConfig()]);
  const rooms: LoadResult["rooms"] = [];
  const report = await host.load(
    entries,
    (base) => ({
      ...base,
      defineRoom(name, room) {
        rooms.push({ name, room, plugin: base.name });
      },
    }),
    { disabled: config.disabled },
  );
  return { report, rooms: rooms.filter((r) => host.isActive(r.plugin)) };
}

export function printReport(report: LoadReport): void {
  console.log(`[gloubi] plugins chargés (${report.loaded.length}) : ${report.loaded.join(", ") || "aucun"}`);
  for (const d of report.disabled) console.log(`[gloubi] plugin désactivé : ${d.name} -> ${d.reason}`);
}
