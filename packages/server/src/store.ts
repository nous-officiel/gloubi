import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Store } from "./context.js";

/**
 * Base SQLite (intégrée à Node) : une table clé/valeur, cloisonnée par plugin.
 * Chemin : variable GLOUBI_DB (":memory:" pour les tests), sinon data/gloubi.sqlite.
 */
export class Database {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS kv (plugin TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin, key))",
    );
  }

  storeFor(plugin: string): Store {
    const get = this.db.prepare("SELECT value FROM kv WHERE plugin = ? AND key = ?");
    const set = this.db.prepare("INSERT INTO kv (plugin, key, value) VALUES (?, ?, ?) ON CONFLICT(plugin, key) DO UPDATE SET value = excluded.value");
    const del = this.db.prepare("DELETE FROM kv WHERE plugin = ? AND key = ?");
    const keys = this.db.prepare("SELECT key FROM kv WHERE plugin = ? AND key LIKE ? ESCAPE '\\' ORDER BY key");
    return {
      get<T>(key: string) {
        const row = get.get(plugin, key) as { value: string } | undefined;
        return row ? (JSON.parse(row.value) as T) : undefined;
      },
      set(key, value) {
        const json = JSON.stringify(value);
        if (json === undefined) throw new TypeError(`store.set("${key}") : valeur non sérialisable en JSON`);
        set.run(plugin, key, json);
      },
      delete(key) {
        del.run(plugin, key);
      },
      keys(prefix = "") {
        const like = prefix.replace(/[\\%_]/g, (c) => `\\${c}`) + "%";
        return (keys.all(plugin, like) as Array<{ key: string }>).map((r) => r.key);
      },
    };
  }

  close(): void {
    this.db.close();
  }
}
