import type { PluginHost } from "@gloubi/shared";

/** Petit HUD : pseudo, version, plugins chargés et désactivés. */
export function createHud(host: PluginHost, getLoaded: () => string[]) {
  const el = document.createElement("div");
  el.id = "gloubi-hud";
  document.body.appendChild(el);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  let title = "gloubi";
  let status = "";
  const render = () => {
    const loaded = getLoaded().filter((n) => host.isActive(n));
    const disabled = [...host.disabled];
    el.innerHTML =
      `<b>${esc(title)}</b>` +
      (status ? `\n<span class="err">${esc(status)}</span>` : "") +
      `\n<span class="ok">chargés (${loaded.length})</span> : ${esc(loaded.join(", ") || "aucun")}` +
      (disabled.length
        ? `\n<span class="err">désactivés (${disabled.length})</span> :` + disabled.map(([n, r]) => `\n • ${esc(n)} : ${esc(r)}`).join("")
        : "");
  };
  render();
  return {
    render,
    setTitle(t: string) {
      title = t;
      render();
    },
    setStatus(s: string) {
      status = s;
      render();
    },
  };
}
