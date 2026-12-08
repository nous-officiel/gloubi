import type { PluginHost } from "@gloubi/shared";

/** Petit HUD : pseudo, plugins chargés et désactivés (rafraîchi chaque seconde). */
export function createHud(host: PluginHost, getLoaded: () => string[], title: string) {
  const el = document.createElement("div");
  el.id = "gloubi-hud";
  Object.assign(el.style, {
    position: "fixed",
    top: "8px",
    left: "8px",
    maxWidth: "45vw",
    padding: "6px 10px",
    background: "rgba(0,0,0,0.6)",
    color: "#eee",
    font: "12px/1.4 monospace",
    borderRadius: "4px",
    pointerEvents: "none",
    whiteSpace: "pre-wrap",
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(el);

  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  let error = "";
  const render = () => {
    const loaded = getLoaded().filter((n) => host.isActive(n));
    const disabled = [...host.disabled];
    el.innerHTML =
      `<b>${esc(title)}</b>` +
      (error ? `\n<span style="color:#f66">${esc(error)}</span>` : "") +
      `\n<span style="color:#8f8">chargés (${loaded.length})</span> : ${esc(loaded.join(", ") || "aucun")}` +
      (disabled.length
        ? `\n<span style="color:#f88">désactivés (${disabled.length})</span> :` +
          disabled.map(([n, r]) => `\n • ${esc(n)} : ${esc(r)}`).join("")
        : "");
  };
  render();
  setInterval(render, 1000);
  return {
    render,
    setError(msg: string) {
      error = msg;
      render();
    },
  };
}
