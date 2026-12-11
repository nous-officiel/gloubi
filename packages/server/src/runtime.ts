import type { Client, Room } from "@colyseus/core";
import { CONFIG_DISABLED_REASON, CRASHES_MESSAGE, MAX_CRASHES, PluginHost, validateSync, type Crash, type StandardSchemaV1 } from "@gloubi/shared";
import type { MessageHandler } from "./context.js";
import { Comptes } from "./comptes.js";
import type { Database } from "./store.js";
import { InputRegistry } from "./inputs.js";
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
  readonly inputs = new InputRegistry();
  readonly messages = new Map<string, MessageEntry>();
  /** Pannes serveur et client, clé "<side>:<plugin>". Envoyées à chaque joueur qui arrive. */
  readonly crashes = new Map<string, Crash>();
  /** Tous les plugins présents dans plugins/, chargés ou non. */
  knownPlugins = new Set<string>();
  room: Room | undefined;
  /** Comptes des joueurs (identifiant stable, sessions, identités OIDC). */
  readonly comptes: Comptes;
  /** Compte de chaque joueur en jeu, par id de session. */
  readonly compteDe = new Map<string, string>();

  constructor(readonly db: Database) {
    this.comptes = new Comptes(db.sql);
    this.host.onDisable = (plugin, reason) => {
      // Un plugin désactivé pendant le chargement ne laisse pas de composants orphelins.
      this.world.forgetOwner(plugin);
      this.inputs.forgetOwner(plugin);
      if (!reason.includes(CONFIG_DISABLED_REASON)) this.reportCrash({ plugin, side: "serveur", reason });
    };
  }

  /** Retient une panne et la montre à tous les joueurs connectés. La première de chaque plugin suffit. */
  reportCrash(crash: Crash): void {
    const key = `${crash.side}:${crash.plugin}`;
    if (this.crashes.has(key) || this.crashes.size >= MAX_CRASHES) return;
    this.crashes.set(key, crash);
    if (crash.side === "client") console.error(`[gloubi] plugin "${crash.plugin}" a planté chez ${crash.by} : ${crash.reason}`);
    this.room?.broadcast(CRASHES_MESSAGE, [crash]);
  }

  registerMessage(plugin: string, type: string, entry: Omit<MessageEntry, "plugin">): () => void {
    if (!/^[\w-]+$/.test(type)) throw new Error(`type de message invalide "${type}" (lettres, chiffres, - et _)`);
    const key = `${plugin}:${type}`;
    if (this.messages.has(key)) throw new Error(`onMessage("${type}") déjà enregistré`);
    const guarded = this.host.guard(plugin, `onMessage("${type}")`, entry.handler);
    this.messages.set(key, { plugin, schema: entry.schema, handler: guarded });
    return () => void this.messages.delete(key);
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

  /** Ids de session des joueurs en jeu avec ce compte. */
  joueursDuCompte(compte: string): string[] {
    return [...this.compteDe].filter(([, c]) => c === compte).map(([id]) => id);
  }

  clientOf(id: string): Client | undefined {
    return this.room?.clients.find((c) => c.sessionId === id);
  }
}
