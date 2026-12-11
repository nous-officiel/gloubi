import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("`{ vite: true }` part en base sans attendre l'heure, le reste attend", () => {
    const dir = mkdtempSync(join(tmpdir(), "gloubi-store-"));
    const path = join(dir, "t.sqlite");
    try {
      const db = new Database(path, 0, 0);
      const s = db.storeFor("p");
      s.set("lent", 1);
      s.set("sac", { armes: "pistolet" }, { vite: true });
      s.set("ancien", 1);
      db.flush();
      s.delete("ancien", { vite: true });
      db.flushSoon();
      const lu = new Database(path, 0, 0);
      expect(lu.storeFor("p").keys()).toEqual(["lent", "sac"]);
      lu.close();
      s.set("lent", 2);
      s.set("sac", { armes: "arbalete" }, { vite: true });
      db.flushSoon();
      const lu2 = new Database(path, 0, 0);
      expect(lu2.storeFor("p").get("sac")).toEqual({ armes: "arbalete" });
      expect(lu2.storeFor("p").get("lent")).toBe(1); // pas encore
      lu2.close();
      db.close();
      const fin = new Database(path, 0, 0);
      expect(fin.storeFor("p").get("lent")).toBe(2);
      fin.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("garde tout en mémoire et n'écrit sur disque qu'à la sauvegarde", () => {
    const dir = mkdtempSync(join(tmpdir(), "gloubi-store-"));
    const path = join(dir, "t.sqlite");
    try {
      const db = new Database(path, 0);
      const s = db.storeFor("p");
      s.set("vieux", 1);
      db.flush();
      const livre = { lignes: [1] };
      for (let i = 0; i < 1000; i++) s.set("livre", livre);
      livre.lignes.push(2); // modifié après le set : c'est l'état au moment de la sauvegarde qui compte
      s.delete("vieux");
      s.set("x", 1);
      const avant = new Database(path, 0);
      expect(avant.storeFor("p").keys()).toEqual(["vieux"]); // rien n'est encore parti
      avant.close();
      expect(s.get("livre")).toEqual({ lignes: [1, 2] });
      expect(s.get("livre")).not.toBe(livre); // une copie, comme avant
      expect(s.keys()).toEqual(["livre", "x"]);

      const cycle: Record<string, unknown> = {};
      cycle.moi = cycle;
      s.set("cycle", cycle);
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      db.close(); // sauvegarde ce qui reste
      expect(err).toHaveBeenCalledOnce();
      err.mockRestore();

      const apres = new Database(path, 0);
      const r = apres.storeFor("p");
      expect(r.keys()).toEqual(["livre", "x"]);
      expect(r.get("livre")).toEqual({ lignes: [1, 2] });
      apres.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
