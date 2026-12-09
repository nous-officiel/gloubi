/**
 * Gloubi Idle côté client : touche I pour ouvrir/fermer la fenêtre du clicker, Échap pour fermer.
 * Le gros bouton touille la marmite, la boutique achète des machines. Le serveur décide de tout.
 */
import type { ClientContext } from "@gloubi/client/context";
import type { IdleView } from "./game.js";
import { euros, fmt, GLOUBIS_PAR_EURO, LOTS, prixHT } from "./game.js";

const isTyping = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = css;
  e.textContent = text;
  return e;
}

export default function setup(ctx: ClientContext) {
  // ---------- fenêtre ----------
  const panel = el(
    "div",
    "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:min(360px,90vw);max-height:85vh;overflow:auto;" +
      "display:none;pointer-events:auto;padding:14px 16px;border-radius:12px;background:rgba(25,12,45,.92);" +
      "border:2px solid #b06cff;color:#fff;font:13px/1.4 sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);user-select:none",
  );
  const head = el("div", "display:flex;justify-content:space-between;align-items:center");
  const title = el("b", "font-size:16px", "🫧 Gloubi Idle");
  const close = el("button", "background:none;border:none;color:#fff;font-size:18px;cursor:pointer", "✕");
  close.title = "Fermer (Échap ou I)";
  head.append(title, close);

  const count = el("div", "margin-top:8px;font-size:26px;font-weight:bold;text-align:center");
  const rate = el("div", "text-align:center;opacity:.8");
  const stir = el(
    "button",
    "display:block;margin:10px auto;width:120px;height:120px;border-radius:50%;border:4px solid #e3c2ff;cursor:pointer;" +
      "background:radial-gradient(circle at 35% 30%,#d79bff,#7a2fd0);font-size:48px;transition:transform .06s",
    "🫧",
  );
  stir.title = "Touiller la marmite";
  const pop = el("div", "height:18px;text-align:center;color:#ffd84d;transition:opacity .6s;opacity:0");
  const shop = el("div", "margin-top:6px;display:flex;flex-direction:column;gap:4px");
  const hint = el("div", "margin-top:8px;opacity:.55;font-size:11px;text-align:center", "Marmite commune à tous les joueurs · I pour fermer");
  // Vendre des gloubis : une vente passe dans le logiciel de compta.
  const sellTitle = el("div", "margin-top:10px;font-weight:bold", "💶 Vendre à la compta");
  const sellInfo = el("div", "opacity:.7;font-size:11px", `${fmt(GLOUBIS_PAR_EURO)} gloubis = 1 € HT, + TVA 20 %, encaissé en banque`);
  const sell = el("div", "margin-top:4px;display:flex;gap:4px");
  const sellButtons = LOTS.map((lot) => {
    const b = el(
      "button",
      "flex:1;padding:6px 4px;border-radius:6px;border:1px solid #4a8a5a;background:#1f4a2c;color:#fff;font:12px sans-serif;cursor:pointer",
      `${fmt(lot)} → ${euros(prixHT(lot))}`,
    );
    b.title = `Vendre ${fmt(lot)} gloubis : une ligne de vente dans GloubiCompta`;
    b.addEventListener("click", () => ctx.send("sell", { lot }));
    sell.appendChild(b);
    return { lot, b };
  });
  panel.append(head, count, rate, stir, pop, shop, sellTitle, sellInfo, sell, hint);
  ctx.ui.appendChild(panel);

  // Quand la fenêtre est fermée : le compteur et comment l'ouvrir, à droite sous le standard (le bas est pris par les notes des autres plugins).
  const badge = el(
    "div",
    "position:absolute;top:52px;right:8px;padding:6px 10px;border-radius:8px;background:rgba(25,12,45,.75);" +
      "border:1px solid #b06cff;color:#fff;font:13px/1.5 sans-serif;text-align:right",
  );
  const badgeCount = el("div", "font-weight:bold");
  const badgeHint = el("div", "opacity:.9");
  const key = el(
    "kbd",
    "display:inline-block;padding:0 6px;margin:0 3px;border-radius:4px;border:1px solid #e3c2ff;background:#3a2160;font:bold 12px monospace",
    "I",
  );
  badgeHint.append("Appuie sur", key, "pour ouvrir le clicker");
  badge.append(badgeCount, badgeHint);
  ctx.ui.appendChild(badge);

  // Le clavier reste dans la fenêtre (pas de déplacement en cliquant dedans).
  panel.addEventListener("keydown", (e) => e.stopPropagation());

  let open = false;
  const setOpen = (v: boolean) => {
    open = v;
    panel.style.display = v ? "block" : "none";
    if (!v && panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  close.addEventListener("click", () => setOpen(false));
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code === "Escape" && open) return setOpen(false);
      if (e.code !== "KeyI" || e.repeat || isTyping()) return;
      setOpen(!open);
    } catch {
      /* hors surveillance : on ne laisse rien remonter */
    }
  });

  // ---------- état ----------
  let current: IdleView | undefined;
  let receivedAt = 0;
  let extra = 0; // gloubis de nos clics pas encore confirmés par le serveur
  let popUntil = 0;

  const showPop = (text: string) => {
    pop.textContent = text;
    pop.style.opacity = "1";
    popUntil = performance.now() + 2500;
  };

  // Une ligne de boutique par machine, créée une fois.
  const rows = new Map<string, { btn: HTMLButtonElement; name: HTMLSpanElement; price: HTMLSpanElement }>();
  const rowFor = (key: string) => {
    let r = rows.get(key);
    if (r) return r;
    const btn = el(
      "button",
      "display:flex;justify-content:space-between;align-items:center;width:100%;padding:6px 8px;border-radius:6px;" +
        "border:1px solid #6a4a99;background:#3a2160;color:#fff;font:13px sans-serif;cursor:pointer;text-align:left",
    );
    const name = el("span", "");
    const price = el("span", "font-weight:bold");
    btn.append(name, price);
    btn.addEventListener("click", (e) => ctx.send("buy", { machine: key, count: e.shiftKey ? 10 : 1 }));
    btn.title = "Clic : acheter 1 · Maj+clic : acheter 10";
    shop.appendChild(btn);
    r = { btn, name, price };
    rows.set(key, r);
    return r;
  };

  const refreshShop = (gloubis: number) => {
    for (const m of current?.machines ?? []) {
      const r = rowFor(m.key);
      r.name.textContent = `${m.label} ×${m.owned}  (+${fmt(m.rate)}/s)`;
      r.price.textContent = fmt(m.price);
      const canBuy = gloubis >= m.price;
      r.btn.style.opacity = canBuy ? "1" : ".45";
      r.price.style.color = canBuy ? "#8f8" : "#bbb";
    }
  };

  ctx.onMessage<IdleView>("state", (v) => {
    current = v;
    receivedAt = performance.now();
    extra = 0;
  });
  ctx.onMessage<{ name: string; gain: number }>("pop", ({ name, gain }) => showPop(`${name} touille : +${fmt(gain)}`));
  ctx.onMessage<{ name: string; label: string; count: number }>("bought", ({ name, label, count }) =>
    showPop(`${name} achète ${count} × ${label}`),
  );

  ctx.onMessage<{ name: string; lot: number; ttc: number }>("sold", ({ name, lot, ttc }) =>
    showPop(`${name} vend ${fmt(lot)} gloubis : ${euros(ttc)} TTC en compta`),
  );
  ctx.onMessage<{ text: string }>("sell-error", ({ text }) => showPop(text));

  stir.addEventListener("click", () => {
    ctx.send("click", {});
    // Retour immédiat ; le serveur corrige au prochain état.
    extra += 1 + (current?.rate ?? 0) * 0.05;
    stir.style.transform = "scale(.92)";
    setTimeout(() => (stir.style.transform = ""), 70);
  });

  // ---------- affichage ----------
  ctx.onFrame(() => {
    if (!current) return;
    const now = performance.now();
    // Entre deux états du serveur, on extrapole pour voir le compteur monter.
    const shown = current.gloubis + extra + (current.rate * (now - receivedAt)) / 1000;
    badgeCount.textContent = `🫧 ${fmt(shown)} gloubis`;
    badge.style.display = open ? "none" : "block";
    if (popUntil && now > popUntil) {
      pop.style.opacity = "0";
      popUntil = 0;
    }
    if (!open) return;
    count.textContent = `${fmt(shown)} gloubis`;
    rate.textContent = `+${fmt(current.rate)} / seconde`;
    refreshShop(shown);
    for (const { lot, b } of sellButtons) b.style.opacity = shown >= lot ? "1" : ".4";
  });
}
