import { describe, expect, it, vi } from "vitest";
import { PluginHost, type BaseContext, type PluginEntry } from "../src/host.js";
import type { TickPayload } from "../src/types.js";

const silent = { log: () => {}, error: () => {} };
const id = (b: BaseContext) => b;
const tick = (host: PluginHost) => host.hooks.callHook("tick", { dt: 50 } as TickPayload);

describe("PluginHost", () => {
  it("charge les plugins dans l'ordre et renvoie un rapport", async () => {
    const host = new PluginHost(silent);
    const order: string[] = [];
    const entries: PluginEntry<BaseContext>[] = [
      { manifest: { name: "b", dependsOn: ["a"] }, setup: () => void order.push("b") },
      { manifest: { name: "a" }, setup: () => void order.push("a") },
      { manifest: { name: "sans-code" } },
    ];
    const report = await host.load(entries, id);
    expect(order).toEqual(["a", "b"]);
    expect(report.loaded).toEqual(["a", "b", "sans-code"]);
    expect(report.disabled).toEqual([]);
  });

  it("un hook qui plante désactive son plugin, les autres continuent", async () => {
    const host = new PluginHost(silent);
    const calls: string[] = [];
    let boom = 0;
    await host.load(
      [
        {
          manifest: { name: "casse" },
          setup: (ctx) => {
            ctx.hook("tick", () => {
              boom++;
              throw new Error("kaboum");
            });
          },
        },
        { manifest: { name: "sain" }, setup: (ctx) => void ctx.hook("tick", () => void calls.push("sain")) },
      ],
      id,
    );
    await tick(host);
    await tick(host);
    expect(calls).toEqual(["sain", "sain"]);
    expect(boom).toBe(1); // n'exécute plus rien après désactivation
    expect(host.disabled.get("casse")).toMatch(/hook "tick" a planté : Error: kaboum/);
  });

  it("un hook asynchrone qui rejette désactive aussi le plugin", async () => {
    const host = new PluginHost(silent);
    await host.load(
      [{ manifest: { name: "async" }, setup: (ctx) => void ctx.hook("tick", async () => Promise.reject(new Error("non"))) }],
      id,
    );
    await tick(host);
    expect(host.disabled.get("async")).toContain("non");
  });

  it("un écouteur d'événement qui plante désactive son plugin", async () => {
    const host = new PluginHost(silent);
    const got: string[] = [];
    await host.load(
      [
        {
          manifest: { name: "ecoute-mal" },
          setup: (ctx) =>
            void ctx.on("chat", () => {
              throw new Error("oups");
            }),
        },
        { manifest: { name: "ecoute-bien" }, setup: (ctx) => void ctx.on("chat", (d) => void got.push(d.text)) },
        { manifest: { name: "emetteur" }, setup: (ctx) => ctx.emit("chat", { id: "x", text: "salut" }) },
      ],
      id,
    );
    expect(got).toEqual(["salut"]);
    expect(host.disabled.get("ecoute-mal")).toContain("oups");
  });

  it("un setup qui plante désactive le plugin et ses dépendants", async () => {
    const host = new PluginHost(silent);
    const dependentSetup = vi.fn();
    const report = await host.load(
      [
        {
          manifest: { name: "casse" },
          setup: () => {
            throw new Error("setup KO");
          },
        },
        { manifest: { name: "depend", dependsOn: ["casse"] }, setup: dependentSetup },
        { manifest: { name: "sain" }, setup: () => {} },
      ],
      id,
    );
    expect(dependentSetup).not.toHaveBeenCalled();
    expect(report.loaded).toEqual(["sain"]);
    expect(report.disabled.map((d) => d.name).sort()).toEqual(["casse", "depend"]);
    expect(host.disabled.get("casse")).toContain("setup KO");
    expect(host.disabled.get("depend")).toContain('dépendance désactivée : "casse"');
  });

  it("désactiver un plugin en cours de jeu désactive ses dépendants", async () => {
    const host = new PluginHost(silent);
    const calls: string[] = [];
    await host.load(
      [
        {
          manifest: { name: "base" },
          setup: (ctx) =>
            void ctx.hook("tick", () => {
              throw new Error("x");
            }),
        },
        { manifest: { name: "fille", dependsOn: ["base"] }, setup: (ctx) => void ctx.hook("tick", () => void calls.push("fille")) },
      ],
      id,
    );
    await tick(host);
    await tick(host);
    expect(host.disabled.has("fille")).toBe(true);
    expect(calls).toEqual([]); // base passe avant fille et la désactive au premier tick
  });

  it("un setup trop long est interrompu", async () => {
    const host = new PluginHost(silent);
    const report = await host.load(
      [{ manifest: { name: "lent" }, setup: () => new Promise(() => {}) }],
      id,
      { setupTimeoutMs: 20 },
    );
    expect(report.loaded).toEqual([]);
    expect(host.disabled.get("lent")).toContain("trop long");
  });

  it("respecte la liste disabled de la config et l'erreur d'import", async () => {
    const host = new PluginHost(silent);
    const setup = vi.fn();
    const report = await host.load(
      [
        { manifest: { name: "eteint" }, setup },
        { manifest: { name: "fils", dependsOn: ["eteint"] }, setup },
        { manifest: { name: "illisible" }, error: "import impossible : SyntaxError" },
      ],
      id,
      { disabled: ["eteint"] },
    );
    expect(setup).not.toHaveBeenCalled();
    expect(report.loaded).toEqual([]);
    expect(Object.fromEntries(report.disabled.map((d) => [d.name, d.reason]))).toEqual({
      eteint: "éteint dans plugins.config.json",
      fils: expect.stringContaining('dépendance désactivée : "eteint"'),
      illisible: "import impossible : SyntaxError",
    });
  });

  it("le guard protège n'importe quel callback (onFrame côté client)", () => {
    const host = new PluginHost(silent);
    const f = host.guard("p", "onFrame", () => {
      throw new Error("frame");
    });
    expect(() => f()).not.toThrow();
    expect(host.disabled.get("p")).toContain("onFrame a planté");
  });
});
