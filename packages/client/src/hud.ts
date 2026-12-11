import type { Crash, PluginHost } from "@gloubi/shared";

/** Ligne du compte dans le HUD : qui on est, et les actions (se connecter, se déconnecter). */
export interface LigneCompte {
  texte: string;
  /** Explication au survol. */
  aide?: string;
  actions: Array<{ texte: string; aide?: string; faire: () => void }>;
}

/**
 * Petit HUD : pseudo, version, compte, plugins chargés et désactivés (les raisons sont dans le bandeau et la console).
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
  let note = "";
  let compte: LigneCompte | undefined;
  const render = () => {
    const loaded = getLoaded().filter((n) => host.isActive(n));
    const disabled = [...host.disabled.keys()];
    const s = (n: number) => (n > 1 ? "s" : "");
    const toggle =
      `<span class="toggle" title="${open ? "replier" : "voir la liste"}">🧩 ${loaded.length} plugin${s(loaded.length)} ${open ? "▾" : "▸"}` +
      (disabled.length && !open ? ` <span class="err">⚠ ${disabled.length} désactivé${s(disabled.length)}</span>` : "") +
      `</span>`;
    const ligneCompte = compte
      ? `\n<span title="${esc(compte.aide ?? "")}">${esc(compte.texte)}</span>` +
        compte.actions.map((a, i) => ` · <span class="toggle action" data-action="${i}" title="${esc(a.aide ?? "")}">${esc(a.texte)}</span>`).join("")
      : "";
    el.innerHTML =
      `<b>${esc(title)}</b>` +
      (status ? `\n<span class="err">${esc(status)}</span>` : "") +
      ligneCompte +
      (note ? `\n<span class="note">${esc(note)}</span>` : "") +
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
    const cible = onToggle(e);
    if (!cible) return;
    e.stopPropagation();
    const action = (cible as HTMLElement).dataset.action;
    if (action !== undefined) {
      try {
        compte?.actions[Number(action)]?.faire();
      } catch (err) {
        console.error("[gloubi] compte :", err);
      }
      return;
    }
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
    setCompte(l: LigneCompte | undefined) {
      compte = l;
      render();
    },
    /** Message passager (connexion réussie, refusée…). */
    setNote(s: string, ms = 8000) {
      note = s;
      render();
      if (s) setTimeout(() => note === s && ((note = ""), render()), ms);
    },
  };
}

/**
 * Écran posé sur le jeu quand la partie a été reprise ailleurs (même compte sur un autre appareil
 * ou un autre onglet). Pas de rechargement automatique : les deux se renverraient la balle.
 */
export function showElsewhere(message: string) {
  const el = document.createElement("div");
  el.id = "gloubi-ailleurs";
  const p = document.createElement("p");
  p.textContent = message;
  const b = document.createElement("button");
  b.textContent = "Reprendre ici";
  b.onclick = () => location.reload();
  el.append(p, b);
  document.body.append(el);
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
