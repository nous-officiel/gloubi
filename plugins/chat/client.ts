import type { ClientContext } from "@gloubi/client/context";
import type { ChatMessage } from "./server.js";

const MAX_LINES = 8;

export default function setup(ctx: ClientContext) {
  const box = document.createElement("div");
  box.id = "chat";
  Object.assign(box.style, {
    position: "fixed",
    left: "8px",
    bottom: "8px",
    width: "min(420px, 60vw)",
    font: "13px/1.4 sans-serif",
    color: "#fff",
    textShadow: "0 1px 2px #000",
  } satisfies Partial<CSSStyleDeclaration>);

  const log = document.createElement("div");
  const input = document.createElement("input");
  input.placeholder = "Entrée pour discuter…";
  input.maxLength = 200;
  Object.assign(input.style, {
    width: "100%",
    boxSizing: "border-box",
    background: "rgba(0,0,0,0.5)",
    color: "#fff",
    border: "1px solid #555",
    padding: "4px",
  } satisfies Partial<CSSStyleDeclaration>);
  box.append(log, input);
  document.body.appendChild(box);

  // Entrée (hors du champ) : focus. Entrée dans le champ : envoi. Échap : sortir.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && document.activeElement !== input) {
      input.focus();
      e.preventDefault();
    }
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const text = input.value.trim();
      if (text) ctx.send("input", { chat: text });
      input.value = "";
      input.blur();
      ctx.canvas.focus();
    } else if (e.key === "Escape") {
      input.blur();
    }
    e.stopPropagation();
  });

  // room.onMessage n'est pas protégé par le PluginHost : try/catch.
  ctx.room.onMessage("chat", (msg: ChatMessage) => {
    try {
      const line = document.createElement("div");
      const who = document.createElement("b");
      who.textContent = `${msg.name} : `;
      line.append(who, document.createTextNode(msg.text)); // textContent : pas d'injection HTML
      log.appendChild(line);
      while (log.childElementCount > MAX_LINES) log.firstElementChild?.remove();
    } catch (err) {
      console.error("[chat]", err);
    }
  });

  ctx.log("prêt");
}
