import type { Crash, PluginHost } from "@gloubi/shared";

/** Petit HUD : pseudo, version, plugins chargés et désactivés (les raisons sont dans le bandeau et la console). */
export function createHud(host: PluginHost, getLoaded: () => string[]) {
  const el = document.createElement("div");
  el.id = "gloubi-hud";
  document.body.appendChild(el);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  let title = "gloubi";
  let status = "";
  const render = () => {
    const loaded = getLoaded().filter((n) => host.isActive(n));
    const disabled = [...host.disabled.keys()];
    el.innerHTML =
      `<b>${esc(title)}</b>` +
      (status ? `\n<span class="err">${esc(status)}</span>` : "") +
      `\n<span class="ok">chargés (${loaded.length})</span> : ${esc(loaded.join(", ") || "aucun")}` +
      (disabled.length ? `\n<span class="err">désactivés (${disabled.length})</span> : ${esc(disabled.join(", "))}` : "");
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

/**
 * Bandeau rouge, en haut au centre, chez tous les joueurs : liste les plugins
 * qui ont planté (sur le serveur ou chez un joueur). × le masque jusqu'à la
 * prochaine panne.
 */
export function createCrashBanner() {
  const el = document.createElement("div");
  el.id = "gloubi-crashes";
  el.hidden = true;
  document.body.appendChild(el);
  const crashes = new Map<string, Crash>();
  const render = () => {
    el.replaceChildren();
    const close = document.createElement("button");
    close.textContent = "×";
    close.title = "masquer";
    close.onclick = () => void (el.hidden = true);
    const title = document.createElement("b");
    title.textContent = crashes.size === 1 ? "Un plugin a planté" : `${crashes.size} plugins ont planté`;
    el.append(close, title);
    for (const c of crashes.values()) {
      const line = document.createElement("div");
      line.textContent = `${c.plugin} (${c.side === "client" ? `chez ${c.by}` : "serveur"}) : ${c.reason}`;
      el.append(line);
    }
    el.hidden = crashes.size === 0;
  };
  return {
    add(list: readonly Crash[]) {
      let added = false;
      for (const c of list) {
        const key = `${c.side}:${c.plugin}`;
        if (!crashes.has(key)) added = true;
        crashes.set(key, c);
      }
      if (added) render();
    },
  };
}
