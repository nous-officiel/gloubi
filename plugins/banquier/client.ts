/**
 * Côté client : la bulle du banquier, son offre de prêt (touche E près de lui, avec le
 * tableau d'emprunt), une ligne d'état du prêt ou de la saisie, et les annonces.
 * Le bonhomme lui-même est dessiné par le plugin render (des `shape`).
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { REGLAGES, euros, tableauEmprunt } from "./emprunt.js";
import "./types.js";

const PORTEE = 3;
const CSS = `
.bq-bulle { position:absolute; transform:translate(-50%,-100%); max-width:280px; padding:6px 10px; border-radius:10px;
  background:#fff8e1; color:#222; font:600 13px/1.3 Georgia, serif; box-shadow:0 2px 8px #0008; pointer-events:none; border:1px solid #c9a227; }
.bq-bulle::after { content:""; position:absolute; left:50%; bottom:-8px; margin-left:-8px; border:8px solid transparent; border-bottom:0; border-top-color:#fff8e1; }
.bq-annonce { position:absolute; top:190px; left:50%; transform:translateX(-50%); max-width:min(760px,90vw); padding:8px 16px; border-radius:6px;
  background:#1b3a2a; color:#fff; font:600 14px/1.35 system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center; pointer-events:none;
  border:1px solid #c9a227; }
.bq-annonce.saisie, .bq-annonce.rejet { background:#7a1010; } .bq-annonce.restitution, .bq-annonce.refus { background:#4a3a10; }
.bq-etat { position:absolute; right:12px; top:52px; padding:4px 10px; border-radius:5px; background:rgba(27,58,42,.9); color:#fff;
  font:12px system-ui, sans-serif; pointer-events:none; border:1px solid #c9a227; }
.bq-etat.saisie { background:rgba(122,16,16,.92); font-weight:700; }
.bq-indice { position:absolute; left:50%; bottom:26%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#1b3a2ae6; color:#ffd34d; font:600 14px system-ui, sans-serif; border:1px solid #c9a227; pointer-events:none; }
.bq-offre { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(520px,94vw); padding:16px 18px;
  background:#fffdf4; color:#222; font:14px/1.45 Georgia, serif; border:3px double #8a6d1a; border-radius:6px; box-shadow:0 10px 40px #000c; }
.bq-offre h3 { margin:0 0 4px; font:700 19px Georgia, serif; color:#1b3a2a; }
.bq-offre .sous { font-size:12px; color:#666; margin-bottom:8px; }
.bq-offre table { width:100%; border-collapse:collapse; font:12px ui-monospace, Menlo, monospace; margin:8px 0; }
.bq-offre th, .bq-offre td { padding:2px 6px; text-align:right; border-bottom:1px solid #e5dcc0; } .bq-offre th { background:#f1e9cf; }
.bq-offre .petit { font-size:11px; color:#777; font-style:italic; }
.bq-offre .btns { display:flex; gap:8px; justify-content:flex-end; margin-top:10px; }
.bq-offre button { padding:7px 12px; border-radius:5px; border:0; font:600 13px system-ui, sans-serif; cursor:pointer; }
.bq-offre .oui { background:#2e7d32; color:#fff; } .bq-offre .non { background:#c62828; color:#fff; } .bq-offre .fermer { background:#ddd; }
.bq-offre .msg { min-height:1.2em; font-size:12px; color:#555; } .bq-offre .msg.ko { color:#b3121f; }
.bq-bulle[hidden], .bq-annonce[hidden], .bq-etat[hidden], .bq-indice[hidden], .bq-offre[hidden] { display:none; }
`;

const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const minutes = (s: number) => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`;

export default function setup(ctx: ClientContext) {
  const style = el("style");
  style.textContent = CSS;
  const bulle = el("div", "bq-bulle");
  const annonce = el("div", "bq-annonce");
  const etatEl = el("div", "bq-etat");
  const indice = el("div", "bq-indice", "E : parler au banquier");
  const offre = el("div", "bq-offre");
  bulle.hidden = annonce.hidden = etatEl.hidden = indice.hidden = offre.hidden = true;
  ctx.ui.append(style, bulle, annonce, etatEl, indice, offre);
  // Rangés par le plugin ecran : l'indice en zone d'action, l'état du prêt dans « En cours ».
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  ctx.emit("ecran:placer", { el: etatEl, zone: "encours" });

  let finAnnonce = 0;
  ctx.onMessage<{ texte: string; type: string }>("annonce", ({ texte, type }) => {
    const ton = type === "saisie" || type === "rejet" ? ("alerte" as const) : type === "restitution" || type === "refus" ? ("info" as const) : ("ok" as const);
    const n = { texte, icone: "🏦", ton, duree: 9, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `bq-annonce ${type}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 9000;
  });

  // ---------------------------------------------------------------- l'offre de prêt
  const msg = el("div", "msg");
  const oui = el("button", "oui", "✍️ Signer le prêt") as HTMLButtonElement;
  const non = el("button", "non", "Refuser") as HTMLButtonElement;
  const fermerBtn = el("button", "fermer", "Réfléchir (Échap)") as HTMLButtonElement;
  const corps = el("div");
  const boutons = el("div", "btns");
  boutons.append(fermerBtn, non, oui);
  offre.append(el("h3", "", "🏦 Banque gloubique : offre de prêt"), corps, msg, boutons);
  let montantAffiche = -1;

  const remplir = (montant: number) => {
    montantAffiche = montant;
    const lignes = tableauEmprunt(montant);
    const table = el("table");
    const tete = el("tr");
    for (const t of ["N°", "Intérêts", "Capital", "Échéance", "Restant dû"]) tete.append(el("th", "", t));
    table.append(tete);
    for (const l of lignes) {
      const tr = el("tr");
      for (const v of [String(l.n), euros(l.interet), euros(l.capital), euros(l.total), euros(l.restant)]) tr.append(el("td", "", v));
      table.append(tr);
    }
    const cout = lignes.reduce((s, l) => s + l.interet, 0);
    corps.replaceChildren(
      el("div", "sous", `Montant prêté : ${euros(montant)} · ${REGLAGES.echeances} échéances, une toutes les ${REGLAGES.periode >= 60 ? `${Math.round(REGLAGES.periode / 60)} minutes` : `${REGLAGES.periode} secondes`} · taux ${(REGLAGES.taux * 100).toLocaleString("fr-FR")} % par échéance`),
      table,
      el("div", "", `Coût total du crédit : ${euros(cout)}. Prélèvement automatique sur le compte 512.`),
      el("div", "petit", `Toute échéance rejetée : ${euros(REGLAGES.fraisRejet)} de frais. Deux rejets, ou deux refus de cette offre : saisie du matériel informatique.`),
    );
  };
  const fermer = () => {
    offre.hidden = true;
    ctx.canvas.focus();
  };
  oui.onclick = () => ctx.send("accepter", {});
  non.onclick = () => ctx.send("refuser", {});
  fermerBtn.onclick = fermer;
  ctx.onMessage<{ ok: boolean; message: string }>("reponse", ({ ok, message }) => {
    msg.textContent = message;
    msg.className = `msg${ok ? "" : " ko"}`;
    if (ok) oui.disabled = non.disabled = true;
  });

  let attente: { offre: number } | undefined;
  let proche = false;
  window.addEventListener("keydown", (e) => {
    try {
      if (!offre.hidden && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat || !offre.hidden || !proche || !attente) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      if (a instanceof HTMLElement && a.closest(".gc")) return; // la même touche vient d'ouvrir GloubiCompta
      e.preventDefault();
      remplir(attente.offre);
      msg.textContent = "";
      oui.disabled = non.disabled = false;
      offre.hidden = false;
    } catch (err) {
      console.error("[banquier]", err);
    }
  });

  // ---------------------------------------------------------------- à chaque image
  const proj = new Vector3();
  const lisse = new Vector3();
  let suivi: string | undefined;
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame((dtMs) => {
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !(finAnnonce = 0);

    // État du prêt / de la saisie.
    let ag: { restant: number; echeance: number; dans: number; impayes: number; saisie: number; refus: number } | undefined;
    for (const [, a] of ctx.component("agence").entries()) ag = a;
    const texte = !ag
      ? ""
      : ag.saisie > 0
        ? `🔒 Ordinateurs saisis : retour dans ${minutes(ag.saisie)}`
        : ag.restant > 0
          ? `🏦 Prêt : ${euros(ag.restant)} restant dû · échéance de ${euros(ag.echeance)} dans ${minutes(ag.dans)}${ag.impayes ? ` · ⚠️ ${ag.impayes} rejet${ag.impayes > 1 ? "s" : ""}` : ""}`
          : ag.refus > 0
            ? `🏦 ${ag.refus} refus : au prochain, le banquier saisit les ordinateurs`
            : "";
    etatEl.hidden = !texte;
    if (texte && etatEl.textContent !== texte) etatEl.textContent = texte;
    etatEl.className = `bq-etat${ag && ag.saisie > 0 ? " saisie" : ""}`;
    etatEl.dataset.ecranTon = ag && (ag.saisie > 0 || ag.impayes > 0) ? "alerte" : "neutre";

    // Le banquier : bulle, proximité.
    let trouve: [string, { phase: string; message: string; offre: number }] | undefined;
    for (const e of ctx.component("banquier").entries()) trouve = e;
    const transforms = ctx.component("transform");
    const t = trouve ? (ctx.pose(trouve[0]) ?? transforms.get(trouve[0])) : undefined; // là où il est dessiné
    if (!trouve || !t) {
      bulle.hidden = indice.hidden = true;
      attente = undefined;
      proche = false;
      suivi = undefined;
      if (!offre.hidden) fermer();
      return;
    }
    const [id, b] = trouve;
    attente = b.phase === "attente" && b.offre > 0 ? { offre: b.offre } : undefined;
    if (!offre.hidden && attente && attente.offre !== montantAffiche) remplir(attente.offre);
    if (!offre.hidden && !attente && oui.disabled === false) fermer();
    const moi = transforms.get(ctx.selfId);
    proche = !!moi && Math.hypot(moi.x - t.x, moi.z - t.z) <= PORTEE;
    indice.hidden = !(proche && attente) || !offre.hidden;

    if (suivi !== id) lisse.set(t.x, t.y, t.z);
    suivi = id;
    const k = 1 - Math.exp((-15 * dtMs) / 1000);
    Vector3.LerpToRef(lisse, proj.set(t.x, t.y + 2.2, t.z), k, lisse);
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(lisse, Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    const echelle = largeurCanevas() / w;
    bulle.hidden = !b.message || p.z < 0 || p.z > 1;
    if (bulle.textContent !== b.message) bulle.textContent = b.message;
    bulle.style.left = `${p.x * echelle}px`;
    bulle.style.top = `${p.y * echelle}px`;
  });
}
