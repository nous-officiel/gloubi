import { INPUT_HOLD_TICKS } from "@gloubi/shared";
import { describe, expect, it } from "vitest";
import { type InputQueue, InputRegistry } from "../src/inputs.js";

/** Une file d'entrées comme celle de Colyseus : `next()` en prend une, `undefined` si vide. */
const queue = (frames: Record<string, number | boolean>[]): InputQueue => ({
  next: () => frames.shift(),
  get size() {
    return frames.length;
  },
});

describe("InputRegistry", () => {
  const registry = () => {
    const r = new InputRegistry();
    r.define("p", "move", { x: "float32", z: "float32", jump: "boolean" });
    return r;
  };

  it("réunit les entrées des plugins en un schéma à champs préfixés", () => {
    const r = registry();
    r.define("q", "tir", { feu: "boolean" });
    const Klass = r.buildClass()!;
    const meta = (Klass as unknown as Record<symbol, Record<string, { name: string }>>)[Symbol.metadata]!;
    expect(Object.values(meta).map((f) => f.name)).toEqual(["move_x", "move_z", "move_jump", "tir_feu"]);
    expect(() => r.define("q", "trop", { a: "float32" })).toThrow(/pendant le setup/);
  });

  it("refuse les noms, champs et types invalides, et les doublons", () => {
    const r = registry();
    expect(() => r.define("q", "move", { a: "float32" })).toThrow(/déjà définie par "p"/);
    expect(() => r.define("q", "Mauvais", { a: "float32" })).toThrow(/invalide/);
    expect(() => r.define("q", "vide", {})).toThrow(/aucun champ/);
    expect(() => r.define("q", "texte", { a: "string" as never })).toThrow(/interdit/);
    expect(new InputRegistry().buildClass()).toBeUndefined();
  });

  it("une entrée par pas ; sans nouvelle entrée, les nombres sont tenus et les booléens retombent", () => {
    const r = registry();
    r.buildClass();
    const q = queue([{ move_x: 1, move_z: 0.5, move_jump: true }]);
    r.consume(["a"], () => q);
    expect(r.get("move", "a")).toEqual({ x: 1, z: 0.5, jump: true });
    r.consume(["a"], () => q);
    expect(r.get("move", "a")).toEqual({ x: 1, z: 0.5, jump: false });
    // Joueur muet trop longtemps (onglet en arrière-plan) : il s'arrête.
    for (let i = 0; i < INPUT_HOLD_TICKS; i++) r.consume(["a"], () => q);
    expect(r.get("move", "a")).toEqual({ x: 0, z: 0, jump: false });
  });

  it("rattrape une file trop longue en fusionnant deux entrées (un saut n'est pas perdu)", () => {
    const r = registry();
    r.buildClass();
    const frames: Record<string, number | boolean>[] = [{ move_x: 1, move_jump: true }, { move_x: 0.2 }, { move_x: 0.3 }, { move_x: 0.4 }, { move_x: 0.5 }];
    const q = queue(frames);
    r.consume(["a"], () => q);
    expect(r.get("move", "a")).toEqual({ x: 0.2, z: 0, jump: true });
    expect(frames).toHaveLength(3);
  });

  it("valeurs absurdes : remplacées par 0 ; joueur ou entrée inconnus : défauts ou undefined", () => {
    const r = registry();
    r.buildClass();
    r.consume(["a"], () => queue([{ move_x: Number.NaN, move_z: Number.POSITIVE_INFINITY, move_jump: "oui" as never }]));
    expect(r.get("move", "a")).toEqual({ x: 0, z: 0, jump: false });
    expect(r.get("move", "inconnu")).toEqual({ x: 0, z: 0, jump: false });
    expect(r.get("rien" as never, "a")).toBeUndefined();
  });
});
