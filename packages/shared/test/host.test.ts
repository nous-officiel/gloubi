import { describe, expect, it, vi } from "vitest";
import { PluginHost, type BaseContext, type PluginEntry } from "../src/host.js";

const silent = { log: () => {}, error: () => {} };
const id = (b: BaseContext) => b;
const tick = (host: PluginHost) => host.emit("tick", { dt: 1 / 30, tick: 0 });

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

  it("les écouteurs sont synchrones, dans l'ordre de chargement, et peuvent modifier les données", async () => {
    const host = new PluginHost(silent);
    const p = { cible: "x", montant: 10 };
    await host.load(
      [
        { manifest: { name: "a" }, setup: (ctx) => void ctx.on("tick", () => void (p.montant *= 2)) },
        { manifest: { name: "b" }, setup: (ctx) => void ctx.on("tick", () => void (p.montant += 1)) },
      ],
      id,
    );
    tick(host);
    expect(p.montant).toBe(21);
  });

  it("un écouteur qui plante désactive son plugin, les autres continuent", async () => {
    const host = new PluginHost(silent);
    const calls: string[] = [];
    let boom = 0;
    await host.load(
      [
        {
          manifest: { name: "casse" },
          setup: (ctx) =>
            void ctx.on("tick", () => {
              boom++;
              throw new Error("kaboum");
            }),
        },
        { manifest: { name: "sain" }, setup: (ctx) => void ctx.on("tick", () => void calls.push("sain")) },
      ],
      id,
    );
    tick(host);
    tick(host);
    expect(calls).toEqual(["sain", "sain"]);
    expect(boom).toBe(1);
    expect(host.disabled.get("casse")).toMatch(/l'écouteur "tick" a planté : Error: kaboum/);
  });

  it("un écouteur asynchrone qui rejette désactive aussi le plugin", async () => {
    const host = new PluginHost(silent);
    await host.load(
      [{ manifest: { name: "async" }, setup: (ctx) => void ctx.on("tick", async () => Promise.reject(new Error("non"))) }],
      id,
    );
    tick(host);
    await new Promise((r) => setTimeout(r, 0));
    expect(host.disabled.get("async")).toContain("non");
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
    expect(host.disabled.get("depend")).toContain('dépendance désactivée : "casse"');
  });

  it("en cours de partie, seul le plugin qui plante s'éteint", async () => {
    const host = new PluginHost(silent);
    const calls: string[] = [];
    const onDisable = vi.fn();
    host.onDisable = onDisable;
    await host.load(
      [
        {
          manifest: { name: "base" },
          setup: (ctx) =>
            void ctx.on("tick", () => {
              calls.push("base");
              throw new Error("x");
            }),
        },
        { manifest: { name: "fille", dependsOn: ["base"] }, setup: (ctx) => void ctx.on("tick", () => void calls.push("fille")) },
      ],
      id,
    );
    tick(host);
    tick(host);
    expect(host.disabled.has("base")).toBe(true);
    expect(host.disabled.has("fille")).toBe(false);
    expect(calls).toEqual(["base", "fille", "fille"]);
    expect(onDisable).toHaveBeenCalledTimes(1);
  });

  it("un plugin désactivé ne peut plus émettre", async () => {
    const host = new PluginHost(silent);
    let ctxA!: BaseContext;
    const got = vi.fn();
    await host.load(
      [
        { manifest: { name: "a" }, setup: (ctx) => void (ctxA = ctx) },
        { manifest: { name: "b" }, setup: (ctx) => void ctx.on("tick", got) },
      ],
      id,
    );
    host.disable("a", "test");
    ctxA.emit("tick", { dt: 0, tick: 0 });
    expect(got).not.toHaveBeenCalled();
  });

  it("un setup async qui ne rend jamais la main est interrompu", async () => {
    const host = new PluginHost(silent);
    const report = await host.load([{ manifest: { name: "lent" }, setup: () => new Promise(() => {}) }], id, { setupTimeoutMs: 20 });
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

  it("le guard protège n'importe quel callback", () => {
    const host = new PluginHost(silent);
    const f = host.guard("p", "onFrame", () => {
      throw new Error("frame");
    });
    expect(() => f()).not.toThrow();
    expect(host.disabled.get("p")).toContain("onFrame a planté");
  });
});
