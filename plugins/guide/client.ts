/**
 * Les PNJ guides, côté client : leur nom flotte au-dessus d'eux, et près de l'un d'eux, E ouvre
 * la conversation (sa présentation, les touches du lieu, les questions qu'on peut lui poser).
 * Tout le texte est dans pnjs.ts ; les corps sont des `shape` posées par server.ts.
 */
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { type Pnj, PNJS, PORTEE } from "./pnjs.js";
import "./types.js";

const CSS = `
.gd [hidden] { display:none !important; }
.gd-nom { position:absolute; transform:translate(-50%,-100%); padding:2px 8px; border-radius:8px; background:#1c1530cc; color:#ffe08a;
  font:700 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; border:1px solid #ffcc4d88; }
.gd-indice { position:absolute; left:50%; bottom:31%; transform:translateX(-50%); padding:6px 14px; border-radius:6px; background:#1c1530e6;
  color:#ffe08a; font:600 14px system-ui, sans-serif; border:1px solid #ffcc4d; pointer-events:none; }
.gd-fen { position:absolute; left:50%; bottom:4vh; transform:translateX(-50%); width:min(640px,94vw); max-height:72vh; overflow:auto;
  padding:14px 16px; background:#fffaf0; color:#2a2238; font:14px/1.45 system-ui, sans-serif; border:3px solid #ffcc4d; border-radius:12px;
  box-shadow:0 10px 40px #000b; pointer-events:auto; }
.gd-tete { display:flex; align-items:baseline; gap:10px; margin-bottom:8px; }
.gd-tete b { font-size:18px; color:#5b2a86; } .gd-tete span { font-size:12px; color:#7a6f88; }
.gd-bulle { position:relative; padding:10px 12px; border-radius:10px; background:#f1e9ff; border:1px solid #c9b4ec; margin-bottom:10px; min-height:2.6em; }
.gd-touches { display:grid; grid-template-columns:auto 1fr; gap:3px 10px; margin:0 0 10px; font-size:13px; }
.gd-touches kbd { justify-self:start; padding:1px 7px; border-radius:4px; background:#2a2238; color:#fff; font:600 12px ui-monospace, Menlo, monospace; white-space:nowrap; }
.gd-sous { font:700 11px system-ui, sans-serif; text-transform:uppercase; letter-spacing:.06em; color:#9a8fb0; margin:4px 0 4px; }
.gd-questions { display:flex; flex-wrap:wrap; gap:6px; }
.gd-questions button { padding:6px 10px; border-radius:16px; border:1px solid #b28ae6; background:#fff; color:#4b2577; font:600 13px system-ui, sans-serif; cursor:pointer; }
.gd-questions button:hover { background:#efe4ff; } .gd-questions button.lu { border-color:#ddd; color:#8a7f99; }
.gd-questions button.fermer { border-color:#ccc; color:#555; background:#eee; }
`;

const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const isTyping = () => {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || !!(a as HTMLElement | null)?.isContentEditable;
};
const FICHES = new Map(PNJS.map((p) => [p.cle, p]));

export default function setup(ctx: ClientContext) {
  const racine = el("div", "gd");
  const style = el("style");
  style.textContent = CSS;
  const indice = el("div", "gd-indice");
  const fen = el("div", "gd-fen");
  indice.hidden = fen.hidden = true;
  racine.append(style, indice, fen);
  ctx.ui.append(racine);

  // ---------------------------------------------------------------- les noms au-dessus des têtes
  const noms = new Map<string, HTMLElement>();
  ctx.component("pnj").onAdd((v, id) => {
    const fiche = FICHES.get(v.cle);
    if (!fiche) return;
    const n = el("div", "gd-nom", `💬 ${fiche.nom}`);
    n.hidden = true;
    racine.append(n);
    noms.set(id, n);
  });
  ctx.component("pnj").onRemove((_v, id) => {
    noms.get(id)?.remove();
    noms.delete(id);
  });

  // ---------------------------------------------------------------- la conversation
  let ouvert: { id: string; fiche: Pnj } | undefined;
  const bulle = el("div", "gd-bulle");
  const questions = el("div", "gd-questions");
  function ouvrir(id: string, fiche: Pnj) {
    ouvert = { id, fiche };
    const tete = el("div", "gd-tete");
    tete.append(el("b", "", fiche.nom), el("span", "", fiche.role));
    bulle.textContent = fiche.salut;
    const touches = el("div", "gd-touches");
    for (const [k, quoi] of fiche.touches) touches.append(el("kbd", "", k), el("div", "", quoi));
    const boutons = fiche.questions.map(({ q, r }) => {
      const b = el("button", "", q) as HTMLButtonElement;
      b.onclick = () => {
        bulle.textContent = r;
        b.classList.add("lu");
        ctx.emit("son:jouer", { son: "pop", volume: 0.3 });
      };
      return b;
    });
    const fermerBtn = el("button", "fermer", "Merci, au revoir ! (E)") as HTMLButtonElement;
    fermerBtn.onclick = fermer;
    questions.replaceChildren(...boutons, fermerBtn);
    const parties: Node[] = [tete, bulle];
    if (fiche.touches.length) parties.push(el("div", "gd-sous", "Les touches ici"), touches);
    parties.push(el("div", "gd-sous", "Tes questions"), questions);
    fen.replaceChildren(...parties);
    fen.hidden = false;
    ctx.emit("son:jouer", { son: "bonus", volume: 0.35, sur: id });
  }
  function fermer() {
    ouvert = undefined;
    fen.hidden = true;
    ctx.canvas.focus();
  }

  let proche: { id: string; fiche: Pnj } | undefined;
  window.addEventListener("keydown", (e) => {
    try {
      if (ouvert && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat || isTyping()) return;
      if (ouvert) return fermer();
      if (proche) ouvrir(proche.id, proche.fiche);
    } catch (err) {
      console.error("[guide]", err);
    }
  });

  // ---------------------------------------------------------------- à chaque image
  const proj = new Vector3();
  const haut = new Vector3();
  const q = new Quaternion();
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame(() => {
    const moi = ctx.component("transform").get(ctx.selfId);
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const vue = ctx.camera.viewport.toGlobal(w, h);
    const echelle = largeurCanevas() / w;
    let meilleur: typeof proche;
    let dMin = PORTEE;
    for (const [id, v] of ctx.component("pnj").entries()) {
      const nom = noms.get(id);
      const t = ctx.pose(id) ?? ctx.component("transform").get(id);
      const fiche = FICHES.get(v.cle);
      if (!t || !nom || !fiche || !moi) {
        if (nom) nom.hidden = true;
        continue;
      }
      const d = Math.hypot(moi.x - t.x, moi.y - t.y, moi.z - t.z);
      if (d < dMin) {
        dMin = d;
        meilleur = { id, fiche };
      }
      if (d > 30) {
        nom.hidden = true;
        continue;
      }
      // Au-dessus du « ! », le long de son haut à lui (sur la planète, il penche).
      q.set(t.qx ?? 0, t.qy ?? 0, t.qz ?? 0, t.qw ?? 1);
      haut.set(0, 3.4, 0).rotateByQuaternionToRef(q, haut);
      const p = Vector3.Project(proj.set(t.x + haut.x, t.y + haut.y, t.z + haut.z), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), vue);
      nom.hidden = p.z < 0 || p.z > 1;
      nom.style.left = `${p.x * echelle}px`;
      nom.style.top = `${p.y * echelle}px`;
    }
    proche = meilleur;
    indice.hidden = !proche || !!ouvert;
    if (proche) {
      const texte = `E : parler à ${proche.fiche.nom}`;
      if (indice.textContent !== texte) indice.textContent = texte;
    }
    // On s'éloigne : la conversation se termine.
    if (ouvert) {
      const t = ctx.component("transform").get(ouvert.id);
      if (!t || !moi || Math.hypot(moi.x - t.x, moi.y - t.y, moi.z - t.z) > PORTEE + 4) fermer();
    }
  });
}
