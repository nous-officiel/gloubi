import type { ServerContext } from "@gloubi/server/context";

export const MAX_LENGTH = 200;

/** Message diffusé aux clients sous le type "chat". */
export interface ChatMessage {
  id: string;
  name: string;
  text: string;
}

export default function setup(ctx: ServerContext) {
  ctx.hook("input", ({ room, id, player, input }) => {
    // On ne traite que les "input" de la forme { chat: string }.
    const chat = (input as { chat?: unknown } | null)?.chat;
    if (typeof chat !== "string") return;
    const text = chat.trim().slice(0, MAX_LENGTH);
    if (!text) return;

    const msg: ChatMessage = { id, name: player.name, text };
    room.broadcast("chat", msg); // pour les clients
    void ctx.emit("chat", { id, text }); // pour les autres plugins serveur
  });
}
