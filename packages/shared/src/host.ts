import Emittery from "emittery";
import { createHooks } from "hookable";
import { resolvePlugins, type PluginManifest } from "./manifest.js";
import type { GameEvents, GameHooks } from "./types.js";

export type HookName = keyof GameHooks & string;
export type EventName = keyof GameEvents & string;

/** Ce que chaque plugin reçoit, côté serveur comme côté client. */
export interface BaseContext {
  /** Nom du plugin (celui de son dossier). */
  readonly name: string;
  /** S'abonner à un hook. Renvoie une fonction de désabonnement. */
  hook<K extends HookName>(name: K, fn: GameHooks[K]): () => void;
  /** Appeler un hook (utile pour les hooks déclarés par un plugin). */
  callHook<K extends HookName>(name: K, ...args: Parameters<GameHooks[K]>): Promise<void>;
  /** Écouter un événement. Renvoie une fonction de désabonnement. */
  on<K extends EventName>(event: K, fn: (data: GameEvents[K]) => void | Promise<void>): () => void;
  /** Émettre un événement (les écouteurs s'exécutent de façon asynchrone). */
  emit<K extends EventName>(event: K, data: GameEvents[K]): Promise<void>;
  /** console.log préfixé par le nom du plugin. */
  log(...args: unknown[]): void;
}

export interface PluginEntry<Ctx> {
  manifest: PluginManifest;
  /** La fonction exportée par défaut de server.ts / client.ts (absente si pas de fichier). */
  setup?: (ctx: Ctx) => unknown;
  /** Erreur survenue avant le chargement (manifeste illisible, import qui plante...). */
  error?: string;
}

export interface DisabledPlugin {
  name: string;
  reason: string;
}

export interface LoadReport {
  loaded: string[];
  disabled: DisabledPlugin[];
}

export interface LoadOptions {
  /** Plugins éteints par configuration (`plugins.config.json`). */
  disabled?: readonly string[];
  /** Délai maximal du setup de chaque plugin. Défaut 5000 ms. */
  setupTimeoutMs?: number;
}

/** Raison donnée aux plugins éteints volontairement (et reprise par leurs dépendants). */
export const CONFIG_DISABLED_REASON = "éteint dans plugins.config.json";

export type Logger = Pick<Console, "log" | "error">;

/** Décrit une erreur en une ligne, avec l'endroit où elle a été levée si possible. */
export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const frame = err.stack
      ?.split("\n")
      .slice(1)
      .map((l) => l.trim())
      .find((l) => l.startsWith("at "));
    return `${err.name}: ${err.message}${frame ? ` (${frame})` : ""}`;
  }
  return String(err);
}

function isThenable(v: unknown): v is PromiseLike<unknown> {
  return typeof (v as { then?: unknown } | null)?.then === "function";
}

/**
 * Charge les plugins et les isole : toute exception (setup, hook, écouteur,
 * callback protégé) désactive le plugin fautif, les autres continuent.
 * Un plugin désactivé n'exécute plus rien, et ses dépendants sont désactivés aussi.
 */
export class PluginHost {
  readonly hooks = createHooks<GameHooks>();
  readonly events = new Emittery<GameEvents>();
  /** nom -> raison. Mis à jour aussi pendant l'exécution. */
  readonly disabled = new Map<string, string>();

  private readonly dependsOn = new Map<string, string[]>();
  private readonly cleanups = new Map<string, Array<() => void>>();

  constructor(private readonly logger: Logger = console) {}

  isActive(name: string): boolean {
    return !this.disabled.has(name);
  }

  /** Désactive un plugin (et, en cascade, ceux qui en dépendent). */
  disable(name: string, reason: string): void {
    if (this.disabled.has(name)) return;
    this.disabled.set(name, reason);
    this.logger.error(`[gloubi] plugin "${name}" désactivé : ${reason}`);
    for (const fn of this.cleanups.get(name) ?? []) {
      try {
        fn();
      } catch {
        // rien : on nettoie au mieux
      }
    }
    this.cleanups.delete(name);
    for (const [other, deps] of this.dependsOn) {
      if (deps.includes(name)) this.disable(other, `dépendance désactivée : "${name}"`);
    }
  }

  /** Enregistre une fonction de nettoyage exécutée si le plugin est désactivé. */
  addCleanup(name: string, fn: () => void): void {
    const list = this.cleanups.get(name) ?? [];
    list.push(fn);
    this.cleanups.set(name, list);
  }

  /**
   * Enveloppe un callback de plugin : ne fait rien si le plugin est désactivé,
   * et désactive le plugin si le callback lève une exception ou rejette.
   * À utiliser par le cœur pour tout callback fourni par un plugin.
   */
  guard<A extends unknown[]>(name: string, what: string, fn: (...args: A) => unknown): (...args: A) => void | Promise<void> {
    return (...args: A) => {
      if (this.disabled.has(name)) return;
      try {
        const r = fn(...args);
        if (isThenable(r)) {
          return Promise.resolve(r).then(
            () => undefined,
            (err: unknown) => this.disable(name, `${what} a planté : ${describeError(err)}`),
          );
        }
      } catch (err) {
        this.disable(name, `${what} a planté : ${describeError(err)}`);
      }
    };
  }

  /** Le contexte commun à tous les plugins. */
  createBaseContext(name: string): BaseContext {
    const host = this;
    return {
      name,
      hook(hookName, fn) {
        const off = host.hooks.hook(hookName, host.guard(name, `le hook "${hookName}"`, fn as never) as never);
        host.addCleanup(name, off);
        return off;
      },
      async callHook(hookName, ...args) {
        if (host.disabled.has(name)) return;
        await host.hooks.callHook(hookName, ...args);
      },
      on(event, fn) {
        // emittery 2 passe { name, data } : on ne transmet que `data` au plugin.
        const guarded = host.guard(name, `l'écouteur "${event}"`, fn);
        const off = host.events.on(event, (e) => guarded((e as unknown as { data: GameEvents[typeof event] }).data));
        host.addCleanup(name, off);
        return off;
      },
      async emit(event, data) {
        if (host.disabled.has(name)) return;
        await host.events.emit(event, data as never);
      },
      log(...args) {
        host.logger.log(`[${name}]`, ...args);
      },
    };
  }

  /**
   * Résout l'ordre, puis appelle le setup de chaque plugin avec le contexte
   * produit par `extend(base)`. Ne lève jamais d'exception.
   */
  async load<Ctx extends BaseContext>(
    entries: readonly PluginEntry<Ctx>[],
    extend: (base: BaseContext) => Ctx,
    options: LoadOptions = {},
  ): Promise<LoadReport> {
    const timeoutMs = options.setupTimeoutMs ?? 5000;
    const configDisabled = new Set(options.disabled ?? []);
    const byName = new Map<string, PluginEntry<Ctx>>();
    for (const e of entries) if (!byName.has(e.manifest.name)) byName.set(e.manifest.name, e);

    const { ordered, skipped } = resolvePlugins(entries.map((e) => e.manifest));
    for (const s of skipped) this.disable(s.name, s.reason);

    const loaded: string[] = [];
    for (const manifest of ordered) {
      const name = manifest.name;
      const entry = byName.get(name)!;
      const deps = manifest.dependsOn ?? [];
      this.dependsOn.set(name, deps);

      if (configDisabled.has(name)) {
        this.disable(name, CONFIG_DISABLED_REASON);
        continue;
      }
      if (entry.error) {
        this.disable(name, entry.error);
        continue;
      }
      const deadDep = deps.find((d) => this.disabled.has(d));
      if (deadDep) {
        this.disable(name, `dépendance désactivée : "${deadDep}" (${this.disabled.get(deadDep)})`);
        continue;
      }
      if (this.disabled.has(name)) continue;

      if (entry.setup) {
        const ok = await this.runSetup(name, entry.setup, extend, timeoutMs);
        if (!ok) continue;
      }
      loaded.push(name);
    }

    return {
      loaded: loaded.filter((n) => !this.disabled.has(n)),
      disabled: [...this.disabled].map(([name, reason]) => ({ name, reason })),
    };
  }

  private async runSetup<Ctx extends BaseContext>(
    name: string,
    setup: (ctx: Ctx) => unknown,
    extend: (base: BaseContext) => Ctx,
    timeoutMs: number,
  ): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (typeof setup !== "function") throw new TypeError("l'export par défaut n'est pas une fonction setup(ctx)");
      const ctx = extend(this.createBaseContext(name));
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`setup trop long (> ${timeoutMs} ms)`)), timeoutMs);
      });
      await Promise.race([Promise.resolve().then(() => setup(ctx)), timeout]);
      return !this.disabled.has(name);
    } catch (err) {
      this.disable(name, `le setup a planté : ${describeError(err)}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
