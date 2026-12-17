/**
 * Côté client : les slogans sur les pancartes du cortège, le bandeau de la manif
 * (avec les chants), les annonces, et la fenêtre de négociation (touche E près de
 * la table au drapeau rouge).
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { CENTRE, PORTEE_TABLE, REGLAGES } from "./regles.js";
import "./types.js";

const CSS = `
.syn-slogan { position:absolute; transform:translate(-50%,-50%); padding:2px 6px; background:#f4f1e6; color:#b3121f;
  font:900 11px/1.15 Impact, "Arial Black", system-ui, sans-serif; text-align:center; max-width:120px; border:1px solid #bbb;
  pointer-events:none; white-space:normal; }
.syn-bandeau { position:absolute; left:50%; bottom:48px; transform:translateX(-50%); padding:6px 14px; border-radius:6px; text-align:center;
  background:rgba(150,16,16,.9); color:#fff; font:700 13px system-ui, sans-serif; pointer-events:none; box-shadow:0 2px 10px #0008; }
.syn-bandeau i { display:block; font-weight:400; font-style:italic; opacity:.9; }
.syn-annonce { position:absolute; top:150px; left:50%; transform:translateX(-50%); max-width:min(760px,90vw); padding:8px 16px; border-radius:6px;
  background:#7a1010; color:#fff; font:600 14px/1.35 system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center; pointer-events:none; }
.syn-annonce.accord { background:#1f5f2a; } .syn-annonce.dispersion { background:#37474f; }
.syn-indice { position:absolute; left:50%; bottom:22%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#3a0a0ae0; color:#ffcc66; font:600 14px system-ui, sans-serif; border:1px solid #c62828; pointer-events:none; }
.syn-dialogue { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(460px,92vw); padding:16px 18px;
  background:#fbf6ec; color:#222; font:14px/1.45 system-ui, sans-serif; border:3px solid #c62828; border-radius:8px; box-shadow:0 10px 40px #000c; }
.syn-dialogue h3 { margin:0 0 6px; color:#b3121f; font:900 18px Impact, "Arial Black", system-ui, sans-serif; letter-spacing:.5px; }
.syn-dialogue ul { margin:6px 0 10px; padding-left:20px; }
.syn-dialogue .btns { display:flex; gap:8px; justify-content:flex-end; margin-top:10px; }
.syn-dialogue button { padding:7px 12px; border-radius:5px; border:0; font:600 13px system-ui, sans-serif; cursor:pointer; }
.syn-dialogue .oui { background:#2e7d32; color:#fff; } .syn-dialogue .non { background:#c62828; color:#fff; } .syn-dialogue .fermer { background:#ddd; }
.syn-dialogue button:disabled { opacity:.45; cursor:not-allowed; }
.syn-dialogue .msg { min-height:1.2em; font-size:12px; color:#555; }
.syn-dialogue .msg.ko { color:#b3121f; }
.syn-slogan[hidden], .syn-bandeau[hidden], .syn-annonce[hidden], .syn-indice[hidden], .syn-dialogue[hidden] { display:none; }
`;

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const enTrainDeTaper = () => {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const style = el("style");
  style.textContent = CSS;
  const slogans = el("div");
  slogans.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
  const bandeau = el("div", "syn-bandeau");
  const annonce = el("div", "syn-annonce");
  const indice = el("div", "syn-indice", "E : négocier avec le syndicat");
  const dialogue = el("div", "syn-dialogue");
  bandeau.hidden = annonce.hidden = indice.hidden = dialogue.hidden = true;
  ctx.ui.append(style, slogans, bandeau, annonce, indice, dialogue);
  // Rangés par le plugin ecran : la manif dans « En cours », l'indice en zone d'action.
  ctx.emit("ecran:placer", { el: bandeau, zone: "encours", ordre: -15, ton: "alerte" });
  ctx.emit("ecran:placer", { el: indice, zone: "action" });

  let chant = "";
  let finAnnonce = 0;
  let proche = false;

  ctx.onMessage<{ texte: string; type: string }>("annonce", ({ texte, type }) => {
    if (type !== "refus" && type !== "debut") chant = "";
    const ton = type === "accord" ? ("ok" as const) : type === "dispersion" ? ("neutre" as const) : ("alerte" as const);
    const n = { texte, icone: "📣", ton, duree: 9, vue: false };
    ctx.emit("ecran:notif", n); // rangée à droite par le plugin ecran, s'il est là
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `syn-annonce ${type}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 9000;
  });
  ctx.onMessage<{ texte: string }>("chant", ({ texte }) => void (chant = texte));

  // ---------------------------------------------------------------- négociation
  const msg = el("div", "msg");
  const oui = el("button", "oui", "🤝 Accorder la prime") as HTMLButtonElement;
  const non = el("button", "non", "✊ Refuser") as HTMLButtonElement;
  const fermerBtn = el("button", "fermer", "Fermer (Échap)") as HTMLButtonElement;
  const corps = el("div");
  dialogue.append(el("h3", "", "Table des négociations"), corps, msg, (() => {
    const b = el("div", "btns");
    b.append(fermerBtn, non, oui);
    return b;
  })());
  const fermer = () => {
    dialogue.hidden = true;
    ctx.canvas.focus();
  };
  const remplir = () => {
    const n = ctx.component("negociation");
    let etat: { etat: string; prime: number; grevistes: number; durcissement: number } | undefined;
    for (const [, e] of n.entries()) etat = e;
    const moi = ctx.component("salarie").get(ctx.selfId);
    if (!etat || etat.etat !== "manif") {
      corps.replaceChildren(el("p", "", "La manif est terminée. Le syndicat a rangé ses banderoles."));
      oui.disabled = non.disabled = true;
      return;
    }
    const brut = etat.prime * Math.max(1, etat.grevistes);
    const revendications = el("ul");
    revendications.append(
      el("li", "", `Prime exceptionnelle de ${euros(etat.prime)} brut par gréviste (${etat.grevistes} grévistes)`),
      el("li", "", `Coût pour l'entreprise : ${euros(brut + Math.round(brut * REGLAGES.patronales))}, payé tout de suite par la banque`),
      el("li", "", "Fin de la manif, trêve de 10 minutes"),
    );
    corps.replaceChildren(
      el("p", "", etat.durcissement > 0 ? `Le délégué syndical, furieux après ${etat.durcissement} refus : « On ne lâchera rien ! »` : "Le délégué syndical pose ses revendications sur la table :"),
      revendications,
    );
    const greviste = !!moi?.greve;
    oui.disabled = non.disabled = greviste;
    if (greviste) {
      msg.textContent = "Tu es en grève : tu ne peux pas négocier avec toi-même !";
      msg.className = "msg ko";
    }
  };
  const ouvrir = () => {
    msg.textContent = "";
    msg.className = "msg";
    remplir();
    dialogue.hidden = false;
    indice.hidden = true;
  };
  oui.onclick = () => ctx.send("accorder", {});
  non.onclick = () => ctx.send("refuser", {});
  fermerBtn.onclick = fermer;
  ctx.onMessage<{ ok: boolean; message: string }>("reponse", ({ ok, message }) => {
    msg.textContent = message;
    msg.className = `msg${ok ? "" : " ko"}`;
    if (ok) setTimeout(() => {
      try {
        remplir();
      } catch (err) {
        console.error("[syndicat]", err);
      }
    }, 200);
  });

  window.addEventListener("keydown", (e) => {
    try {
      if (!dialogue.hidden && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat || !dialogue.hidden || !proche || enTrainDeTaper()) return;
      e.preventDefault();
      ouvrir();
    } catch (err) {
      console.error("[syndicat]", err);
    }
  });

  // ---------------------------------------------------------------- affichage
  const proj = new Vector3();
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame(() => {
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !(finAnnonce = 0);

    let etat: { etat: string; grevistes: number } | undefined;
    for (const [, e] of ctx.component("negociation").entries()) etat = e;
    const manif = etat?.etat === "manif";
    bandeau.hidden = !manif;
    if (manif) {
      bandeau.replaceChildren(document.createTextNode(`📣 MANIF EN COURS · ${etat!.grevistes} grévistes · table des négociations au drapeau rouge`));
      if (chant) bandeau.append(el("i", "", `« ${chant} »`));
    }

    const transforms = ctx.component("transform");
    const moi = transforms.get(ctx.selfId);
    proche = manif && !!moi && Math.hypot(moi.x - CENTRE.x, moi.z - CENTRE.z) <= PORTEE_TABLE;
    indice.hidden = !proche || !dialogue.hidden;
    if (!dialogue.hidden && !manif) remplir();

    // Slogans sur les pancartes.
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const echelle = largeurCanevas() / w;
    const vue = ctx.camera.viewport.toGlobal(w, h);
    let n = 0;
    for (const [id, p] of ctx.component("pancarte").entries()) {
      const t = ctx.pose(id) ?? transforms.get(id); // là où elle est dessinée
      if (!t) continue;
      const s = Vector3.Project(proj.set(t.x, t.y, t.z), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), vue);
      if (s.z < 0 || s.z > 1) continue;
      const e = (slogans.children[n++] as HTMLElement | undefined) ?? slogans.appendChild(el("div", "syn-slogan"));
      if (e.textContent !== p.slogan) e.textContent = p.slogan;
      e.style.left = `${s.x * echelle}px`;
      e.style.top = `${s.y * echelle}px`;
    }
    while (slogans.childElementCount > n) slogans.lastElementChild!.remove();
  });
}
