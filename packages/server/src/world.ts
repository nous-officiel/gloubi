import { MapSchema, schema, StateView, t, type Schema } from "@colyseus/schema";
import {
  COMPONENT_NAME,
  CORE_COMPONENTS,
  type ComponentName,
  type ComponentOptions,
  type ComponentSpec,
  type FieldSpec,
  type FieldType,
} from "@gloubi/shared";
import type { ComponentStore, World } from "./context.js";

type AnySchemaClass = new () => Schema;
type Values = Record<string, unknown>;

interface ComponentDef {
  name: string;
  owner: string;
  spec: ComponentSpec;
  options: ComponentOptions;
  klass: AnySchemaClass;
}

const DEFAULTS: Record<FieldType, number | string | boolean> = {
  number: 0, float32: 0, float64: 0, int8: 0, uint8: 0, int16: 0, uint16: 0, int32: 0, uint32: 0,
  string: "",
  boolean: false,
};

function fieldBuilder(spec: FieldSpec) {
  if (typeof spec === "object" && spec.type === "quantized") {
    const { min, max, bits = 16 } = spec;
    if (!(Number.isFinite(min) && Number.isFinite(max) && max > min)) throw new Error(`champ "quantized" : il faut min < max (reçu ${min}, ${max})`);
    if (bits !== 8 && bits !== 16) throw new Error(`champ "quantized" : bits vaut 8 ou 16 (reçu ${String(bits)})`);
    return t.quantized({ min, max, bits }).default(spec.default ?? Math.min(max, Math.max(min, 0)));
  }
  const type = typeof spec === "string" ? spec : spec.type;
  const def = typeof spec === "string" ? DEFAULTS[type] : (spec as { default: number | string | boolean }).default;
  const factory = (t as unknown as Record<string, () => { default(v: unknown): unknown }>)[type];
  if (!factory || !(type in DEFAULTS)) throw new Error(`type de champ inconnu : "${type}"`);
  // TODO(WebTransport) : si le composant est `ephemeral`, ajouter `.unreliable()` ici.
  return factory().default(def);
}

/**
 * Registre des composants + monde d'entités. Les composants sont déclarés
 * pendant le chargement des plugins, puis `buildState()` fabrique la classe
 * d'état Colyseus : une `MapSchema` par composant, indexée par id d'entité.
 */
export class WorldRegistry implements World {
  private readonly defs = new Map<string, ComponentDef>();
  private maps: Map<string, MapSchema<Schema>> | undefined;
  private readonly entities = new Set<string>();
  private nextId = 1;
  /** Un seul objet store par composant (les plugins en redemandent à chaque tick, voire par entité). */
  private readonly stores = new Map<string, ComponentStore<unknown>>();
  /** Composants à portée limitée (voir `ComponentOptions.portee`). */
  private ranged: Array<{ map: MapSchema<Schema>; portee: number }> = [];

  constructor() {
    for (const [name, { spec, options }] of Object.entries(CORE_COMPONENTS)) {
      this.define("cœur", name, spec as ComponentSpec, options);
    }
  }

  define(owner: string, name: string, spec: ComponentSpec, options: ComponentOptions = {}): void {
    if (this.maps) throw new Error(`defineComponent("${name}") doit être appelé pendant le setup, pas après`);
    if (!COMPONENT_NAME.test(name)) throw new Error(`nom de composant invalide "${name}" (attendu : camelCase, ex. "fire" ou "jumpPad")`);
    const existing = this.defs.get(name);
    if (existing) throw new Error(`le composant "${name}" est déjà défini par "${existing.owner}"`);
    if (!spec || typeof spec !== "object" || Object.keys(spec).length === 0) throw new Error(`le composant "${name}" n'a aucun champ`);
    if (options.portee !== undefined && !(options.portee > 0)) throw new Error(`composant "${name}" : portee doit être un nombre de mètres > 0`);
    const fields: Record<string, unknown> = {};
    for (const [field, fs] of Object.entries(spec)) fields[field] = fieldBuilder(fs);
    const klass = schema(fields as never, `C_${name}`) as unknown as AnySchemaClass;
    this.defs.set(name, { name, owner, spec, options, klass });
  }

  /** Retire les composants définis par un plugin désactivé AVANT la construction de l'état. */
  forgetOwner(owner: string): void {
    if (this.maps) return;
    for (const [name, def] of this.defs) {
      if (def.owner !== owner) continue;
      this.defs.delete(name);
      this.stores.delete(name);
    }
  }

  has(name: string): boolean {
    return this.defs.has(name);
  }

  definitions(): Array<{ name: string; owner: string; fields: string[] }> {
    return [...this.defs.values()].map((d) => ({ name: d.name, owner: d.owner, fields: Object.keys(d.spec) }));
  }

  /** Construit la classe d'état et une instance vide. À n'appeler qu'une fois. */
  buildState(): Schema {
    const fields: Record<string, unknown> = {};
    // Un composant à portée est filtré par client (StateView) : la collection est marquée `view`.
    for (const def of this.defs.values()) fields[def.name] = def.options.portee ? t.map(def.klass as never).view() : t.map(def.klass as never);
    const State = schema(fields as never, "GameState") as unknown as AnySchemaClass;
    const state = new State();
    this.maps = new Map();
    for (const def of this.defs.values()) {
      const map = (state as unknown as Record<string, MapSchema<Schema>>)[def.name];
      if (!map) throw new Error(`état mal construit : "${def.name}" absent`);
      this.maps.set(def.name, map);
      if (def.options.portee) this.ranged.push({ map, portee: def.options.portee });
    }
    return state;
  }

  /** Vrai si un composant a une portée : chaque client a alors sa vue (StateView). */
  get hasRanged(): boolean {
    return this.ranged.length > 0;
  }

  newView(): StateView {
    return new StateView();
  }

  /**
   * Met à jour ce que voit chaque joueur des composants à portée : ceux des entités à moins de
   * `portee` m de lui (et les siens). Hystérésis de 25 % pour ne pas clignoter à la limite.
   */
  updateViews(viewers: Iterable<{ id: string; view: StateView }>): void {
    if (this.ranged.length === 0 || !this.maps) return;
    const transforms = this.maps.get("transform") as MapSchema<Schema & { x: number; y: number; z: number }> | undefined;
    for (const { id: viewer, view } of viewers) {
      const me = transforms?.get(viewer);
      for (const { map, portee } of this.ranged) {
        for (const [id, value] of map) {
          const seen = view.has(value);
          let visible = true;
          if (id !== viewer && me) {
            const t = transforms?.get(id);
            if (t) {
              const r = seen ? portee * 1.25 : portee;
              const dx = t.x - me.x;
              const dy = t.y - me.y;
              const dz = t.z - me.z;
              visible = dx * dx + dy * dy + dz * dz <= r * r;
            }
          }
          if (visible && !seen) view.add(value);
          else if (!visible && seen) view.remove(value);
        }
      }
    }
  }

  private mapOf(name: string): MapSchema<Schema> {
    if (!this.maps) throw new Error(`composant "${name}" pas encore utilisable : attends l'événement "world:ready"`);
    const m = this.maps.get(name);
    if (!m) throw new Error(`composant inconnu : "${name}"`);
    return m;
  }

  store<T>(name: string): ComponentStore<T> {
    const cached = this.stores.get(name);
    if (cached) return cached as ComponentStore<T>;
    const def = this.defs.get(name);
    if (!def) throw new Error(`composant inconnu : "${name}"`);
    const registry = this;
    const store: ComponentStore<T> = {
      name,
      add(entity, init) {
        const map = registry.mapOf(name);
        let value = map.get(entity);
        if (!value) {
          value = new def.klass();
          map.set(entity, value);
        }
        registry.entities.add(entity);
        if (init) Object.assign(value, init);
        return value as unknown as T;
      },
      get: (entity) => registry.mapOf(name).get(entity) as unknown as T | undefined,
      has: (entity) => registry.mapOf(name).has(entity),
      remove: (entity) => void registry.mapOf(name).delete(entity),
      entries: () => registry.mapOf(name).entries() as unknown as IterableIterator<[string, T]>,
      get size() {
        return registry.mapOf(name).size;
      },
    };
    this.stores.set(name, store as ComponentStore<unknown>);
    return store;
  }

  // --- World ---
  create(): string {
    if (!this.maps) throw new Error(`world.create() pas encore utilisable : attends l'événement "world:ready"`);
    let id: string;
    do id = `e${this.nextId++}`;
    while (this.entities.has(id));
    this.entities.add(id);
    return id;
  }

  /** Enregistre un id choisi par le cœur (ex. id de session d'un joueur). */
  adopt(id: string): void {
    this.entities.add(id);
  }

  destroy(entity: string): void {
    if (!this.maps) return;
    for (const map of this.maps.values()) map.delete(entity);
    this.entities.delete(entity);
  }

  exists(entity: string): boolean {
    return this.entities.has(entity);
  }

  query(...components: string[]): string[] {
    const [first, ...rest] = components;
    if (!first) return [...this.entities];
    const maps = rest.map((c) => this.mapOf(c));
    return [...this.mapOf(first).keys()].filter((id) => maps.every((m) => m.has(id)));
  }
}

export type { Values };
