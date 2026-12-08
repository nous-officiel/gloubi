import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";

export const MAX_LENGTH = 200;
const HISTORY = 30;

/** Message diffusé aux clients. */
export interface ChatLine {
  name: string;
  text: string;
  at: number;
}

declare module "@gloubi/shared" {
  interface GameEvents {
    /** Un joueur a écrit dans le chat (serveur). */
    "chat:said": { id: string; name: string; text: string };
  }
}

const Say = z.object({ text: z.string() });

export default function setup(ctx: ServerContext) {
  const history: ChatLine[] = ctx.store.get<ChatLine[]>("history") ?? [];

  const post = (line: ChatLine) => {
    history.push(line);
    history.splice(0, history.length - HISTORY);
    ctx.store.set("history", history);
    ctx.broadcast("line", line);
  };

  ctx.on("player:join", ({ id }) => ctx.sendTo(id, "history", history));

  ctx.onMessage("say", Say, (from, { text }) => {
    const clean = text.trim().slice(0, MAX_LENGTH);
    if (!clean) return;
    const name = ctx.component("player")!.get(from)?.name ?? "?";
    post({ name, text: clean, at: Date.now() });
    ctx.emit("chat:said", { id: from, name, text: clean });
  });
}
