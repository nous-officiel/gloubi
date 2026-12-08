import type { EventName, GameEvents } from "./events.js";
import { resolvePlugins, type PluginManifest } from "./manifest.js";

/** Ce que chaque plugin reçoit, côté serveur comme côté client. */
export interface BaseContext {
  /** Nom du plugin (celui de son dossier). */
  readonly name: string;
  /**
   * Écouter un événement. Les écouteurs sont appelés de façon synchrone, dans
   * l'ordre de chargement des plugins. Renvoie une fonction de désabonnement.
   */
  on<K extends EventName>(event: K, fn: (data: GameEvents[K]) => void | Promise<void>): () => void;
  /**
   * Émettre un événement. Synchrone : quand `emit` rend la main, tous les
   * écouteurs ont tourné et ont pu modifier `data` (pratique pour « demander
   * l'avis » des autres plugins).
   */
  emit<K extends EventName>(event: K, data: GameEvents[K]): void;
  /** console.log préfixé par le nom du plugin. */
  log(...args: unknown[]): void;
}

export interface PluginEntry<Ctx> {
  manifest: PluginManifest;
  /** L'export par défaut de server.ts / client.ts (absent si pas de fichier). */
  setup?: (ctx: Ctx) => unknown;
  /** Erreur survenue avant le chargement (manifeste illisible, import qui plante…). */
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

export type Logger = Pick<Console, "log" | "error">;

/** Raison donnée aux plugins éteints volontairement (et reprise par leurs dépendants). */
export const CONFIG_DISABLED_REASON = "éteint dans plugins.config.json";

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

interface Listener {
  plugin: string;
  fn: (data: unknown) => void | Promise<void>;
}

/**
 * Charge les plugins, porte le bus d'événements et isole les plugins : toute
 * exception (setup, écouteur, callback protégé) désactive le plugin fautif et
 * ses dépendants ; les autres continuent. Un plugin désactivé n'exécute plus rien.
 */
export class PluginHost {
  /** nom -> raison. Mis à jour aussi pendant l'exécution. */
  readonly disabled = new Map<string, string>();
  /** Appelé à chaque désactivation (pour le HUD, les logs…). */
  onDisable?: (name: string, reason: string) => void;

  private readonly listeners = new Map<string, Listener[]>();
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
        // on nettoie au mieux
      }
    }
    this.cleanups.delete(name);
    try {
      this.onDisable?.(name, reason);
    } catch {
      // l'observateur ne doit rien casser
    }
    for (const [other, deps] of this.dependsOn) {
      if (deps.includes(name)) this.disable(other, `dépendance désactivée : "${name}"`);
    }
  }

  /** Enregistre une fonction exécutée si le plugin est désactivé. */
  addCleanup(name: string, fn: () => void): void {
    const list = this.cleanups.get(name) ?? [];
    list.push(fn);
    this.cleanups.set(name, list);
  }

  /**
   * Enveloppe un callback de plugin : ne fait rien si le plugin est désactivé,
   * et désactive le plugin si le callback lève une exception ou rejette.
   * Le cœur l'utilise pour TOUT callback fourni par un plugin.
   */
  guard<A extends unknown[]>(name: string, what: string, fn: (...args: A) => unknown): (...args: A) => void {
    return (...args: A) => {
      if (this.disabled.has(name)) return;
      try {
        const r = fn(...args);
        if (isThenable(r)) {
          Promise.resolve(r).catch((err: unknown) => this.disable(name, `${what} a planté : ${describeError(err)}`));
        }
      } catch (err) {
        this.disable(name, `${what} a planté : ${describeError(err)}`);
      }
    };
  }

  /** S'abonne à un événement au nom d'un plugin (callback protégé). */
  on<K extends EventName>(plugin: string, event: K, fn: (data: GameEvents[K]) => unknown): () => void {
    const listener: Listener = { plugin, fn: this.guard(plugin, `l'écouteur "${event}"`, fn as (d: unknown) => unknown) };
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
    const off = () => {
      const l = this.listeners.get(event);
      if (l) this.listeners.set(event, l.filter((x) => x !== listener));
    };
    this.addCleanup(plugin, off);
    return off;
  }

  /** Émet un événement (utilisé par le cœur et par les plugins). Synchrone, ne lève jamais. */
  emit<K extends EventName>(event: K, data: GameEvents[K]): void {
    for (const l of [...(this.listeners.get(event) ?? [])]) l.fn(data);
  }

  /** Le contexte commun à tous les plugins. */
  createBaseContext(name: string): BaseContext {
    return {
      name,
      on: (event, fn) => this.on(name, event, fn),
      emit: (event, data) => {
        if (this.disabled.has(name)) return;
        this.emit(event, data);
      },
      log: (...args) => this.logger.log(`[${name}]`, ...args),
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

      if (entry.setup && !(await this.runSetup(name, entry.setup, extend, timeoutMs))) continue;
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
