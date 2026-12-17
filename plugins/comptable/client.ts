/**
 * Le cabinet comptable, côté client : près du kiosque, touche E ouvre la fenêtre du cabinet
 * (embaucher, licencier, ce qu'elle a fait) ; une bulle au-dessus de la comptable ; une ligne
 * d'état ; les annonces. La comptable et le kiosque sont des `shape` (plugin render).
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { CABINET, CABINET_NOM, euros, NOM, PORTEE, REGLAGES, ttc } from "./regles.js";
import "./types.js";

const CSS = `
.cb [hidden] { display:none !important; }
.cb-bulle { position:absolute; transform:translate(-50%,-100%); max-width:300px; padding:6px 10px; border-radius:10px; background:#f4ecff; color:#2a1a33;
  font:600 13px/1.3 Georgia, serif; box-shadow:0 2px 8px #0008; pointer-events:none; border:1px solid #8e6bab; }
.cb-bulle::after { content:""; position:absolute; left:50%; bottom:-8px; margin-left:-8px; border:8px solid transparent; border-bottom:0; border-top-color:#f4ecff; }
.cb-indice { position:absolute; left:50%; bottom:26%; transform:translateX(-50%); padding:6px 14px; border-radius:6px; background:#2a1a33e6; color:#e3c8ff;
  font:600 14px system-ui, sans-serif; border:1px solid #8e6bab; pointer-events:none; }
.cb-annonce { position:absolute; top:230px; left:50%; transform:translateX(-50%); max-width:min(760px,90vw); padding:8px 16px; border-radius:6px; background:#2a1a33;
  color:#fff; font:600 14px/1.35 system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center; pointer-events:none; border:1px solid #8e6bab; }
.cb-annonce.succes { background:#1f4d33; } .cb-annonce.echec { background:#6b1010; } .cb-annonce.alerte { background:#5c4200; }
.cb-etat { position:absolute; left:12px; bottom:44px; padding:4px 10px; border-radius:5px; background:#2a1a33e0; color:#fff; font:12px system-ui, sans-serif;
  pointer-events:none; border:1px solid #8e6bab; }
.cb-etat.alerte { background:#6b1010e8; }
.cb-fen { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(560px,94vw); max-height:88vh; overflow:auto; padding:16px 18px;
  background:#fbf8ff; color:#2a1a33; font:14px/1.45 Georgia, serif; border:3px double #6d4c7d; border-radius:8px; box-shadow:0 10px 40px #000c; pointer-events:auto; }
.cb-fen h3 { margin:0 0 2px; font:700 19px Georgia, serif; color:#4b2c5e; } .cb-fen .sous { font-size:12px; color:#777; margin-bottom:10px; }
.cb-fen ul { margin:6px 0 10px; padding-left:20px; } .cb-fen li { margin:2px 0; }
.cb-fen .journal { max-height:180px; overflow:auto; font:12px ui-monospace, Menlo, monospace; background:#f1eaf8; border-radius:4px; padding:6px 8px; }
.cb-fen .btns { display:flex; gap:8px; justify-content:flex-end; margin-top:12px; }
.cb-fen button { padding:7px 12px; border-radius:5px; border:0; font:600 13px system-ui, sans-serif; cursor:pointer; }
.cb-fen .oui { background:#2e7d32; color:#fff; } .cb-fen .non { background:#c62828; color:#fff; } .cb-fen .fermer { background:#ddd; }
.cb-fen button:disabled { opacity:.5; cursor:default; }
.cb-fen .msg { min-height:1.2em; font-size:12px; color:#2e7d32; } .cb-fen .msg.ko { color:#b3121f; } .cb-fen .ko { color:#b3121f; } .cb-fen .ok { color:#2e7d32; }
`;

const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const minutes = (s: number) => `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`;
type Cabinet = { embauche: boolean; dans: number; taches: number; impayes: number; solde: number };

export default function setup(ctx: ClientContext) {
  const racine = el("div", "cb");
  const style = el("style");
  style.textContent = CSS;
  const bulle = el("div", "cb-bulle");
  const indice = el("div", "cb-indice", `E : ${CABINET_NOM}`);
  const annonce = el("div", "cb-annonce");
  const etatEl = el("div", "cb-etat");
  const fen = el("div", "cb-fen");
  bulle.hidden = indice.hidden = annonce.hidden = etatEl.hidden = fen.hidden = true;
  racine.append(style, bulle, indice, annonce, etatEl, fen);
  ctx.ui.append(racine);
  // Rangés par le plugin ecran : l'indice en zone d'action, l'état du contrat dans « En cours ».
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  ctx.emit("ecran:placer", { el: etatEl, zone: "encours" });

  let journal: Array<{ date: string; texte: string }> = [];
  let finAnnonce = 0;
  ctx.onMessage<typeof journal>("journal", (j) => {
    journal = j;
    if (!fen.hidden) remplir();
  });
  ctx.onMessage<{ texte: string; type: string }>("annonce", ({ texte, type }) => {
    const ton = type === "succes" ? ("ok" as const) : type === "echec" ? ("alerte" as const) : type === "alerte" ? ("info" as const) : ("neutre" as const);
    const n = { texte, icone: "🧮", ton, duree: 9, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `cb-annonce ${type}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 9000;
  });

  // ---------------------------------------------------------------- la fenêtre
  const corps = el("div");
  const msg = el("div", "msg");
  const embaucher = el("button", "oui", `Embaucher ${NOM}`) as HTMLButtonElement;
  const licencier = el("button", "non", "Se séparer d'elle") as HTMLButtonElement;
  const fermerBtn = el("button", "fermer", "Fermer (Échap)") as HTMLButtonElement;
  const btns = el("div", "btns");
  btns.append(fermerBtn, licencier, embaucher);
  fen.append(el("h3", "", `🧮 ${CABINET_NOM}`), el("div", "sous", `${NOM}, expert-comptable diplômée. Bilans, TVA, clôtures. Discrétion assurée.`), corps, msg, btns);
  embaucher.onclick = () => ctx.send("embaucher", {});
  licencier.onclick = () => ctx.send("licencier", {});
  const fermer = () => {
    fen.hidden = true;
    ctx.canvas.focus();
  };
  fermerBtn.onclick = fermer;
  ctx.onMessage<{ ok: boolean; texte: string }>("reponse", ({ ok, texte }) => {
    msg.textContent = texte;
    msg.className = `msg${ok ? "" : " ko"}`;
  });

  const cabinet = (): Cabinet | undefined => {
    let c: Cabinet | undefined;
    for (const [, v] of ctx.component("cabinet").entries()) c = v;
    return c;
  };
  let rempliPour = "";
  function remplir() {
    const c = cabinet();
    const cle = JSON.stringify([c?.embauche, c?.impayes, Math.floor((c?.solde ?? 0) / 100), c?.taches, journal.length, journal[0]?.date]);
    if (cle === rempliPour) return;
    rempliPour = cle;
    const assez = !!c && c.solde >= REGLAGES.seuil;
    const liste = el("ul");
    for (const t of [
      "liquide la TVA chaque mois et la reverse (44551 / 512) ;",
      "apure le compte d'attente 471 (écarts en charges ou produits divers) ;",
      "paie les amendes du contrôleur fiscal (447 / 512) ;",
      "passe les dotations aux amortissements et clôture les exercices terminés.",
    ])
      liste.append(el("li", "", t));
    const elements: Node[] = [];
    if (!c?.embauche) {
      elements.push(
        el("div", "", "Votre compta est un champ de bataille ? Confiez-la-nous. Toutes les 45 secondes, notre experte :"),
        liste,
        el("div", "", `Honoraires : ${euros(REGLAGES.honoraires)} HT (${euros(ttc())} TTC) à l'embauche puis toutes les ${Math.round(REGLAGES.periode / 60)} minutes, prélevés sur le 512. Deux factures impayées et elle démissionne.`),
        el("div", assez ? "ok" : "ko", `Condition : au moins ${euros(REGLAGES.seuil)} à la banque. Solde du 512 : ${euros(c?.solde ?? 0)}.${assez ? "" : " Encore un peu de chiffre d'affaires…"}`),
      );
    } else {
      elements.push(
        el("div", "ok", `${NOM} travaille pour vous : ${c.taches} régularisation${c.taches > 1 ? "s" : ""} depuis son arrivée.`),
        el("div", c.impayes ? "ko" : "", `Prochaine facture (${euros(ttc())} TTC) dans ${minutes(c.dans)}.${c.impayes ? ` ⚠️ ${c.impayes} facture impayée.` : ""} Solde du 512 : ${euros(c.solde)}.`),
      );
    }
    if (journal.length) {
      const j = el("div", "journal");
      for (const l of journal) j.append(el("div", "", `${new Date(l.date).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}  ${l.texte}`));
      elements.push(el("div", "sous", "Dernières interventions"), j);
    }
    corps.replaceChildren(...elements);
    embaucher.hidden = !!c?.embauche;
    embaucher.disabled = !assez;
    licencier.hidden = !c?.embauche;
  }

  let proche = false;
  window.addEventListener("keydown", (e) => {
    try {
      if (!fen.hidden && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      if (!fen.hidden) return fermer();
      if (!proche) return;
      e.preventDefault();
      msg.textContent = "";
      rempliPour = "";
      remplir();
      fen.hidden = false;
    } catch (err) {
      console.error("[comptable]", err);
    }
  });

  // ---------------------------------------------------------------- à chaque image
  const proj = new Vector3();
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame(() => {
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !(finAnnonce = 0);
    const moi = ctx.component("transform").get(ctx.selfId);
    proche = !!moi && Math.hypot(moi.x - CABINET.x, moi.z - CABINET.z) <= PORTEE && Math.abs(moi.y) < 4;
    indice.hidden = !proche || !fen.hidden;
    if (!fen.hidden) {
      if (moi && Math.hypot(moi.x - CABINET.x, moi.z - CABINET.z) > PORTEE + 4) fermer();
      else remplir();
    }

    const c = cabinet();
    const texte = c?.embauche ? `🧮 ${NOM} : ${c.taches} régularisation${c.taches > 1 ? "s" : ""} · facture dans ${minutes(c.dans)}${c.impayes ? ` · ⚠️ ${c.impayes} impayée` : ""}` : "";
    etatEl.hidden = !texte;
    if (texte && etatEl.textContent !== texte) etatEl.textContent = texte;
    etatEl.className = `cb-etat${c?.impayes ? " alerte" : ""}`;
    etatEl.dataset.ecranTon = c?.impayes ? "alerte" : "neutre";

    // La bulle au-dessus de la comptable.
    let trouve: [string, { message: string }] | undefined;
    for (const e of ctx.component("comptable").entries()) trouve = e;
    const t = trouve ? (ctx.pose(trouve[0]) ?? ctx.component("transform").get(trouve[0])) : undefined;
    if (!trouve || !t || !trouve[1].message || !moi || Math.hypot(moi.x - t.x, moi.z - t.z) > 25) {
      bulle.hidden = true;
      return;
    }
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(proj.set(t.x, t.y + 2.1, t.z), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    const echelle = largeurCanevas() / w;
    bulle.hidden = p.z < 0 || p.z > 1;
    if (bulle.textContent !== trouve[1].message) bulle.textContent = trouve[1].message;
    bulle.style.left = `${p.x * echelle}px`;
    bulle.style.top = `${p.y * echelle}px`;
  });
}
