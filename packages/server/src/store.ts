import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Store } from "./context.js";

/** Secondes entre deux sauvegardes sur disque (une heure : les arrêts normaux sauvegardent aussi). */
export const SAVE_EVERY_S = 3600;

/** Une valeur en mémoire : le JSON lu ou écrit en base, ou la valeur confiée par le plugin, pas encore sérialisée. */
type Entry = { json: string } | { value: unknown };

/**
 * Base SQLite (intégrée à Node) : une table clé/valeur, cloisonnée par plugin.
 * Chemin : variable GLOUBI_DB (":memory:" pour les tests), sinon data/gloubi.sqlite.
 *
 * Les plugins lisent et écrivent en mémoire : `store.set` ne touche pas au disque.
 * Ce qui a changé part en base d'un bloc toutes les SAVE_EVERY_S secondes, et à l'arrêt
 * du serveur (`close`). Un `set` à chaque tick ne coûte donc rien, même pour une grosse valeur.
 */
export class Database {
  private readonly db: DatabaseSync;
  private readonly data = new Map<string, Map<string, Entry>>();
  /** "plugin\0clé" des valeurs changées ou supprimées depuis la dernière sauvegarde. */
  private readonly dirty = new Map<string, { plugin: string; key: string }>();
  private readonly timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(path: string, saveEverySeconds = SAVE_EVERY_S) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS kv (plugin TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin, key))",
    );
    if (saveEverySeconds > 0) {
      this.timer = setInterval(() => this.flush(), saveEverySeconds * 1000);
      this.timer.unref();
    }
  }

  /** La base elle-même, pour les tables du cœur (comptes). Les plugins passent par `storeFor`. */
  get sql(): DatabaseSync {
    return this.db;
  }

  private entries(plugin: string): Map<string, Entry> {
    let m = this.data.get(plugin);
    if (!m) {
      const rows = this.db.prepare("SELECT key, value FROM kv WHERE plugin = ?").all(plugin) as Array<{ key: string; value: string }>;
      m = new Map(rows.map((r) => [r.key, { json: r.value }]));
      this.data.set(plugin, m);
    }
    return m;
  }

  storeFor(plugin: string): Store {
    const entries = this.entries(plugin);
    const touch = (key: string) => this.dirty.set(`${plugin}\0${key}`, { plugin, key });
    return {
      get<T>(key: string) {
        const e = entries.get(key);
        if (!e) return undefined;
        // Toujours une copie, comme si on relisait la base.
        return JSON.parse("json" in e ? e.json : JSON.stringify(e.value)) as T;
      },
      set(key, value) {
        if (value === undefined || typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
          throw new TypeError(`store.set("${key}") : valeur non sérialisable en JSON`);
        }
        entries.set(key, { value });
        touch(key);
      },
      delete(key) {
        entries.delete(key);
        touch(key);
      },
      keys(prefix = "") {
        return [...entries.keys()].filter((k) => k.startsWith(prefix)).sort();
      },
    };
  }

  /** Écrit en base, en une transaction, tout ce qui a changé depuis la dernière fois. */
  flush(): void {
    if (this.dirty.size === 0 || this.closed) return;
    const set = this.db.prepare("INSERT INTO kv (plugin, key, value) VALUES (?, ?, ?) ON CONFLICT(plugin, key) DO UPDATE SET value = excluded.value");
    const del = this.db.prepare("DELETE FROM kv WHERE plugin = ? AND key = ?");
    const pending = [...this.dirty.values()];
    this.dirty.clear();
    this.db.exec("BEGIN");
    try {
      for (const { plugin, key } of pending) {
        const entries = this.data.get(plugin);
        const e = entries?.get(key);
        if (!e) {
          del.run(plugin, key);
          continue;
        }
        let json: string;
        try {
          json = "json" in e ? e.json : JSON.stringify(e.value);
        } catch (err) {
          // Cycle, BigInt imbriqué… : on garde la dernière version sauvegardée.
          console.error(`[gloubi] plugin "${plugin}" : store.set("${key}") impossible à sauvegarder :`, err);
          continue;
        }
        set.run(plugin, key, json);
        // Désormais figée : un objet modifié sans nouveau `set` ne sera plus réécrit.
        entries!.set(key, { json });
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      for (const p of pending) this.dirty.set(`${p.plugin}\0${p.key}`, p);
      console.error("[gloubi] sauvegarde en base échouée, nouvel essai plus tard :", err);
    }
  }

  /** Sauvegarde ce qui reste, puis ferme. Sans effet la deuxième fois. */
  close(): void {
    if (this.closed) return;
    clearInterval(this.timer);
    this.flush();
    this.closed = true;
    this.db.close();
  }
}
