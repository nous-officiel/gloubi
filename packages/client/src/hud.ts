import type { Crash, PluginHost } from "@gloubi/shared";

/**
 * Petit HUD : pseudo, version, plugins chargés et désactivés (les raisons sont dans le bandeau et la console).
 * La liste des plugins est repliée en un compteur (« 🧩 23 plugins ▸ ») ; un clic la déplie ou la replie.
 * Les plugins désactivés restent signalés en rouge sur le compteur replié.
 */
export function createHud(host: PluginHost, getLoaded: () => string[]) {
  const el = document.createElement("div");
  el.id = "gloubi-hud";
  document.body.appendChild(el);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const KEY = "gloubi.hud.plugins-ouverts";
  let open = false;
  try {
    open = localStorage.getItem(KEY) === "1";
  } catch {}
  let title = "gloubi";
  let status = "";
  const render = () => {
    const loaded = getLoaded().filter((n) => host.isActive(n));
    const disabled = [...host.disabled.keys()];
    const s = (n: number) => (n > 1 ? "s" : "");
    const toggle =
      `<span class="toggle" title="${open ? "replier" : "voir la liste"}">🧩 ${loaded.length} plugin${s(loaded.length)} ${open ? "▾" : "▸"}` +
      (disabled.length && !open ? ` <span class="err">⚠ ${disabled.length} désactivé${s(disabled.length)}</span>` : "") +
      `</span>`;
    el.innerHTML =
      `<b>${esc(title)}</b>` +
      (status ? `\n<span class="err">${esc(status)}</span>` : "") +
      `\n${toggle}` +
      (open
        ? `\n<span class="ok">chargés (${loaded.length})</span> : ${esc(loaded.join(", ") || "aucun")}` +
          (disabled.length ? `\n<span class="err">désactivés (${disabled.length})</span> : ${esc(disabled.join(", "))}` : "")
        : "");
  };
  // Le clic ne doit pas atteindre le jeu (tir, capture de la souris…).
  const onToggle = (e: Event) => (e.target as Element | null)?.closest?.(".toggle");
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    el.addEventListener(type, (e) => void (onToggle(e) && e.stopPropagation()));
  }
  el.addEventListener("click", (e) => {
    if (!onToggle(e)) return;
    e.stopPropagation();
    open = !open;
    try {
      localStorage.setItem(KEY, open ? "1" : "0");
    } catch {}
    render();
  });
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
