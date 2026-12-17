import type { ClientContext } from "@gloubi/client/context";
import type { Notif } from "../ecran/types.js";
import type {} from "../ecran/types.js";
import type { ChatLine } from "./server.js";

/** Lignes affichées à la fois ; on en garde un peu plus pour passer d'un onglet à l'autre. */
const MAX_LINES = 8;
const GARDE = 60;
type Onglet = "tout" | "chat" | "jeu";
const COULEURS: Record<string, string> = { alerte: "#ff8a8a", ok: "#6fe39a", info: "#ffd36b", neutre: "#c9bcff" };

const CSS = `
.chat-journal { position:absolute; left:10px; bottom:10px; width:min(440px,60vw); box-sizing:border-box; padding:6px 8px 8px;
  border-radius:12px; background:#100c2299; border:1px solid #ffffff14; font:13px/1.45 system-ui, sans-serif; color:#fff; }
.chat-onglets { display:flex; gap:4px; margin-bottom:4px; }
.chat-onglets button { padding:2px 10px; border-radius:999px; border:1px solid #ffffff24; background:#100c22b8; color:#fff;
  font:700 12px system-ui, sans-serif; cursor:pointer; }
.chat-onglets button.on { background:#8f7cff; border-color:#8f7cff; }
.chat-log > div { text-shadow:0 1px 2px #000; overflow-wrap:anywhere; }
.chat-journal input { width:100%; box-sizing:border-box; margin-top:4px; padding:6px 9px; border-radius:8px; border:1px solid #ffffff33;
  background:#0008; color:#fff; font:13px system-ui, sans-serif; }
`;

interface Ligne {
  sorte: "chat" | "jeu";
  el: HTMLElement;
}

export default function setup(ctx: ClientContext) {
  const style = document.createElement("style");
  style.textContent = CSS;
  const box = document.createElement("div");
  box.className = "chat-journal";
  const onglets = document.createElement("div");
  onglets.className = "chat-onglets";
  const log = document.createElement("div");
  log.className = "chat-log";
  const input = document.createElement("input");
  input.placeholder = "Entrée pour discuter…";
  input.maxLength = 200;
  box.append(onglets, log, input);
  ctx.ui.append(style, box);
  // Cliquer sur le journal ne doit pas viser ni tirer dans le jeu.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) box.addEventListener(type, (e) => e.stopPropagation());

  // ---------------------------------------------------------------- le journal : chat + jeu
  const lignes: Ligne[] = [];
  let onglet: Onglet = "tout";
  const boutons = new Map<Onglet, HTMLButtonElement>();
  for (const [o, texte] of [["tout", "Tout"], ["chat", "💬 Chat"], ["jeu", "🔔 Jeu"]] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = texte;
    b.onclick = () => choisir(o);
    boutons.set(o, b);
    onglets.append(b);
  }
  const afficher = () => {
    const visibles = lignes.filter((l) => onglet === "tout" || l.sorte === onglet).slice(-MAX_LINES);
    log.replaceChildren(...visibles.map((l) => l.el));
  };
  const choisir = (o: Onglet) => {
    onglet = o;
    for (const [k, b] of boutons) b.classList.toggle("on", k === o);
    afficher();
  };
  const ajouter = (l: Ligne) => {
    lignes.push(l);
    if (lignes.length > GARDE) lignes.shift();
    afficher();
  };
  choisir("tout");

  const show = (line: ChatLine) => {
    const div = document.createElement("div");
    if (line.name) {
      const who = document.createElement("b");
      who.textContent = `${line.name} : `;
      div.append(who);
    } else div.style.cssText = "font-style:italic;color:#ffe08a"; // annonce (chat:annonce)
    div.append(document.createTextNode(line.text)); // textContent : pas d'injection HTML
    ajouter({ sorte: "chat", el: div });
  };

  ctx.onMessage<ChatLine[]>("history", (lines) => lines.forEach(show));
  ctx.onMessage<ChatLine>("line", show);

  // Les notifications du jeu (plugin ecran) s'écrivent aussi ici, onglet « Jeu ».
  ctx.on("ecran:notif", (n: Notif) => {
    if (!n?.texte) return;
    const div = document.createElement("div");
    div.style.color = COULEURS[n.ton ?? "neutre"] ?? COULEURS.neutre!;
    const titre = n.titre ? (/[!?.:…]$/.test(n.titre) ? n.titre : `${n.titre} :`) : "";
    div.textContent = [n.icone, titre, n.texte].filter(Boolean).join(" ");
    ajouter({ sorte: "jeu", el: div });
  });
  ctx.on("ecran:journal", ({ onglet: o }) => choisir(o));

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
