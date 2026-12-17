import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";

const DUREE = 7000;
const MAX = 4;

/** Petites notes de la compta du standard, en bas à droite. */
export default function setup(ctx: ClientContext) {
  const pile = document.createElement("div");
  pile.style.cssText = "position:absolute;right:12px;bottom:12px;display:flex;flex-direction:column;gap:6px;align-items:flex-end;pointer-events:none";
  ctx.ui.append(pile);
  const fins = new Map<HTMLElement, number>();

  ctx.onMessage<{ texte: string }>("note", ({ texte }) => {
    // Une seule carte à la fois pour la compta du standard (elle remplace la précédente) ; l’emoji de tête devient l’icône.
    const notif = { texte, cle: "facturation-standard", duree: DUREE / 1000, vue: false };
    ctx.emit("ecran:notif", notif);
    if (notif.vue) return;
    const n = document.createElement("div");
    n.style.cssText = "max-width:340px;padding:5px 10px;border-radius:6px;background:rgba(12,26,51,.88);color:#e6eeff;font:13px system-ui,sans-serif;border:1px solid #2b4a80";
    n.textContent = texte;
    pile.append(n);
    fins.set(n, performance.now() + DUREE);
    while (pile.childElementCount > MAX) {
      fins.delete(pile.firstElementChild as HTMLElement);
      pile.firstElementChild?.remove();
    }
  });

  ctx.onFrame(() => {
    const t = performance.now();
    for (const [n, fin] of fins) {
      if (t < fin) continue;
      n.remove();
      fins.delete(n);
    }
  });
}
