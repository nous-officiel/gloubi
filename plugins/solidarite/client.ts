/**
 * Côté client : « P : payer X en gloubis » quand on est à côté d'un gréviste pour impayés,
 * une ligne d'aide pour le gréviste lui-même, et les annonces (activité partielle, solidarité).
 */
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type {} from "../salaires/types.js";
import { REGLAGES, euros } from "./regles.js";

const CSS = `
.soli-invite, .soli-aide { position:absolute; left:50%; transform:translateX(-50%); padding:4px 10px; border-radius:5px;
  font:12px system-ui, sans-serif; color:#fff; pointer-events:none; white-space:nowrap; }
.soli-invite { bottom:100px; background:rgba(46,125,50,.92); font-weight:700; }
.soli-aide { bottom:100px; background:rgba(12,26,51,.85); }
.soli-invite b, .soli-aide b { color:#ffd34d; }
.soli-annonce { position:absolute; top:215px; left:50%; transform:translateX(-50%); padding:7px 14px; border-radius:6px; background:#2e7d32;
  color:#fff; font:700 14px system-ui, sans-serif; box-shadow:0 2px 12px #000a; pointer-events:none; z-index:6; max-width:80vw; text-align:center; }
.soli-annonce.non { background:#8d4b00; }
[hidden].soli-invite, [hidden].soli-aide, [hidden].soli-annonce { display:none; }
`;

const el = (tag: string, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

export default function setup(ctx: ClientContext) {
  const style = el("style");
  style.textContent = CSS;
  const invite = el("div", "soli-invite");
  const aide = el("div", "soli-aide");
  const annonce = el("div", "soli-annonce");
  invite.hidden = aide.hidden = annonce.hidden = true;
  ctx.ui.append(style, invite, aide, annonce);
  let finAnnonce = 0;
  /** Le gréviste à côté de moi, s'il y en a un. */
  let cible: string | undefined;

  ctx.emit("ecran:placer", { el: invite, zone: "action" });
  ctx.emit("ecran:placer", { el: aide, zone: "encours", ton: "info" });
  const annoncer = (texte: string, ok = true) => {
    const n = { texte, ton: ok ? ("ok" as const) : ("info" as const), duree: 7, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `soli-annonce${ok ? "" : " non"}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 7000;
  };
  ctx.onMessage<{ texte: string }>("annonce", ({ texte }) => annoncer(texte));
  ctx.onMessage<{ ok: boolean; message: string }>("reponse", ({ ok, message }) => {
    if (!ok) annoncer(message, false);
  });
  ctx.onMessage<{ montant: number; reste: number }>("allocation", ({ montant, reste }) =>
    annoncer(`🏛️ La banque est vide : l'État te verse ${euros(montant)} d'activité partielle.${reste > 0 ? ` On te doit encore ${euros(reste)}.` : ""}`),
  );

  // Touche P : payer le gréviste d'à côté en gloubis.
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyP" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !cible) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a as HTMLElement | null)?.isContentEditable) return;
      ctx.send("payer", { id: cible });
    } catch (err) {
      console.error("[solidarite]", err);
    }
  });

  ctx.onFrame(() => {
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !(finAnnonce = 0);
    const salaries = ctx.component("salarie");
    const moi = salaries.get(ctx.selfId);
    const ici = ctx.pose(ctx.selfId) ?? ctx.component("transform").get(ctx.selfId);

    // Le gréviste pour impayés le plus proche, à portée.
    cible = undefined;
    let meilleur = REGLAGES.portee;
    if (ici) {
      for (const [id, s] of salaries.entries()) {
        if (id === ctx.selfId || !s.greve || s.motif !== "impaye" || s.du <= 0) continue;
        const t = ctx.pose(id) ?? ctx.component("transform").get(id);
        if (!t) continue;
        const d = Math.hypot(t.x - ici.x, t.z - ici.z);
        if (d <= meilleur) [meilleur, cible] = [d, id];
      }
    }
    const texte = cible
      ? `🤝 <b>P</b> : payer ${ctx.component("player").get(cible)?.name ?? "ce gréviste"} en gloubis de la marmite (${euros(salaries.get(cible)!.du)})`
      : "";
    if (invite.dataset.t !== texte) {
      invite.dataset.t = texte;
      invite.textContent = "";
      if (texte) {
        // Le nom vient d'un joueur : on l'insère en texte, jamais en HTML.
        const nom = ctx.component("player").get(cible!)?.name ?? "ce gréviste";
        invite.append("🤝 ", el("b", "", "P"), ` : payer ${nom} en gloubis de la marmite (${euros(salaries.get(cible!)!.du)})`);
      }
      invite.hidden = !texte;
    }

    const enGreve = !!moi?.greve && moi.motif === "impaye";
    aide.hidden = !enGreve || !!cible;
    if (enGreve && !aide.dataset.ok) {
      aide.dataset.ok = "1";
      aide.replaceChildren(
        `🏛️ Banque vide ? L'État te verse l'activité partielle toutes les ${REGLAGES.intervalle} s. Un camarade peut aussi te payer en gloubis (`,
        el("b", "", "P"),
        " à côté de toi).",
      );
    }
  });
}
