/**
 * Le plein écran, comme sur une vidéo : un petit bouton discret à côté du pseudo (en haut à gauche), et la touche L.
 * Échap (géré par le navigateur) en sort aussi.
 *
 * - C'est la PAGE entière qui passe en plein écran, pas le canvas : le HUD, le chat, les panneaux
 *   des autres plugins (tous posés sur <body>) restent visibles.
 * - Souris capturée (visée) : si le passage en plein écran la libère, on la recapture tout de
 *   suite (Chrome l'autorise sans clic une fois en plein écran ; ailleurs, un clic suffit).
 * - Le canvas est remis à la taille de l'écran à chaque changement (Safari anime le passage :
 *   on le refait à l'image suivante et un peu après).
 * - Safari ancien : API préfixée `webkit`. iPhone : pas de plein écran pour une page (seulement
 *   pour une <video>), le bouton n'apparaît donc pas ; sur iPad il marche.
 * - Pourquoi L ? F11 est au navigateur, F aux bestioles, E/I/O/N/P/G/B/C/V/H déjà pris.
 */
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";

type DocWebkit = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => void;
};
type ElWebkit = HTMLElement & { webkitRequestFullscreen?: (options?: FullscreenOptions) => void };

const doc = document as DocWebkit;
const racine = document.documentElement as ElWebkit;

const disponible = () =>
  !!(document.fullscreenEnabled ?? doc.webkitFullscreenEnabled) && !!(racine.requestFullscreen ?? racine.webkitRequestFullscreen);
const actif = () => !!(document.fullscreenElement ?? doc.webkitFullscreenElement);

function entrer(): Promise<void> {
  if (racine.requestFullscreen) return racine.requestFullscreen({ navigationUI: "hide" });
  racine.webkitRequestFullscreen?.();
  return Promise.resolve();
}
function sortir(): Promise<void> {
  if (document.exitFullscreen) return document.exitFullscreen();
  doc.webkitExitFullscreen?.();
  return Promise.resolve();
}

/** Vrai si l'utilisateur tape dans un champ (chat, pseudo…) : la touche L est alors une lettre. */
const enTrainDeTaper = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

// Icônes à la manière des lecteurs vidéo : quatre coins vers l'extérieur, puis vers l'intérieur.
const ICONE_ENTRER =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
const ICONE_SORTIR =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>';

export default function setup(ctx: ClientContext) {
  if (!disponible()) {
    ctx.log("plein écran indisponible sur ce navigateur (iPhone, ou page dans un cadre) : pas de bouton");
    return;
  }

  const style = document.createElement("style");
  style.textContent = `
    #plein-ecran {
      position: absolute; left: 8px; top: 140px; width: 28px; height: 26px; padding: 0;
      display: flex; align-items: center; justify-content: center; border: 1px solid #fff3; border-radius: 14px;
      background: rgba(0,0,0,.55); color: #fff; opacity: .6; cursor: pointer;
      transition: opacity .15s, background .15s, transform .15s;
      -webkit-tap-highlight-color: transparent;
    }
    #plein-ecran:hover, #plein-ecran:focus-visible { opacity: 1; background: rgba(0,0,0,.6); transform: scale(1.08); }
    #plein-ecran:active { transform: scale(.94); }
    #plein-ecran svg { display: block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
  `;
  document.head.append(style);

  const bouton = document.createElement("button");
  bouton.id = "plein-ecran";
  bouton.type = "button";
  ctx.ui.append(bouton);

  const afficher = () => {
    const a = actif();
    bouton.innerHTML = a ? ICONE_SORTIR : ICONE_ENTRER;
    bouton.title = a ? "Quitter le plein écran (L ou Échap)" : "Plein écran (L)";
    bouton.setAttribute("aria-label", bouton.title);
    bouton.setAttribute("aria-pressed", String(a));
  };
  afficher();

  // Où le poser : le coin bas-droit des vidéos est déjà pris (notes, bestioles, chat), alors il se
  // range dans la colonne du HUD, juste à droite de l'étiquette du pseudo (ou sous le HUD sans elle).
  const placer = () => {
    try {
      const pseudo = document.querySelector(".ps-badge:not([hidden])");
      const hud = document.getElementById("gloubi-hud");
      const r = pseudo?.getBoundingClientRect();
      if (r && r.width > 0) {
        bouton.style.left = `${Math.round(r.right + 6)}px`;
        bouton.style.top = `${Math.round(r.top + (r.height - bouton.offsetHeight) / 2)}px`;
      } else if (hud) {
        bouton.style.left = "8px";
        bouton.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 6)}px`;
      }
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  };
  // Avec le plugin ecran, il est rangé dans la barre du haut : plus rien à calculer.
  const rangement = { el: bouton as HTMLElement, zone: "outils" as const, ordre: 20, place: false };
  ctx.emit("ecran:placer", rangement);
  if (!rangement.place) {
    placer();
    setInterval(placer, 500); // le HUD se déplie, le pseudo change : pas besoin de plus souvent
  }

  // La souris capturée avant le basculement, pour la reprendre s'il l'a libérée.
  let capture: Element | null = null;

  // Un basculement en cours (l'animation dure un instant) : un second appui l'annulerait à moitié.
  let enCours = false;
  const basculer = () => {
    if (enCours) return;
    enCours = true;
    // Filet : une promesse qui ne se résout jamais (vu sous Linux sans gestionnaire de fenêtres)
    // ne doit pas bloquer la touche pour toujours.
    setTimeout(() => (enCours = false), 1500);
    capture = document.pointerLockElement;
    (actif() ? sortir() : entrer())
      .catch((err: unknown) => {
        // Refusé (pas de geste de l'utilisateur, cadre sans « allowfullscreen »…) : rien de grave.
        ctx.log("plein écran refusé :", err instanceof Error ? err.message : err);
      })
      .finally(() => (enCours = false));
  };

  const recadrer = () => {
    try {
      ctx.engine.resize();
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  };

  const changement = () => {
    try {
      afficher();

  // Où le poser : le coin bas-droit des vidéos est déjà pris (notes, bestioles, chat), alors il se
  // range dans la colonne du HUD, juste à droite de l'étiquette du pseudo (ou sous le HUD sans elle).
  const placer = () => {
    try {
      const pseudo = document.querySelector(".ps-badge:not([hidden])");
      const hud = document.getElementById("gloubi-hud");
      const r = pseudo?.getBoundingClientRect();
      if (r && r.width > 0) {
        bouton.style.left = `${Math.round(r.right + 6)}px`;
        bouton.style.top = `${Math.round(r.top + (r.height - bouton.offsetHeight) / 2)}px`;
      } else if (hud) {
        bouton.style.left = "8px";
        bouton.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 6)}px`;
      }
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  };
  placer();
  setInterval(placer, 500); // le HUD se déplie, le pseudo change : pas besoin de plus souvent
      recadrer();
      requestAnimationFrame(recadrer);
      setTimeout(recadrer, 300); // Safari : la taille finale arrive après l'animation
      const avant = capture;
      capture = null;
      if (avant && avant.isConnected && document.pointerLockElement !== avant) {
        // Un léger délai : sur macOS, la capture échoue tant que l'animation du plein écran court.
        setTimeout(() => {
          try {
            if (document.pointerLockElement) return;
            void Promise.resolve((avant as HTMLElement).requestPointerLock()).catch(() => {});
          } catch {
            // refusée : un clic dans le jeu la reprendra
          }
        }, 120);
      }
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  };
  document.addEventListener("fullscreenchange", changement);
  document.addEventListener("webkitfullscreenchange", changement);

  // Le clic sur le bouton ne doit pas atteindre le jeu (tir, capture de la souris…).
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "touchstart"]) {
    bouton.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  }
  bouton.addEventListener("click", (e) => {
    try {
      e.stopPropagation();
      basculer();
      bouton.blur(); // Espace / Entrée doivent revenir au jeu (saut, chat), pas re-cliquer le bouton
      ctx.canvas.focus();
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  });

  window.addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyL" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || enTrainDeTaper()) return;
      e.preventDefault();
      basculer();
    } catch (err) {
      console.error("[plein-ecran]", err);
    }
  });
}
