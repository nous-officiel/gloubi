import type { Client, Room } from "@colyseus/core";
import { PluginHost, validateSync, type StandardSchemaV1 } from "@gloubi/shared";
import type { MessageHandler } from "./context.js";
import type { Database } from "./store.js";
import { WorldRegistry } from "./world.js";

interface MessageEntry {
  plugin: string;
  schema?: StandardSchemaV1;
  handler: MessageHandler<unknown>;
}

/** Tout l'état du processus serveur : plugins, monde, base, messages. */
export class Runtime {
  readonly host = new PluginHost();
  readonly world = new WorldRegistry();
  readonly messages = new Map<string, MessageEntry>();
  room: Room | undefined;

  constructor(readonly db: Database) {
    // Un plugin désactivé pendant le chargement ne laisse pas de composants orphelins.
    this.host.onDisable = (name) => {
      this.world.forgetOwner(name);
      for (const [key, m] of this.messages) if (m.plugin === name) this.messages.delete(key);
    };
  }

  registerMessage(plugin: string, type: string, entry: Omit<MessageEntry, "plugin">): () => void {
    if (!/^[\w-]+$/.test(type)) throw new Error(`type de message invalide "${type}" (lettres, chiffres, - et _)`);
    const key = `${plugin}:${type}`;
    if (this.messages.has(key)) throw new Error(`onMessage("${type}") déjà enregistré`);
    const guarded = this.host.guard(plugin, `onMessage("${type}")`, entry.handler);
    this.messages.set(key, { plugin, schema: entry.schema, handler: guarded });
    const off = () => void this.messages.delete(key);
    this.host.addCleanup(plugin, off);
    return off;
  }

  /** Message reçu d'un client : `type` vaut "<plugin>:<type>". */
  dispatch(from: string, type: string, payload: unknown): void {
    const entry = this.messages.get(type);
    if (!entry) return;
    if (entry.schema) {
      const r = validateSync(entry.schema, payload);
      if (!r.ok) return; // message invalide d'un client : ignoré
      entry.handler(from, r.value);
    } else {
      entry.handler(from, payload);
    }
  }

  clientOf(id: string): Client | undefined {
    return this.room?.clients.find((c) => c.sessionId === id);
  }
}
