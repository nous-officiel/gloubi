import { Room, type Client } from "@colyseus/core";
import type { GameHooks, RoomView } from "@gloubi/shared";
import { GameState, Player } from "@gloubi/shared/state";
import { host } from "./host.js";

const TICK_MS = 50; // 20 Hz

/**
 * Room "game". Ne contient AUCUNE règle de jeu : elle transforme les
 * événements Colyseus en hooks, et c'est tout.
 */
export class GameRoom extends Room<GameState> {
  state = new GameState();
  private view!: RoomView;

  private call<K extends keyof GameHooks>(name: K, ...args: Parameters<GameHooks[K]>): Promise<void> {
    // Les callbacks des plugins sont protégés par le PluginHost : ceci ne rejette pas.
    return Promise.resolve(host.hooks.callHook(name, ...args)).catch((err) => {
      console.error(`[gloubi] erreur inattendue dans le hook "${name}"`, err);
    });
  }

  async onCreate() {
    this.view = {
      roomId: this.roomId,
      state: this.state,
      broadcast: (type, message) => this.broadcast(type, message),
    };

    this.onMessage("input", (client, input: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      void this.call("input", { room: this.view, id: client.sessionId, player, input });
    });

    await this.call("room:create", { room: this.view });

    this.setSimulationInterval((dt) => {
      void this.call("tick", { room: this.view, dt });
    }, TICK_MS);
  }

  async onJoin(client: Client, options?: { name?: unknown }) {
    const player = new Player();
    const raw = typeof options?.name === "string" ? options.name.trim() : "";
    player.name = raw.slice(0, 24) || "anonyme";
    this.state.players.set(client.sessionId, player);
    await this.call("player:join", { room: this.view, id: client.sessionId, player });
  }

  async onLeave(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (player) await this.call("player:leave", { room: this.view, id: client.sessionId, player });
    this.state.players.delete(client.sessionId);
  }

  onUncaughtException(error: Error, methodName: string) {
    console.error(`[gloubi] exception dans GameRoom.${methodName}`, error);
  }
}
