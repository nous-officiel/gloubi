/**
 * Progression côté client : un badge à gauche (objectifs faits, prestige), la liste complète
 * avec la touche O, un bandeau quand un objectif tombe, et l'annonce de la relance. Et les
 * objectifs en constellations dans le ciel (voir ciel.ts).
 */
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type {} from "../son/types.js";
import { constellations } from "./ciel.js";
import type { Etat } from "./types.js";

const isTyping = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = css;
  e.textContent = text;
  return e;
}

const nombre = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: n < 10 ? 1 : 0 });
const pourcent = (e: Etat) => (e.total ? Math.floor((100 * e.faits) / e.total) : 0);

export default function setup(ctx: ClientContext) {
  let etat: Etat | undefined;
  const ciel = constellations(ctx);

  // --- Le badge (cliquable) --------------------------------------------------------------------------
  const badge = el(
    "div",
    "position:absolute;left:8px;top:42%;padding:7px 10px;border-radius:9px;background:rgba(20,14,40,.78);border:1px solid #e0b04a88;" +
      "color:#fff;font:600 13px system-ui,sans-serif;pointer-events:auto;cursor:pointer;min-width:150px;user-select:none",
  );
  badge.title = "Objectifs (touche O)";
  const badgeTitre = el("div");
  const [badgeBarre, badgeRempli] = barre();
  const badgeSous = el("div", "font-weight:400;font-size:11px;opacity:.8;margin-top:3px");
  badge.append(badgeTitre, badgeBarre, badgeSous);
  ctx.ui.appendChild(badge);
  badge.hidden = true; // vide tant que l'état n'est pas arrivé
  ctx.emit("ecran:placer", { el: badge, zone: "encours", ordre: -20, ton: "info" }); // en tête de « En cours » (plugin ecran)

  // --- La liste (touche O) ---------------------------------------------------------------------------
  const panel = el(
    "div",
    "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:min(460px,92vw);max-height:84vh;overflow:auto;display:none;" +
      "pointer-events:auto;padding:14px 16px;border-radius:12px;background:rgba(20,14,40,.95);border:2px solid #e0b04a;color:#fff;" +
      "font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)",
  );
  const tete = el("div", "display:flex;justify-content:space-between;align-items:center;gap:8px");
  const titre = el("b", "font-size:17px;color:#ffe9a8");
  const fermer = el("button", "background:none;border:none;color:#fff;font-size:18px;cursor:pointer", "✕");
  fermer.title = "Fermer (O ou Échap)";
  tete.append(titre, fermer);
  const intro = el("div", "font-size:12px;opacity:.8;margin:4px 0 8px");
  const liste = el("div", "display:flex;flex-direction:column;gap:6px");
  panel.append(tete, intro, liste);
  ctx.ui.appendChild(panel);

  const ouvrir = (v: boolean) => {
    panel.style.display = v ? "block" : "none";
    if (v) dessinerListe();
  };
  badge.addEventListener("click", () => ouvrir(panel.style.display === "none"));
  fermer.addEventListener("click", () => ouvrir(false));
  window.addEventListener("keydown", (e) => {
    if (isTyping()) return;
    if (e.code === "KeyO") ouvrir(panel.style.display === "none");
    else if (e.code === "Escape") ouvrir(false);
  });

  function barre(): [HTMLDivElement, HTMLDivElement] {
    const fond = el("div", "height:6px;margin-top:4px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden");
    const rempli = el("div", "height:100%;width:0;background:linear-gradient(90deg,#e0b04a,#ffe9a8);transition:width .4s");
    fond.appendChild(rempli);
    return [fond, rempli];
  }

  function dessinerBadge() {
    if (!etat) return;
    badge.hidden = false;
    const p = pourcent(etat);
    badgeTitre.textContent = `🏆 Objectifs ${etat.faits}/${etat.total}`;
    badgeRempli.style.width = `${p}%`;
    badgeSous.textContent = etat.bouton
      ? "100 % ! Le bouton attend sur l'Île Céleste"
      : `${p} % · prestige ${etat.prestige}${etat.prestige ? ` (difficulté ×${nombre(etat.difficulte)})` : ""} · O`;
    badge.style.borderColor = etat.bouton ? "#ff3355" : "#e0b04a88";
  }

  function dessinerListe() {
    if (!etat || panel.style.display === "none") return;
    titre.textContent = `Objectifs de la carte · prestige ${etat.prestige}`;
    intro.textContent = etat.bouton
      ? "Tout est fait ! Montez sur le bouton rouge de l'Île Céleste (3 s) pour relancer la partie au prestige suivant : objectifs à zéro, et tout devient plus dur."
      : `Communs à tous les joueurs : ce qu'un joueur fait compte pour tout le monde. À 100 %, un bouton apparaît sur l'Île Céleste. Difficulté ×${nombre(etat.difficulte)}.`;
    liste.replaceChildren();
    const tries = [...etat.objectifs].sort((a, b) => Number(a.fait) - Number(b.fait));
    for (const o of tries) {
      const ligne = el("div", `padding:7px 9px;border-radius:8px;background:${o.fait ? "rgba(224,176,74,.16)" : "rgba(255,255,255,.06)"}`);
      const haut = el("div", "display:flex;justify-content:space-between;gap:8px");
      const nom = el("b", o.fait ? "color:#ffe9a8" : "", `${o.fait ? "✓" : "○"} ${o.titre}`);
      const plugin = el("span", "font-size:10px;opacity:.55;white-space:nowrap", o.plugin);
      haut.append(nom, plugin);
      ligne.appendChild(haut);
      if (o.detail) ligne.appendChild(el("div", "font-size:12px;opacity:.75", o.detail));
      if (o.fait) {
        ligne.appendChild(el("div", "font-size:11px;opacity:.7", o.par ? `Fait par ${o.par}` : "Fait"));
      } else if (o.cible > 1) {
        const [fond, rempli] = barre();
        rempli.style.width = `${Math.min(100, (100 * o.valeur) / o.cible)}%`;
        ligne.append(fond, el("div", "font-size:11px;opacity:.7;margin-top:2px", `${nombre(o.valeur)} / ${nombre(o.cible)}${o.unite ? ` ${o.unite}` : ""}`));
      }
      liste.appendChild(ligne);
    }
  }

  // --- Annonces ---------------------------------------------------------------------------------------
  const annonce = el(
    "div",
    "position:absolute;top:20%;left:50%;transform:translateX(-50%);text-align:center;color:#ffe9a8;font:800 30px system-ui,sans-serif;" +
      "text-shadow:0 2px 12px #000;opacity:0;transition:opacity .6s;pointer-events:none;max-width:80vw",
  );
  const annonceSous = el("div", "font:500 16px system-ui,sans-serif;color:#fff;margin-top:6px");
  ctx.ui.appendChild(annonce);
  let annonceJusqua = 0;
  function annoncer(texte: string, sous: string, ms = 4500) {
    annonce.replaceChildren(document.createTextNode(texte), annonceSous);
    annonceSous.textContent = sous;
    annonce.style.opacity = "1";
    annonceJusqua = performance.now() + ms;
  }

  ctx.onMessage<Etat>("etat", (e) => {
    etat = e;
    ciel.etat(e);
    dessinerBadge();
    dessinerListe();
  });
  ctx.onMessage<{ id: string; titre: string; par: string; faits: number; total: number }>("fait", (m) => {
    ciel.eclat(m.id);
    annoncer(`🏆 ${m.titre}`, `${m.par ? `${m.par} · ` : ""}objectif ${m.faits}/${m.total}`);
    ctx.emit("son:jouer", { son: "bonus" });
  });
  ctx.onMessage("complet", () => {
    annoncer("✦ 100 % ✦", "Un bouton rouge vient de sortir sur l'Île Céleste…", 7000);
    ctx.emit("son:jouer", { son: "bonus", hauteur: 0.7 });
  });
  ctx.onMessage<{ prestige: number; par: string; duree: string }>("relance", (m) => {
    annoncer(`✦ Prestige ${m.prestige} ✦`, `${m.par} a relancé la partie (la précédente a duré ${m.duree}). Tout est plus dur.`, 8000);
    ctx.emit("son:jouer", { son: "explosion", volume: 0.6 });
  });

  ctx.onFrame(() => {
    if (annonceJusqua && performance.now() > annonceJusqua) {
      annonceJusqua = 0;
      annonce.style.opacity = "0";
    }
  });
}
