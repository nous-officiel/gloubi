import { describe, expect, it } from "vitest";
import { resolvePlugins, type PluginManifest } from "../src/manifest.js";

const names = (ms: PluginManifest[]) => ms.map((m) => m.name);

describe("resolvePlugins", () => {
  it("trie alphabétiquement sans dépendances ni priorité", () => {
    const r = resolvePlugins([{ name: "c" }, { name: "a" }, { name: "b" }]);
    expect(names(r.ordered)).toEqual(["a", "b", "c"]);
    expect(r.skipped).toEqual([]);
  });

  it("place les dépendances avant les dépendants", () => {
    const r = resolvePlugins([{ name: "a", dependsOn: ["z"] }, { name: "z" }, { name: "m", dependsOn: ["a"] }]);
    expect(names(r.ordered)).toEqual(["z", "a", "m"]);
  });

  it("respecte la priorité (plus petit = plus tôt) à dépendances égales", () => {
    const r = resolvePlugins([
      { name: "a", priority: 10 },
      { name: "b", priority: -5 },
      { name: "c" },
      { name: "d", priority: -5 },
    ]);
    expect(names(r.ordered)).toEqual(["b", "d", "c", "a"]);
  });

  it("la dépendance passe avant la priorité", () => {
    const r = resolvePlugins([{ name: "early", priority: -100, dependsOn: ["late"] }, { name: "late", priority: 100 }]);
    expect(names(r.ordered)).toEqual(["late", "early"]);
  });

  it("écarte une dépendance manquante et propage aux dépendants", () => {
    const r = resolvePlugins([{ name: "a", dependsOn: ["fantome"] }, { name: "b", dependsOn: ["a"] }, { name: "c" }]);
    expect(names(r.ordered)).toEqual(["c"]);
    expect(r.skipped.map((s) => s.name).sort()).toEqual(["a", "b"]);
    expect(r.skipped.find((s) => s.name === "a")!.reason).toContain("fantome");
    expect(r.skipped.find((s) => s.name === "b")!.reason).toContain('"a"');
  });

  it("écarte les cycles (et ce qui en dépend) sans planter", () => {
    const r = resolvePlugins([
      { name: "a", dependsOn: ["b"] },
      { name: "b", dependsOn: ["a"] },
      { name: "c", dependsOn: ["a"] },
      { name: "d" },
      { name: "self", dependsOn: ["self"] },
    ]);
    expect(names(r.ordered)).toEqual(["d"]);
    expect(r.skipped.map((s) => s.name).sort()).toEqual(["a", "b", "c", "self"]);
    expect(r.skipped.every((s) => s.reason.includes("cycle"))).toBe(true);
  });

  it("écarte les doublons", () => {
    const r = resolvePlugins([{ name: "a" }, { name: "a" }, { name: "b" }]);
    expect(names(r.ordered)).toEqual(["b"]);
    expect(r.skipped).toEqual([{ name: "a", reason: expect.stringContaining("double") }]);
  });

  it("tolère des manifestes invalides", () => {
    const r = resolvePlugins([{ name: "" }, { name: "ok", dependsOn: "pas-un-tableau" as never, priority: "x" as never }]);
    expect(names(r.ordered)).toEqual(["ok"]);
    expect(r.skipped).toHaveLength(1);
  });
});
