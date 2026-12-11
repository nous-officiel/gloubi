import { Room, ServerError, type Client } from "@colyseus/core";
import { Encoder, type Schema, type StateView } from "@colyseus/schema";
import { CODE_COMPTE_AILLEURS, CODE_COMPTE_DOUBLON, CRASH_REPORT_MESSAGE, CRASHES_MESSAGE, describeError } from "@gloubi/shared";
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
      // Composants à portée (`portee`) : chacun reçoit ceux de ce qui est près de lui.
      if (rt.world.hasRanged) rt.world.updateViews(this.viewers());
      this.broadcastPatch();
      // Toutes les 10 s : le pseudo (qu'un plugin a pu changer) est gardé avec le compte.
      if (step.tick % (TICK_RATE * 10) === 0) this.sauverPseudos();
    }, TICK_RATE);
    // Un patch juste après chaque pas (au lieu d'une horloge à part, 20 par seconde par défaut) :
    // les clients voient chaque pas dès qu'il est calculé, avec l'accusé des entrées qu'il a appliquées.
    this.patchRate = null;
  }

  private *viewers(): Generator<{ id: string; view: StateView }> {
    for (const c of this.clients) if (c.view) yield { id: c.sessionId, view: c.view };
  }

  /** Dernier pseudo écrit en base, par joueur en jeu. */
  private pseudosSauves = new Map<string, string>();

  private sauverPseudos() {
    const rt = WorldRoom.runtime;
    const players = rt.world.store<{ name: string }>("player");
    for (const [id, compte] of rt.compteDe) {
      const name = players.get(id)?.name;
      if (!name || this.pseudosSauves.get(id) === name) continue;
      rt.comptes.renommer(compte, name);
      this.pseudosSauves.set(id, name);
    }
  }

  /**
   * Qui entre ? Le jeton de session (`options.session`, obtenu par POST /auth/session) désigne un
   * compte. Sans jeton valable (bots, vieux client), un compte invité jetable est créé.
   * Un compte ne joue qu'à un endroit à la fois : un compte connecté qui entre ailleurs fait sortir
   * l'ancien ; un compte invité déjà en jeu (deux onglets du même navigateur) est refusé, et le
   * client en demande un autre pour cet onglet.
   */
  onAuth(_client: Client, options?: { session?: unknown }) {
    const rt = WorldRoom.runtime;
    const compte = rt.comptes.session(options?.session) ?? rt.comptes.creerInvite().compte;
    const deja = rt.joueursDuCompte(compte);
    if (deja.length > 0) {
      if (!rt.comptes.estConnecte(compte)) throw new ServerError(CODE_COMPTE_DOUBLON, "ce compte invité joue déjà dans un autre onglet");
      for (const id of deja) rt.clientOf(id)?.leave(CODE_COMPTE_AILLEURS, "ta partie a repris sur un autre appareil");
    }
    return { compte };
  }

  onJoin(client: Client, options?: { name?: unknown }) {
    const rt = WorldRoom.runtime;
    const compte = (client.auth as { compte: string }).compte;
    // Le pseudo suit le compte (d'une machine à l'autre) ; à défaut, celui que propose le client.
    const raw = typeof options?.name === "string" ? options.name.trim() : "";
    const name = rt.comptes.infos(compte)?.nom || raw.slice(0, 24) || "anonyme";
    rt.comptes.renommer(compte, name);
    this.pseudosSauves.set(client.sessionId, name);
    rt.compteDe.set(client.sessionId, compte);
    rt.world.adopt(client.sessionId);
    if (rt.world.hasRanged) client.view = rt.world.newView();
    rt.world.store("player").add(client.sessionId, { name });
    rt.world.store("transform").add(client.sessionId);
    if (rt.crashes.size) client.send(CRASHES_MESSAGE, [...rt.crashes.values()]);
    rt.host.emit("player:join", { id: client.sessionId, name, compte });
  }

  onLeave(client: Client) {
    const rt = WorldRoom.runtime;
    const player = rt.world.store<{ name: string }>("player").get(client.sessionId);
    const compte = rt.compteDe.get(client.sessionId) ?? "";
    // Le pseudo a pu changer en jeu : on le garde pour la prochaine fois.
    if (compte && player?.name) rt.comptes.renommer(compte, player.name);
    rt.host.emit("player:leave", { id: client.sessionId, name: player?.name ?? "", compte });
    rt.world.destroy(client.sessionId);
    rt.inputs.forget(client.sessionId);
    client.view?.dispose();
    rt.compteDe.delete(client.sessionId);
    this.pseudosSauves.delete(client.sessionId);
  }

  onUncaughtException(error: unknown, methodName: string) {
    // Un refus d'entrer voulu (onAuth) n'est pas une panne.
    if ((error as { cause?: unknown }).cause instanceof ServerError || error instanceof ServerError) return;
    console.error(`[gloubi] exception dans WorldRoom.${methodName} : ${describeError(error)}`);
  }
}
