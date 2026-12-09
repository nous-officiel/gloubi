import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Runtime } from "../src/runtime.js";
import { Database } from "../src/store.js";

describe("Runtime (messages)", () => {
  it("route les messages préfixés par le plugin et valide avec le schéma", () => {
    const rt = new Runtime(new Database(":memory:"));
    const handler = vi.fn();
    rt.registerMessage("p", "dir", { schema: z.object({ x: z.number() }), handler });
    rt.dispatch("joueur1", "p:dir", { x: 1 });
    rt.dispatch("joueur1", "p:dir", { x: "pas un nombre" });
    rt.dispatch("joueur1", "autre:dir", { x: 1 });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith("joueur1", { x: 1 });
  });

  it("un gestionnaire qui plante éteint son plugin et la panne est retenue une seule fois", () => {
    const rt = new Runtime(new Database(":memory:"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = vi.fn(() => {
      throw new Error("kaboum");
    });
    rt.registerMessage("p", "boom", { handler });
    rt.dispatch("j", "p:boom", null);
    rt.dispatch("j", "p:boom", null);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rt.host.disabled.get("p")).toContain("kaboum");
    expect([...rt.crashes.values()]).toEqual([{ plugin: "p", side: "serveur", reason: expect.stringContaining("kaboum") }]);
    rt.reportCrash({ plugin: "p", side: "client", reason: "x", by: "Bob" });
    rt.reportCrash({ plugin: "p", side: "client", reason: "y", by: "Alice" });
    expect(rt.crashes.size).toBe(2);
    err.mockRestore();
  });

  it("un plugin éteint volontairement (et ses dépendants) n'est pas affiché comme une panne", async () => {
    const rt = new Runtime(new Database(":memory:"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await rt.host.load(
      [{ manifest: { name: "eteint" } }, { manifest: { name: "fils", dependsOn: ["eteint"] } }],
      (base) => base,
      { disabled: ["eteint"] },
    );
    expect(rt.host.disabled.size).toBe(2);
    expect(rt.crashes.size).toBe(0);
    err.mockRestore();
  });

  it("refuse les doublons et les types invalides", () => {
    const rt = new Runtime(new Database(":memory:"));
    rt.registerMessage("p", "a", { handler: () => {} });
    expect(() => rt.registerMessage("p", "a", { handler: () => {} })).toThrow(/déjà/);
    expect(() => rt.registerMessage("p", "a b", { handler: () => {} })).toThrow(/invalide/);
  });
});

describe("Store", () => {
  it("cloisonne les données par plugin", () => {
    const db = new Database(":memory:");
    const a = db.storeFor("a");
    const b = db.storeFor("b");
    a.set("score:zorg", 3);
    a.set("score:pixel", { v: 1 });
    a.set("autre", true);
    b.set("score:zorg", 99);
    expect(a.get("score:zorg")).toBe(3);
    expect(a.keys("score:")).toEqual(["score:pixel", "score:zorg"]);
    a.delete("autre");
    expect(a.get("autre")).toBeUndefined();
    expect(b.get("score:zorg")).toBe(99);
    expect(() => a.set("x", undefined)).toThrow(/JSON/);
  });
});
