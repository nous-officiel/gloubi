/**
 * Qualité d'affichage : mesure les images par seconde et règle ce qui coûte (résolution ici,
 * ombres et halo chez les plugins qui les ont, par l'événement `qualite:niveau`).
 *
 * Mode « auto » par défaut (voir `Regulateur` dans niveaux.ts) ; un clic sur le compteur passe à
 * haute, moyenne, basse, puis revient à auto. Le choix est gardé sur la machine.
 */
import type { ClientContext } from "@gloubi/client/context";
import { FENETRE, NIVEAUX, Regulateur } from "./niveaux.js";
import "./types.js";

const MODES = ["auto", "haute", "moyenne", "basse"] as const;
type Mode = (typeof MODES)[number];
const CLE = "gloubi.qualite";
/** Le chargement (modèles, shaders) fait ramer les premières secondes : on ne juge qu'après. */
const DEMARRAGE = 8;

const CSS = `
.ql-badge { position:absolute; left:8px; top:140px; padding:4px 10px; border-radius:14px; background:rgba(0,0,0,.55);
  color:#fff; font:12px system-ui, sans-serif; cursor:pointer; pointer-events:auto; border:1px solid #fff3; user-select:none;
  font-variant-numeric:tabular-nums; white-space:nowrap; }
.ql-badge:hover { background:rgba(0,0,0,.75); }
.ql-badge b { font-weight:700; }
.ql-badge .ql-lent { color:#ff9a8a; }
.ql-badge .ql-moyen { color:#ffd34d; }
.ql-badge .ql-ok { color:#8fe39a; }
`;

function lireMode(): Mode {
  try {
    const m = localStorage.getItem(CLE);
    return (MODES as readonly string[]).includes(m ?? "") ? (m as Mode) : "auto";
  } catch {
    return "auto";
  }
}

export default function setup(ctx: ClientContext) {
  const { engine } = ctx;
  let mode = lireMode();
  const regulateur = new Regulateur();
  let niveau = -1;

  const appliquer = (n: number) => {
    if (n === niveau) return;
    niveau = n;
    const v = NIVEAUX[n]!;
    engine.setHardwareScalingLevel(1 / v.resolution);
    ctx.emit("qualite:niveau", { niveau: n, nom: v.nom, ombres: v.ombres, halo: v.halo });
  };
  const niveauDuMode = () => (mode === "auto" ? regulateur.niveau : NIVEAUX.findIndex((v) => v.nom === mode));

  // --- Compteur (sur la ligne du pseudo, sinon sous le HUD du cœur). ------------------------------
  const style = document.createElement("style");
  style.textContent = CSS;
  const badge = document.createElement("div");
  badge.className = "ql-badge";
  badge.title = "Images par seconde. Clic : qualité auto, haute, moyenne ou basse.";
  ctx.ui.append(style, badge);
  badge.addEventListener("click", () => {
    try {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]!;
      localStorage.setItem(CLE, mode);
      appliquer(niveauDuMode());
      afficher();
    } catch (err) {
      console.warn("[qualite] changement de mode :", err);
    }
  });
  let ips = 0;
  const afficher = () => {
    const classe = ips < 30 ? "ql-lent" : ips < 50 ? "ql-moyen" : "ql-ok";
    const nom = NIVEAUX[niveau]?.nom ?? "";
    badge.innerHTML = `<b class="${classe}">${ips ? Math.round(ips) : "…"}</b> i/s · ${mode === "auto" ? `auto (${nom})` : nom}`;
    // Au bout de la ligne du pseudo : après le bouton plein écran s'il est là, sinon après le pseudo.
    const plein = document.getElementById("plein-ecran");
    const voisin = plein && plein.offsetParent ? plein : document.querySelector(".ps-badge:not([hidden])");
    const hud = document.getElementById("gloubi-hud");
    if (voisin instanceof HTMLElement && voisin.offsetParent) {
      const r = voisin.getBoundingClientRect();
      badge.style.left = `${Math.round(r.right + 6)}px`;
      badge.style.top = `${Math.round(r.top + (r.height - badge.offsetHeight) / 2)}px`;
    } else if (hud) {
      badge.style.left = "8px";
      badge.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 6)}px`;
    }
  };

  // --- Mesure : images comptées par fenêtre de FENETRE secondes, onglet visible seulement. -------
  let images = 0;
  let debut = performance.now();
  const ouverture = performance.now();
  appliquer(niveauDuMode());
  afficher();
  ctx.onFrame(() => {
    images++;
    const maintenant = performance.now();
    const ecoule = (maintenant - debut) / 1000;
    if (ecoule < FENETRE) return;
    const mesure = images / ecoule;
    images = 0;
    debut = maintenant;
    // Onglet caché ou fenêtre gelée (rAF suspendu) : la mesure ne veut rien dire.
    if (document.hidden || ecoule > FENETRE * 3) return;
    ips = mesure;
    if (mode === "auto" && (maintenant - ouverture) / 1000 > DEMARRAGE) appliquer(regulateur.mesure(mesure, maintenant / 1000));
    afficher();
  });
}
