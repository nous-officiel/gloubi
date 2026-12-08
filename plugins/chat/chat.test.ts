// Exemple de test de plugin : on appelle setup() avec un faux contexte.
import { describe, expect, it, vi } from "vitest";
import setup, { MAX_LENGTH } from "./server.js";

function fakeCtx() {
  const hooks: Record<string, (p: any) => void> = {};
  const ctx = {
    name: "chat",
    hook: (n: string, fn: (p: any) => void) => ((hooks[n] = fn), () => {}),
    emit: vi.fn(async () => {}),
  };
  return { ctx: ctx as any, hooks };
}

describe("chat (serveur)", () => {
  const room = { roomId: "r", state: {} as any, broadcast: vi.fn() };
  const player = { name: "Zorg" } as any;

  it("diffuse un message nettoyé et émet l'événement chat", () => {
    const { ctx, hooks } = fakeCtx();
    setup(ctx);
    hooks.input!({ room, id: "a", player, input: { chat: "  salut  " } });
    expect(room.broadcast).toHaveBeenCalledWith("chat", { id: "a", name: "Zorg", text: "salut" });
    expect(ctx.emit).toHaveBeenCalledWith("chat", { id: "a", text: "salut" });
  });

  it("ignore les autres inputs et tronque les messages trop longs", () => {
    const { ctx, hooks } = fakeCtx();
    room.broadcast.mockClear();
    setup(ctx);
    hooks.input!({ room, id: "a", player, input: { dx: 1, dz: 0 } });
    hooks.input!({ room, id: "a", player, input: null });
    expect(room.broadcast).not.toHaveBeenCalled();
    hooks.input!({ room, id: "a", player, input: { chat: "x".repeat(500) } });
    expect(room.broadcast.mock.calls[0]![1].text).toHaveLength(MAX_LENGTH);
  });
});
