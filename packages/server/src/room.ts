import { Room, type Client } from "@colyseus/core";
import { Encoder, type Schema } from "@colyseus/schema";
import { CRASH_REPORT_MESSAGE, CRASHES_MESSAGE, describeError } from "@gloubi/shared";
import type { Runtime } from "./runtime.js";

export const TICK_RATE = 30;

// Un monde riche (des centaines d'entités) dépasse le tampon par défaut (8 Ko) : on le prévoit large.
Encoder.BUFFER_SIZE = 512 * 1024;

/**
 * La room unique "world" : un monde permanent. Ne contient AUCUNE règle de jeu :
 * elle construit l'état à partir des composants déclarés, puis transforme
 * les événements Colyseus en événements gloubi et route les messages.
 */
export class WorldRoom extends Room<{ state: Schema }> {
  static runtime: Runtime;
  autoDispose = false;
  maxClients = 100;

  onCreate() {
    const rt = WorldRoom.runtime;
    this.state = rt.world.buildState();
    rt.room = this;
    this.onMessage("*", (client, type, payload) => rt.dispatch(client.sessionId, String(type), payload));
    // Un client signale qu'un de ses plugins a planté : on le montre à tout le monde.
    this.onMessage(CRASH_REPORT_MESSAGE, (client, payload: { plugin?: unknown; reason?: unknown } | undefined) => {
      const plugin = payload?.plugin;
      const reason = payload?.reason;
      if (typeof plugin !== "string" || typeof reason !== "string" || !rt.knownPlugins.has(plugin)) return;
      const by = rt.world.store<{ name: string }>("player").get(client.sessionId)?.name ?? "quelqu'un";
      rt.reportCrash({ plugin, side: "client", reason: reason.slice(0, 300), by });
    });
    // Entrées des joueurs (déclarées par les plugins) : une par joueur et par pas, numérotées,
    // ce qui permet aux clients de prédire puis de se recaler (accusé de réception dans chaque patch).
    const Input = rt.inputs.buildClass();
    const inputs = Input ? this.defineInput(Input as never) : undefined;
    if (inputs) (this as { inputs?: unknown }).inputs = inputs;
    const players = () => this.clients.map((c) => c.sessionId);
    rt.host.emit("world:ready", {});
    this.setFixedTimestep((step) => {
      rt.inputs.consume(players(), (id) => inputs?.get(id) as never);
      rt.host.emit("tick", { dt: step.dt, tick: step.tick });
      this.broadcastPatch();
    }, TICK_RATE);
    // Un patch juste après chaque pas (au lieu d'une horloge à part, 20 par seconde par défaut) :
    // les clients voient chaque pas dès qu'il est calculé, avec l'accusé des entrées qu'il a appliquées.
    this.patchRate = null;
  }

  onJoin(client: Client, options?: { name?: unknown }) {
    const rt = WorldRoom.runtime;
    const raw = typeof options?.name === "string" ? options.name.trim() : "";
    const name = raw.slice(0, 24) || "anonyme";
    rt.world.adopt(client.sessionId);
    rt.world.store("player").add(client.sessionId, { name });
    rt.world.store("transform").add(client.sessionId);
    if (rt.crashes.size) client.send(CRASHES_MESSAGE, [...rt.crashes.values()]);
    rt.host.emit("player:join", { id: client.sessionId, name });
  }

  onLeave(client: Client) {
    const rt = WorldRoom.runtime;
    const player = rt.world.store<{ name: string }>("player").get(client.sessionId);
    rt.host.emit("player:leave", { id: client.sessionId, name: player?.name ?? "" });
    rt.world.destroy(client.sessionId);
    rt.inputs.forget(client.sessionId);
  }

  onUncaughtException(error: unknown, methodName: string) {
    console.error(`[gloubi] exception dans WorldRoom.${methodName} : ${describeError(error)}`);
  }
}
