/**
 * Partie client de l'exemple. Tout se passe dans setup() : pas de code au
 * niveau du module (s'il plante, ce plugin est désactivé, mais autant éviter).
 */
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";

export default function setup(ctx: ClientContext) {
  // ctx.ui : un calque HTML réservé à ce plugin, au-dessus du jeu.
  const toast = document.createElement("div");
  toast.style.cssText =
    "position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:6px 12px;border-radius:6px;" +
    "background:rgba(0,0,0,.6);color:#fff;font:14px sans-serif;transition:opacity .5s;opacity:0";
  ctx.ui.appendChild(toast);

  let hideAt = 0;
  const show = (text: string) => {
    // Le plugin `ecran` range les messages passagers (à droite, ils s'effacent seuls, et vont dans
    // le journal du chat). `vue` : rempli par lui ; sans lui, on affiche notre propre bandeau.
    const notif = { texte: text, icone: "👋", vue: false };
    ctx.emit("ecran:notif", notif);
    if (notif.vue) return;
    toast.textContent = text; // textContent, jamais innerHTML avec des données de joueurs
    toast.style.opacity = "1";
    hideAt = performance.now() + 3000;
  };

  // Messages envoyés par le server.ts de ce plugin (callbacks protégés).
  ctx.onMessage<{ text: string }>("welcome", ({ text }) => show(text));
  ctx.onMessage<{ text: string }>("waved", ({ text }) => {
    show(text);
    // Un son : le plugin `son` le joue s'il est là (sinon l'événement ne fait rien).
    ctx.emit("son:jouer", { son: "pop" });
  });

  // onFrame : appelé à chaque image (protégé). Ici, on masque le toast.
  ctx.onFrame(() => {
    if (hideAt && performance.now() > hideAt) {
      toast.style.opacity = "0";
      hideAt = 0;
    }
  });

  // Clavier : on n'agit pas si le joueur tape dans un champ texte (le chat).
  window.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== "h" || document.activeElement instanceof HTMLInputElement) return;
    ctx.send("wave", {}); // vers le server.ts de ce plugin
  });
}
