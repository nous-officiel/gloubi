import type { ClientContext } from "@gloubi/client/context";
import type { ChatLine } from "./server.js";

const MAX_LINES = 8;

export default function setup(ctx: ClientContext) {
  const box = document.createElement("div");
  box.style.cssText = "position:absolute;left:8px;bottom:8px;width:min(420px,60vw);font:13px/1.4 sans-serif;color:#fff;text-shadow:0 1px 2px #000";
  const log = document.createElement("div");
  const input = document.createElement("input");
  input.placeholder = "Entrée pour discuter…";
  input.maxLength = 200;
  input.style.cssText = "width:100%;box-sizing:border-box;background:rgba(0,0,0,.5);color:#fff;border:1px solid #555;padding:4px";
  box.append(log, input);
  ctx.ui.appendChild(box);

  const show = (line: ChatLine) => {
    const div = document.createElement("div");
    if (line.name) {
      const who = document.createElement("b");
      who.textContent = `${line.name} : `;
      div.append(who);
    } else div.style.cssText = "font-style:italic;color:#ffe08a"; // annonce (chat:annonce)
    div.append(document.createTextNode(line.text)); // textContent : pas d'injection HTML
    log.appendChild(div);
    while (log.childElementCount > MAX_LINES) log.firstElementChild?.remove();
  };

  ctx.onMessage<ChatLine[]>("history", (lines) => lines.forEach(show));
  ctx.onMessage<ChatLine>("line", show);

  // Entrée (hors du champ) : focus. Entrée dans le champ : envoi. Échap : sortir.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && document.activeElement !== input) {
      input.focus();
      e.preventDefault();
    }
  });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      if (input.value.trim()) ctx.send("say", { text: input.value });
      input.value = "";
      input.blur();
    } else if (e.key === "Escape") input.blur();
  });
}
