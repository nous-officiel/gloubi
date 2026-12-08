import { describe, expect, it } from "vitest";
import { WorldRegistry } from "../src/world.js";

describe("WorldRegistry", () => {
  it("fournit les composants du cœur et en accepte d'autres pendant le chargement", () => {
    const w = new WorldRegistry();
    w.define("p", "fire", { intensity: "float32", label: { type: "string", default: "feu" } });
    expect(w.definitions().map((d) => d.name)).toEqual(["player", "transform", "fire"]);
    w.buildState();
    const e = w.create();
    const fire = w.store<{ intensity: number; label: string }>("fire").add(e, { intensity: 2 });
    expect(fire).toMatchObject({ intensity: 2, label: "feu" });
    expect(w.store<{ qw: number }>("transform").add(e).qw).toBe(1); // valeur par défaut
    expect(w.query("fire", "transform")).toEqual([e]);
    w.destroy(e);
    expect(w.query("fire")).toEqual([]);
    expect(w.exists(e)).toBe(false);
  });

  it("refuse les noms invalides, les doublons et les définitions tardives", () => {
    const w = new WorldRegistry();
    expect(() => w.define("p", "Mauvais-Nom", { a: "number" })).toThrow(/invalide/);
    expect(() => w.define("p", "transform", { a: "number" })).toThrow(/déjà défini par "cœur"/);
    expect(() => w.define("p", "vide", {})).toThrow(/aucun champ/);
    expect(() => w.define("p", "bizarre", { a: "pas-un-type" as never })).toThrow(/type de champ inconnu/);
    w.buildState();
    expect(() => w.define("p", "tard", { a: "number" })).toThrow(/pendant le setup/);
  });

  it("explique qu'il faut attendre world:ready", () => {
    const w = new WorldRegistry();
    expect(() => w.create()).toThrow(/world:ready/);
    expect(() => w.store("player").add("x")).toThrow(/world:ready/);
  });

  it("oublie les composants d'un plugin désactivé au chargement", () => {
    const w = new WorldRegistry();
    w.define("casse", "fire", { a: "number" });
    w.forgetOwner("casse");
    expect(w.has("fire")).toBe(false);
  });
});
