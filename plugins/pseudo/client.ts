/**
 * Côté client : la fenêtre pour changer de pseudo (touche N, ou clic sur son nom sous le HUD),
 * et le nom de chaque joueur au-dessus de sa tête, mis à jour dès qu'il change.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { haut } from "../physics/planete.js";
import { LONGUEUR_MAX } from "./regles.js";
import type { Reponse } from "./types.js";

/** La clé où le cœur garde le pseudo entre deux visites (packages/client/src/main.ts). */
const CLE_PSEUDO = "gloubi:name";
/** Au-delà, on ne montre plus le nom (mètres). */
const PORTEE = 45;
/** Hauteur de l'étiquette au-dessus du centre de la tête (une boule de 1 m) : juste au-dessus du crâne. */
const AU_DESSUS = 0.9;

const CSS = `
.ps-badge { position:absolute; left:8px; top:110px; padding:4px 10px; border-radius:14px; background:rgba(0,0,0,.55);
  color:#fff; font:12px system-ui, sans-serif; cursor:pointer; pointer-events:auto; border:1px solid #fff3; user-select:none; }
.ps-badge:hover { background:rgba(0,0,0,.75); }
.ps-badge kbd { font:inherit; font-weight:700; color:#ffd34d; }
.ps-fen { position:absolute; left:50%; top:38%; transform:translate(-50%,-50%); width:min(320px,86vw); padding:14px 16px;
  border-radius:10px; background:rgba(16,24,44,.94); color:#fff; font:14px system-ui, sans-serif; box-shadow:0 6px 30px #000a;
  pointer-events:auto; z-index:10; }
.ps-fen h3 { margin:0 0 10px; font-size:15px; }
.ps-fen form { display:flex; gap:6px; }
.ps-fen input { flex:1; min-width:0; padding:6px 8px; border-radius:5px; border:1px solid #fff4; background:#0008; color:#fff; font:inherit; }
.ps-fen button { padding:6px 12px; border-radius:5px; border:0; background:#ffd34d; color:#222; font:700 13px system-ui, sans-serif; cursor:pointer; }
.ps-fen .ps-err { min-height:1.3em; margin-top:8px; color:#ff9a8a; font-size:12px; }
.ps-fen .ps-aide { color:#fff9; font-size:11px; }
.ps-nom { position:absolute; transform:translate(-50%,-100%); padding:1px 6px; border-radius:4px; background:rgba(0,0,0,.45);
  color:#fff; font:600 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; text-shadow:0 1px 2px #000; }
[hidden].ps-badge, [hidden].ps-fen, [hidden].ps-nom { display:none; }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

const isTyping = () => {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const players = ctx.component("player");
  const monNom = () => players.get(ctx.selfId)?.name ?? "";

  // ---------------------------------------------------------------- la fenêtre
  const style = el("style");
  style.textContent = CSS;
  const badge = el("div", "ps-badge");
  badge.title = "Changer de pseudo (N)";
  const fen = el("div", "ps-fen");
  fen.hidden = true;
  const form = el("form");
  const champ = el("input");
  champ.maxLength = LONGUEUR_MAX;
  champ.placeholder = "Ton nouveau pseudo";
  champ.autocomplete = "off";
  champ.spellcheck = false;
  const ok = el("button", "", "OK");
  ok.type = "submit";
  form.append(champ, ok);
  const erreur = el("div", "ps-err");
  fen.append(el("h3", "", "✏️ Changer de pseudo"), form, erreur, el("div", "ps-aide", "Entrée pour valider, Échap pour annuler."));
  ctx.ui.append(style, badge, fen);
  // Avec le plugin ecran, l'étiquette est rangée dans la barre du haut.
  const rangement = { el: badge, zone: "outils" as const, ordre: 10, place: false };
  ctx.emit("ecran:placer", rangement);

  let nomAffiche = "";
  let prochainePlace = 0;
  const majBadge = () => {
    // Juste sous le HUD du cœur (en haut à gauche), dont la hauteur dépend des plugins chargés.
    const now = performance.now();
    if (now >= prochainePlace && !rangement.place) {
      prochainePlace = now + 1000;
      const hud = document.getElementById("gloubi-hud");
      if (hud) badge.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 6)}px`;
    }
    const n = monNom();
    if (n === nomAffiche) return;
    nomAffiche = n;
    badge.replaceChildren(document.createTextNode(`✏️ ${n}  `), el("kbd", "", "N"));
  };

  let attente = false;
  function ouvrir() {
    champ.value = monNom();
    erreur.textContent = "";
    attente = false;
    fen.hidden = false;
    // La souris est peut-être capturée (visée) : on la rend pour pouvoir cliquer.
    if (document.pointerLockElement) document.exitPointerLock();
    champ.focus();
    champ.select();
  }
  function fermer() {
    fen.hidden = true;
    champ.blur();
    ctx.canvas.focus();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (attente) return;
    attente = true;
    erreur.textContent = "";
    ctx.send("changer", { nom: champ.value });
  });
  champ.addEventListener("keydown", (e) => {
    e.stopPropagation(); // taper son nom ne fait ni bouger ni tirer
    if (e.key === "Escape") fermer();
  });
  badge.addEventListener("click", () => (fen.hidden ? ouvrir() : fermer()));
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyN" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping()) return;
      e.preventDefault();
      if (fen.hidden) ouvrir();
      else fermer();
    } catch (err) {
      console.error("[pseudo]", err);
    }
  });

  ctx.onMessage<Reponse>("reponse", (r) => {
    attente = false;
    if (!r.ok) {
      erreur.textContent = r.message;
      champ.focus();
      return;
    }
    // Le serveur a accepté : on garde ce nom pour les prochaines visites.
    try {
      if (r.nom) localStorage.setItem(CLE_PSEUDO, r.nom);
    } catch {
      // stockage refusé (navigation privée) : tant pis, le nom vaut pour cette visite
    }
    ctx.emit("son:jouer", { son: "bonus", volume: 0.3 });
    fermer();
  });

  // ---------------------------------------------------------------- les noms au-dessus des têtes
  const etiquettes = new Map<string, HTMLDivElement>();
  const p = new Vector3();
  const h = { x: 0, y: 1, z: 0 };
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));

  ctx.onFrame(() => {
    majBadge();
    const moi = ctx.pose(ctx.selfId);
    const w = ctx.engine.getRenderWidth();
    const hauteur = ctx.engine.getRenderHeight();
    const vue = ctx.camera.viewport.toGlobal(w, hauteur);
    const echelle = (largeurCss ||= ctx.canvas.clientWidth) / w;
    const vus = new Set<string>();
    for (const [id, joueur] of players.entries()) {
      if (id === ctx.selfId) continue;
      vus.add(id);
      let e = etiquettes.get(id);
      if (!e) {
        e = el("div", "ps-nom");
        ctx.ui.append(e);
        etiquettes.set(id, e);
      }
      if (e.textContent !== joueur.name) e.textContent = joueur.name;
      const t = ctx.pose(id);
      const d = t && moi ? Math.hypot(t.x - moi.x, t.y - moi.y, t.z - moi.z) : Infinity;
      if (!t || d > PORTEE) {
        e.hidden = true;
        continue;
      }
      haut(t.x, t.y, t.z, h);
      const s = Vector3.Project(p.set(t.x + h.x * AU_DESSUS, t.y + h.y * AU_DESSUS, t.z + h.z * AU_DESSUS), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), vue);
      e.hidden = s.z < 0 || s.z > 1;
      if (e.hidden) continue;
      e.style.left = `${s.x * echelle}px`;
      e.style.top = `${s.y * echelle}px`;
      // Plus net de près, discret de loin.
      e.style.opacity = String(Math.min(1, 1.4 - d / PORTEE));
    }
    for (const [id, e] of etiquettes) {
      if (vus.has(id)) continue;
      e.remove();
      etiquettes.delete(id);
    }
  });
}
