/**
 * Côté client : une alerte quand le contrôleur arrive, une bulle de dialogue
 * au-dessus de sa tête, et le procès-verbal (verdict) à la fin de l'examen.
 * Le bonhomme lui-même (modèle 3D animé) est dans modele.ts.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { setupModele } from "./modele.js";
import type { Verdict } from "./server.js";
import "./types.js";

const CSS = `
.cf-alerte { position:absolute; top:64px; left:50%; transform:translateX(-50%); padding:8px 16px; border-radius:6px;
  background:#b00020; color:#fff; font:700 15px system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center;
  animation:cf-clignote 1s steps(2) infinite; pointer-events:none; z-index:6; }
.cf-alerte.examen { background:#7a4a00; animation:none; }
.cf-alerte[hidden], .cf-bulle[hidden], .cf-pv[hidden] { display:none; }
@keyframes cf-clignote { 50% { background:#ff2d4a; } }
.cf-bulle { position:absolute; transform:translate(-50%,-100%); max-width:260px; padding:6px 10px; border-radius:10px;
  background:#fffef5; color:#222; font:600 13px/1.3 system-ui, sans-serif; box-shadow:0 2px 8px #0008; pointer-events:none; }
.cf-bulle::after { content:""; position:absolute; left:50%; bottom:-8px; margin-left:-8px; border:8px solid transparent; border-bottom:0; border-top-color:#fffef5; }
.cf-pv { position:absolute; right:16px; top:50%; transform:translateY(-50%); width:min(420px,90vw); padding:12px 14px 10px;
  background:#f4efe0; color:#222; font:13px/1.4 Georgia, serif; border:2px solid #555; box-shadow:0 6px 24px #000a; z-index:6; }
.cf-pv h3 { margin:0 0 2px; font:700 15px Georgia, serif; text-transform:uppercase; letter-spacing:1px; }
.cf-pv .sous { font-size:11px; color:#666; margin-bottom:8px; }
.cf-pv li { margin:4px 0; } .cf-pv li i { color:#555; display:block; }
.cf-pv .tot { margin-top:8px; padding-top:6px; border-top:1px dashed #888; font-weight:700; font-size:15px; }
.cf-pv .tampon { position:absolute; right:26px; top:40px; transform:rotate(-14deg); border:3px solid #b00020; color:#b00020;
  padding:2px 8px; font:900 18px system-ui; opacity:.75; }
.cf-pv .dim { font-size:11px; color:#555; margin-top:4px; }
.cf-pv button { position:absolute; top:4px; right:8px; border:0; background:none; font-size:18px; cursor:pointer; }
`;

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

export default function setup(ctx: ClientContext) {
  setupModele(ctx);
  const style = el("style");
  style.textContent = CSS;
  const alerte = el("div", "cf-alerte");
  const bulle = el("div", "cf-bulle");
  const pv = el("div", "cf-pv");
  alerte.hidden = bulle.hidden = pv.hidden = true;
  ctx.ui.append(style, alerte, bulle, pv);
  // Rangée par le plugin ecran : l'alerte dans « En cours », et une notification quand il arrive.
  ctx.emit("ecran:placer", { el: alerte, zone: "encours", ton: "alerte" });
  let phaseAvant = "";

  let masquerPv = 0;
  ctx.onMessage<Verdict>("verdict", (v) => {
    const fermer = el("button", "", "×");
    fermer.onclick = () => void (pv.hidden = true);
    const liste = el("ul");
    for (const l of v.lignes) {
      const li = el("li", "", `${l.constat}${l.amende ? ` : ${euros(l.amende)}` : ""}`);
      li.append(el("i", "", `« ${l.replique} »`));
      liste.append(li);
    }
    pv.replaceChildren(
      fermer,
      el("h3", "", "Procès-verbal de contrôle"),
      el("div", "sous", `Direction générale des finances gloubiques · ${new Date().toLocaleString("fr-FR")}`),
      v.lignes.length ? liste : el("p", "", "Aucune infraction constatée. L'administration est déçue."),
      el("div", "tot", v.total ? `Total des amendes : ${euros(v.total)}` : "Amende : néant"),
      v.total ? el("div", "dim", v.enregistree ? "Passée en comptabilité (6712 / 447). À régler en banque : 447 au débit, 512 au crédit." : `Impossible de la passer en compta (${v.erreur ?? "?"}).`) : el("span"),
      el("div", "tampon", v.total ? "AMENDE" : "CONFORME"),
    );
    pv.hidden = false;
    masquerPv = performance.now() + 20_000;
  });

  const proj = new Vector3();
  const lisse = new Vector3();
  let suivi: string | undefined;
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame((dtMs) => {
    if (masquerPv && performance.now() > masquerPv) {
      pv.hidden = true;
      masquerPv = 0;
    }
    // Un seul contrôleur à la fois en pratique : on prend le premier.
    let trouve: [string, { phase: string; message: string }] | undefined;
    for (const e of ctx.component("controleur").entries()) {
      trouve = e;
      break;
    }
    const t = trouve ? (ctx.pose(trouve[0]) ?? ctx.component("transform").get(trouve[0])) : undefined; // là où il est dessiné
    if (!trouve || !t) {
      alerte.hidden = bulle.hidden = true;
      suivi = undefined;
      return;
    }
    const [id, c] = trouve;
    if (c.phase === "arrivee" && phaseAvant !== "arrivee") ctx.emit("ecran:notif", { icone: "🚨", titre: "Contrôle fiscal !", texte: "L'inspecteur se dirige vers le service compta.", ton: "alerte" });
    phaseAvant = c.phase;
    alerte.dataset.ecranTon = c.phase === "examen" ? "info" : "alerte";
    alerte.hidden = c.phase !== "arrivee" && c.phase !== "examen";
    alerte.className = `cf-alerte${c.phase === "examen" ? " examen" : ""}`;
    const texteAlerte =
      c.phase === "examen" ? "🔍 Le contrôleur épluche vos comptes…" : "🚨 CONTRÔLE FISCAL ! L'inspecteur se dirige vers le service compta. Vite, mettez vos comptes en ordre !";
    if (alerte.textContent !== texteAlerte) alerte.textContent = texteAlerte;

    // Bulle au-dessus de sa tête (position lissée comme le fait render).
    if (suivi !== id) lisse.set(t.x, t.y, t.z);
    suivi = id;
    const k = 1 - Math.exp((-15 * dtMs) / 1000);
    Vector3.LerpToRef(lisse, proj.set(t.x, t.y + 1.4, t.z), k, lisse);
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(lisse, Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    const echelle = largeurCanevas() / w;
    bulle.hidden = !c.message || p.z < 0 || p.z > 1;
    if (bulle.textContent !== c.message) bulle.textContent = c.message;
    bulle.style.left = `${p.x * echelle}px`;
    bulle.style.top = `${p.y * echelle}px`;
  });
}
