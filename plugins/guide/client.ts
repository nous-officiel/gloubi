/**
 * Le PNJ guide, côté client : son nom flotte au-dessus de lui, et tout près, E ouvre la
 * conversation. On y choisit un sujet (ses touches, ses questions) ou on tape sa question : la
 * recherche (`chercher`, sujets.ts) trouve les réponses les plus proches. Tout le texte est dans
 * sujets.ts ; le corps est fait de `shape` posées par server.ts.
 */
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { chercher, GUIDE, PORTEE, type Sujet, SUJETS } from "./sujets.js";
import "./types.js";

const CSS = `
.gd [hidden] { display:none !important; }
.gd-nom { position:absolute; transform:translate(-50%,-100%); padding:2px 8px; border-radius:8px; background:#1c1530cc; color:#ffe08a;
  font:700 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; border:1px solid #ffcc4d88; }
.gd-indice { position:absolute; left:50%; bottom:31%; transform:translateX(-50%); padding:6px 14px; border-radius:6px; background:#1c1530e6;
  color:#ffe08a; font:600 14px system-ui, sans-serif; border:1px solid #ffcc4d; pointer-events:none; }
.gd-fen { position:absolute; left:50%; bottom:4vh; transform:translateX(-50%); width:min(680px,94vw); max-height:80vh; overflow:auto;
  padding:14px 16px; background:#fffaf0; color:#2a2238; font:14px/1.45 system-ui, sans-serif; border:3px solid #ffcc4d; border-radius:12px;
  box-shadow:0 10px 40px #000b; pointer-events:auto; }
.gd-tete { display:flex; align-items:baseline; gap:10px; margin-bottom:8px; }
.gd-tete b { font-size:18px; color:#5b2a86; } .gd-tete span { font-size:12px; color:#7a6f88; }
.gd-bulle { padding:10px 12px; border-radius:10px; background:#f1e9ff; border:1px solid #c9b4ec; margin-bottom:10px; min-height:2.6em; }
.gd-bulle .de { display:block; font-size:11px; font-weight:700; color:#8a6fb0; margin-bottom:2px; }
.gd-bulle .rep + .rep { margin-top:10px; padding-top:8px; border-top:1px dashed #c9b4ec; }
.gd-demande { display:flex; gap:6px; margin-bottom:10px; }
.gd-demande input { flex:1; padding:7px 10px; border-radius:8px; border:1px solid #b28ae6; font:14px system-ui, sans-serif; outline:none; }
.gd-demande input:focus { border-color:#7a2fd0; box-shadow:0 0 0 2px #d79bff66; }
.gd-touches { display:grid; grid-template-columns:auto 1fr; gap:3px 10px; margin:0 0 10px; font-size:13px; }
.gd-touches kbd { justify-self:start; padding:1px 7px; border-radius:4px; background:#2a2238; color:#fff; font:600 12px ui-monospace, Menlo, monospace; white-space:nowrap; }
.gd-sous { font:700 11px system-ui, sans-serif; text-transform:uppercase; letter-spacing:.06em; color:#9a8fb0; margin:4px 0 4px; }
.gd-boutons { display:flex; flex-wrap:wrap; gap:6px; }
.gd-fen button { padding:6px 10px; border-radius:16px; border:1px solid #b28ae6; background:#fff; color:#4b2577; font:600 13px system-ui, sans-serif; cursor:pointer; }
.gd-fen button:hover { background:#efe4ff; } .gd-fen button.lu { border-color:#ddd; color:#8a7f99; }
.gd-fen button.gris { border-color:#ccc; color:#555; background:#eee; }
.gd-fen button.plein { background:#7a2fd0; border-color:#7a2fd0; color:#fff; }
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

export default function setup(ctx: ClientContext) {
  const racine = el("div", "gd");
  const style = el("style");
  style.textContent = CSS;
  const indice = el("div", "gd-indice", `E : parler à ${GUIDE.nom}`);
  const nom = el("div", "gd-nom", `💬 ${GUIDE.nom} · guide`);
  const fen = el("div", "gd-fen");
  indice.hidden = fen.hidden = nom.hidden = true;
  racine.append(style, nom, indice, fen);
  ctx.emit("ecran:placer", { el: indice, zone: "action" }); // rangé par le plugin ecran, s'il est là
  ctx.ui.append(racine);

  /** Les sujets dont le plugin est chargé (le serveur les note sur le guide). */
  const sujets = (): Sujet[] => {
    for (const [, v] of ctx.component("pnj").entries()) {
      const cles = new Set(v.sujets.split(","));
      return SUJETS.filter((s) => cles.has(s.cle));
    }
    return SUJETS;
  };

  // ---------------------------------------------------------------- la conversation
  const tete = el("div", "gd-tete");
  tete.append(el("b", "", GUIDE.nom), el("span", "", GUIDE.role));
  const bulle = el("div", "gd-bulle");
  const demande = el("form", "gd-demande");
  const champ = el("input") as HTMLInputElement;
  champ.placeholder = "Pose ta question… (ex. : comment on touille ?)";
  champ.maxLength = 120;
  const demander = el("button", "plein", "Demander") as HTMLButtonElement;
  demande.append(champ, demander);
  const corps = el("div");
  fen.append(tete, bulle, demande, corps);

  const dire = (...reponses: Array<{ de?: string; texte: string }>) => {
    bulle.replaceChildren(
      ...reponses.map(({ de, texte }) => {
        const r = el("div", "rep");
        if (de) r.append(el("span", "de", de));
        r.append(document.createTextNode(texte));
        return r;
      }),
    );
  };
  const bouton = (texte: string, quoi: () => void, classe = "") => {
    const b = el("button", classe, texte) as HTMLButtonElement;
    b.type = "button";
    b.onclick = () => {
      try {
        quoi();
      } catch (err) {
        console.error("[guide]", err);
      }
    };
    return b;
  };
  const pop = () => ctx.emit("son:jouer", { son: "pop", volume: 0.3 });

  function accueil() {
    const liste = el("div", "gd-boutons");
    for (const s of sujets()) liste.append(bouton(`${s.emoji} ${s.titre}`, () => sujet(s)));
    liste.append(bouton("Merci, au revoir ! (E)", fermer, "gris"));
    corps.replaceChildren(el("div", "gd-sous", "Les sujets"), liste);
  }
  function sujet(s: Sujet) {
    pop();
    dire({ de: `${s.emoji} ${s.titre}`, texte: "Qu'est-ce que tu veux savoir ? Les touches sont juste en dessous." });
    const touches = el("div", "gd-touches");
    for (const [k, quoi] of s.touches) touches.append(el("kbd", "", k), el("div", "", quoi));
    const questions = el("div", "gd-boutons");
    for (const { q, r } of s.questions) {
      const b = bouton(q, () => {
        dire({ de: `${s.emoji} ${q}`, texte: r });
        b.classList.add("lu");
        pop();
      });
      questions.append(b);
    }
    questions.append(bouton("← Tous les sujets", () => (accueil(), dire({ texte: GUIDE.salut })), "gris"));
    const parties: Node[] = [];
    if (s.touches.length) parties.push(el("div", "gd-sous", "Les touches"), touches);
    parties.push(el("div", "gd-sous", "Tes questions"), questions);
    corps.replaceChildren(...parties);
  }
  function repondre() {
    const question = champ.value.trim();
    if (!question) return;
    const trouves = chercher(question, sujets());
    pop();
    if (!trouves.length) {
      dire({ texte: `Hmm, « ${question} »… je ne vois pas. Essaie avec d'autres mots (fusée, compta, gloubis, boss, parachute…), ou choisis un sujet en dessous.` });
      return;
    }
    dire(...trouves.map((t) => ({ de: `${t.sujet.emoji} ${t.q}`, texte: t.r })));
  }
  demande.addEventListener("submit", (e) => {
    e.preventDefault();
    try {
      repondre();
    } catch (err) {
      console.error("[guide]", err);
    }
  });
  // Les touches tapées ici restent ici (sinon Entrée ouvre le chat, Z fait avancer…).
  champ.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") champ.blur();
  });

  function ouvrir() {
    dire({ texte: GUIDE.salut });
    accueil();
    champ.value = "";
    fen.hidden = false;
    ctx.emit("son:jouer", { son: "bonus", volume: 0.35 });
  }
  function fermer() {
    fen.hidden = true;
    champ.blur();
    ctx.canvas.focus();
  }

  let proche = false;
  window.addEventListener("keydown", (e) => {
    try {
      if (!fen.hidden && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat || isTyping()) return;
      if (!fen.hidden) return fermer();
      if (proche) ouvrir();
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
    let guide: string | undefined;
    for (const [id] of ctx.component("pnj").entries()) guide = id;
    const t = guide ? (ctx.pose(guide) ?? ctx.component("transform").get(guide)) : undefined;
    const d = t && moi ? Math.hypot(moi.x - t.x, moi.y - t.y, moi.z - t.z) : Infinity;
    proche = d < PORTEE;
    indice.hidden = !proche || !fen.hidden;
    // On s'éloigne : la conversation se termine.
    if (!fen.hidden && d > PORTEE + 4) fermer();

    if (!t || d > 40) {
      nom.hidden = true;
      return;
    }
    q.set(t.qx ?? 0, t.qy ?? 0, t.qz ?? 0, t.qw ?? 1);
    haut.set(0, 3.4, 0).rotateByQuaternionToRef(q, haut);
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(proj.set(t.x + haut.x, t.y + haut.y, t.z + haut.z), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    const echelle = largeurCanevas() / w;
    nom.hidden = p.z < 0 || p.z > 1;
    nom.style.left = `${p.x * echelle}px`;
    nom.style.top = `${p.y * echelle}px`;
  });
}
