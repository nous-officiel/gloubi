// Exemple de test de plugin : on appelle setup() avec un faux contexte.
import { describe, expect, it, vi } from "vitest";
import setup, { MAX_LENGTH } from "./server.js";

function fakeCtx(stored: unknown = undefined) {
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  const data = new Map<string, unknown>(stored ? [["history", stored]] : []);
  const ctx = {
    name: "chat",
    on: vi.fn(),
    emit: vi.fn(),
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    component: () => ({ get: () => ({ name: "Zorg" }) }),
    store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, v) },
    // Le vrai cœur valide avec le schéma : on fait pareil ici.
    onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => fn(from, schema.parse(p));
    },
  };
  setup(ctx as never);
  return { ctx, handlers, data };
}

describe("chat (serveur)", () => {
  it("diffuse un message nettoyé, le mémorise et émet chat:said", () => {
    const { ctx, handlers, data } = fakeCtx();
    handlers.say!("a", { text: "  salut  " });
    expect(ctx.broadcast).toHaveBeenCalledWith("line", expect.objectContaining({ name: "Zorg", text: "salut" }));
    expect(ctx.emit).toHaveBeenCalledWith("chat:said", { id: "a", name: "Zorg", text: "salut" });
    expect(data.get("history")).toHaveLength(1);
  });

  it("tronque les messages trop longs et ignore les vides", () => {
    const { ctx, handlers } = fakeCtx();
    handlers.say!("a", { text: "   " });
    expect(ctx.broadcast).not.toHaveBeenCalled();
    handlers.say!("a", { text: "x".repeat(500) });
    expect(ctx.broadcast.mock.calls[0]![1].text).toHaveLength(MAX_LENGTH);
  });

  it("publie les annonces des autres plugins (chat:annonce), sans auteur", () => {
    const { ctx, data } = fakeCtx();
    const annonce = ctx.on.mock.calls.find(([nom]) => nom === "chat:annonce")![1] as (d: { texte: string }) => void;
    annonce({ texte: "  📛 A s'appelle maintenant B " });
    expect(ctx.broadcast).toHaveBeenCalledWith("line", expect.objectContaining({ name: "", text: "📛 A s'appelle maintenant B" }));
    expect(data.get("history")).toHaveLength(1);
  });

  it("repart de l'historique stocké", () => {
    const { handlers, data } = fakeCtx([{ name: "old", text: "avant", at: 0 }]);
    handlers.say!("a", { text: "après" });
    expect((data.get("history") as unknown[]).length).toBe(2);
  });
});
