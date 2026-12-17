/**
 * Côté client : le bulletin de paie (à chaque paie), une annonce quand quelqu'un
 * se met en grève, une pancarte « EN GRÈVE » au-dessus des grévistes, et une
 * petite ligne « on te doit X € » quand ton salaire n'est pas versé.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type { Bulletin } from "./types.js";
import "./types.js";

const CSS = `
.sal-bulletin { position:absolute; right:12px; top:76px; width:min(300px,80vw); padding:10px 12px; background:#fbfbf7; color:#222;
  font:12px/1.45 ui-monospace, Menlo, monospace; border:1px solid #999; box-shadow:0 4px 16px #0009; z-index:4; pointer-events:none; }
.sal-bulletin h4 { margin:0 0 4px; font:700 13px system-ui, sans-serif; text-transform:uppercase; letter-spacing:.5px; }
.sal-bulletin .l { display:flex; justify-content:space-between; } .sal-bulletin .dim { color:#777; }
.sal-bulletin .net { border-top:1px dashed #888; margin-top:4px; padding-top:4px; font-weight:700; font-size:13px; }
.sal-annonce { position:absolute; top:110px; left:50%; transform:translateX(-50%); padding:7px 14px; border-radius:6px; background:#c62828;
  color:#fff; font:700 14px system-ui, sans-serif; box-shadow:0 2px 12px #000a; pointer-events:none; z-index:6; }
.sal-annonce.reprise { background:#2e7d32; }
.sal-du { position:absolute; left:50%; bottom:14px; transform:translateX(-50%); padding:4px 10px; border-radius:5px; background:rgba(12,26,51,.85);
  color:#fff; font:12px system-ui, sans-serif; pointer-events:none; }
.sal-du.greve { background:rgba(150,20,20,.92); font-weight:700; }
.sal-du b { color:#ffd34d; } .sal-du .dette { color:#ff9a9a; }
.sal-pancarte { position:absolute; transform:translate(-50%,-100%); padding:2px 8px; background:#fff; color:#c62828; border:2px solid #c62828;
  font:900 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; box-shadow:0 2px 6px #0007; }
[hidden].sal-bulletin, [hidden].sal-annonce, [hidden].sal-du { display:none; }
`;

const euros = (c: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100)} €`;
const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const ligne = (libelle: string, montant: string, className = "") => {
  const l = el("div", `l ${className}`);
  l.append(el("span", "", libelle), el("span", "", montant));
  return l;
};

export default function setup(ctx: ClientContext) {
  const style = el("style");
  style.textContent = CSS;
  const bulletin = el("div", "sal-bulletin");
  const annonce = el("div", "sal-annonce");
  const du = el("div", "sal-du");
  const pancartes = el("div");
  pancartes.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
  bulletin.hidden = annonce.hidden = du.hidden = true;
  ctx.ui.append(style, pancartes, bulletin, annonce, du);
  // Avec le plugin ecran : le salaire dans « En cours », bulletins et annonces en notifications.
  ctx.emit("ecran:placer", { el: du, zone: "encours", ordre: 10, ton: "ok" });
  let finBulletin = 0;
  let finAnnonce = 0;

  ctx.onMessage<Bulletin>("bulletin", (b) => {
    const n = {
      icone: "💶", titre: "Bulletin de paie", ton: "ok" as const, duree: 9, vue: false,
      texte: `${b.nom} · brut ${euros(b.brut)} · net à payer ${euros(b.net)} (versé par les comptables dans GloubiCompta)`,
    };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    bulletin.replaceChildren(
      el("h4", "", "Bulletin de paie"),
      el("div", "dim", `${b.nom} · ${new Date().toLocaleString("fr-FR")}`),
      ligne(`Présence (${b.minutes.toLocaleString("fr-FR")} min)`, ""),
      ligne("Salaire brut", euros(b.brut)),
      ligne("Cotisations salariales", `− ${euros(b.salariales)}`),
      ligne("Net à payer", euros(b.net), "net"),
      ligne("Coût employeur", euros(b.brut + b.patronales), "dim"),
      el("div", "dim", "Versement par les comptables : GloubiCompta, assistant « Versement de salaire »."),
    );
    bulletin.hidden = false;
    finBulletin = performance.now() + 12_000;
  });

  const annoncer = (texte: string, reprise = false) => {
    const n = { texte, ton: reprise ? ("ok" as const) : ("alerte" as const), duree: 7, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `sal-annonce${reprise ? " reprise" : ""}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 7000;
  };
  ctx.onMessage<{ nom: string; greve: boolean; du: number; motif: string }>("greve", ({ nom, greve, du: montant, motif }) => {
    if (motif === "volontaire") annoncer(greve ? `✊ ${nom} débraye ! Grève spontanée : il ne bosse plus.` : `🛠️ ${nom} met fin à sa grève et reprend le travail.`, !greve);
    else annoncer(greve ? `✊ ${nom} se met en grève ! On lui doit ${euros(montant)}. Comptables, versez les salaires !` : `🛠️ ${nom} a été payé et reprend le travail.`, !greve);
  });
  ctx.onMessage<{ texte: string }>("info", ({ texte }) => annoncer(texte));

  // Touche G : faire grève / reprendre le travail.
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyG" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a as HTMLElement | null)?.isContentEditable) return;
      ctx.send("greve", {});
    } catch (err) {
      console.error("[salaires]", err);
    }
  });

  const proj = new Vector3();
  // Largeur CSS du canevas, relue seulement après un redimensionnement : la lire à chaque image
  // force le navigateur à recalculer la mise en page (coûteux, voir la trace de perf).
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  const largeurCanevas = () => (largeurCss ||= ctx.canvas.clientWidth);
  ctx.onFrame(() => {
    const t = performance.now();
    if (finBulletin && t > finBulletin) bulletin.hidden = !(finBulletin = 0);
    if (finAnnonce && t > finAnnonce) annonce.hidden = !(finAnnonce = 0);

    const salaries = ctx.component("salarie");
    const moi = salaries.get(ctx.selfId);
    du.hidden = !moi;
    if (moi) {
      const resume = !moi.greve
        ? `💶 Salaire : <b>${euros(moi.enCours)}</b> brut gagnés · paie dans ${Math.floor(moi.paieDans / 60)} min ${String(moi.paieDans % 60).padStart(2, "0")} · cumul ${euros(moi.brutCumule)}` +
          (moi.du > 0 ? ` · <span class="dette">pas encore versé : ${euros(moi.du)}</span>` : "") +
          " · <b>G</b> : faire grève"
        : moi.motif === "volontaire"
          ? "✊ EN GRÈVE (spontanée) : tu ne gagnes rien. <b>G</b> : reprendre le travail"
          : `✊ EN GRÈVE : on te doit ${euros(moi.du)}. Tu ne gagnes plus rien tant que les comptables ne t'ont pas payé.`;
      if (du.dataset.r !== resume) {
        du.dataset.r = resume;
        du.innerHTML = resume; // uniquement des montants formatés, aucun texte venant des joueurs
        du.className = `sal-du${moi.greve ? " greve" : ""}`;
        du.dataset.ecranTon = moi.greve ? "alerte" : "ok";
      }
    }

    // Pancartes au-dessus des grévistes.
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const echelle = largeurCanevas() / w;
    const vue = ctx.camera.viewport.toGlobal(w, h);
    const transforms = ctx.component("transform");
    let n = 0;
    for (const [id, s] of salaries.entries()) {
      const tr = ctx.pose(id) ?? transforms.get(id); // là où il est dessiné
      if (!s.greve || !tr) continue;
      const p = Vector3.Project(proj.set(tr.x, tr.y + 1.1, tr.z), Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), vue);
      if (p.z < 0 || p.z > 1) continue;
      const pancarte = (pancartes.children[n++] as HTMLElement | undefined) ?? pancartes.appendChild(el("div", "sal-pancarte", "✊ EN GRÈVE"));
      pancarte.style.left = `${p.x * echelle}px`;
      pancarte.style.top = `${p.y * echelle}px`;
    }
    while (pancartes.childElementCount > n) pancartes.lastElementChild!.remove();
  });
}
