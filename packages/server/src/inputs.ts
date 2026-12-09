import { schema, t, type Schema } from "@colyseus/schema";
import { INPUT_HOLD_TICKS, INPUT_NAME, inputKey, type InputFieldType, type InputSpec } from "@gloubi/shared";

type Frame = Record<string, number | boolean>;
type Values = Record<string, number | boolean>;

/** Le strict minimum de l'accesseur Colyseus (`room.inputs.get(id)`) dont on a besoin. */
export interface InputQueue {
  next(opts: { idle: false }): Frame | undefined;
  readonly size: number;
}

/** Au-delà de ce nombre d'entrées en attente, on en applique deux par pas pour rattraper. */
const MAX_QUEUE = 3;

const NUMERIC = new Set(["number", "float32", "float64", "int8", "uint8", "int16", "uint16", "int32", "uint32"]);

interface InputDef {
  owner: string;
  spec: InputSpec;
}

interface PlayerInputs {
  /** Valeurs du pas en cours, par entrée (objets réutilisés, lus par les plugins). */
  values: Map<string, Values>;
  /** Pas consécutifs sans nouvelle entrée du client. */
  silent: number;
}

/**
 * Entrées des joueurs : déclarées par les plugins pendant le setup, réunies en
 * un seul schéma Colyseus (champ `<entrée>_<champ>`), puis consommées à raison
 * d'une par joueur et par pas (le monde physique est commun : un pas = une entrée).
 */
export class InputRegistry {
  private readonly defs = new Map<string, InputDef>();
  private readonly players = new Map<string, PlayerInputs>();
  private built = false;

  define(owner: string, name: string, spec: InputSpec): void {
    if (this.built) throw new Error(`defineInput("${name}") doit être appelé pendant le setup, pas après`);
    if (!INPUT_NAME.test(name)) throw new Error(`nom d'entrée invalide "${name}" (attendu : camelCase, ex. "move" ou "tir")`);
    const existing = this.defs.get(name);
    if (existing) throw new Error(`l'entrée "${name}" est déjà définie par "${existing.owner}"`);
    if (!spec || typeof spec !== "object" || Object.keys(spec).length === 0) throw new Error(`l'entrée "${name}" n'a aucun champ`);
    for (const [field, type] of Object.entries(spec)) {
      if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(field)) throw new Error(`entrée "${name}" : nom de champ invalide "${field}"`);
      if (type !== "boolean" && !NUMERIC.has(type)) throw new Error(`entrée "${name}" : type "${type}" interdit (nombres et booléens seulement)`);
    }
    this.defs.set(name, { owner, spec });
  }

  forgetOwner(owner: string): void {
    if (this.built) return;
    for (const [name, def] of this.defs) if (def.owner === owner) this.defs.delete(name);
  }

  has(name: string): boolean {
    return this.defs.has(name);
  }

  /** La classe Colyseus des entrées, ou `undefined` si aucun plugin n'en déclare. À n'appeler qu'une fois. */
  buildClass(): (new () => Schema) | undefined {
    this.built = true;
    if (this.defs.size === 0) return undefined;
    const fields: Record<string, unknown> = {};
    for (const [name, def] of this.defs) {
      for (const [field, type] of Object.entries(def.spec)) {
        const factory = (t as unknown as Record<InputFieldType, () => unknown>)[type];
        fields[inputKey(name, field)] = factory();
      }
    }
    return schema(fields as never, "GloubiInput") as unknown as new () => Schema;
  }

  private player(id: string): PlayerInputs {
    let p = this.players.get(id);
    if (!p) {
      p = { values: new Map(), silent: 0 };
      for (const [name, def] of this.defs) {
        const v: Values = {};
        for (const [field, type] of Object.entries(def.spec)) v[field] = type === "boolean" ? false : 0;
        p.values.set(name, v);
      }
      this.players.set(id, p);
    }
    return p;
  }

  /**
   * Début de pas : prend la prochaine entrée de chaque joueur.
   * Sans nouvelle entrée, les nombres sont tenus (puis remis à zéro après
   * INPUT_HOLD_TICKS pas de silence) et les booléens retombent à false.
   */
  consume(players: Iterable<string>, queueOf: (id: string) => InputQueue | undefined): void {
    for (const id of players) {
      const p = this.player(id);
      const queue = queueOf(id);
      const frame = queue?.next({ idle: false });
      if (!frame) {
        p.silent++;
        for (const [name, v] of p.values) {
          const spec = this.defs.get(name)!.spec;
          for (const field in v) if (spec[field] === "boolean" || p.silent > INPUT_HOLD_TICKS) v[field] = spec[field] === "boolean" ? false : 0;
        }
        continue;
      }
      p.silent = 0;
      this.apply(p, frame, false);
      // Trop d'entrées en retard (gigue réseau) : on en fusionne une de plus pour rattraper.
      if (queue && queue.size > MAX_QUEUE) {
        const extra = queue.next({ idle: false });
        if (extra) this.apply(p, extra, true);
      }
    }
  }

  private apply(p: PlayerInputs, frame: Frame, merge: boolean): void {
    for (const [name, v] of p.values) {
      const spec = this.defs.get(name)!.spec;
      for (const field in v) {
        const raw = frame[inputKey(name, field)];
        if (spec[field] === "boolean") v[field] = (merge && v[field] === true) || raw === true;
        else v[field] = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
      }
    }
  }

  /** Valeurs du pas en cours pour ce joueur (`undefined` si l'entrée n'existe pas). */
  get(name: string, player: string): Values | undefined {
    if (!this.defs.has(name)) return undefined;
    return this.player(player).values.get(name);
  }

  forget(player: string): void {
    this.players.delete(player);
  }
}
