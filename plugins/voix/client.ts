/**
 * Chat vocal de proximité, côté client. On entend les joueurs proches : à plein volume de près,
 * de moins en moins fort jusqu'à 40 m, et du côté où ils se trouvent (au casque : devant, derrière).
 *
 *   M        ouvrir son micro (la première fois : une fenêtre explique, puis le navigateur demande),
 *            ensuite le couper et le rouvrir
 *   T        tenir pour parler, en mode « appuyer pour parler » (réglages)
 *   ⚙        réglages : mode, sensibilité, micro, volume des voix, et le volume de chaque joueur proche
 *
 * Écouter ne demande rien. Le micro n'est ouvert que si le joueur le décide, et la voix ne part que
 * vers les joueurs proches, directement de navigateur à navigateur (rien n'est enregistré ni ne
 * passe par le serveur du jeu). Qui parle a des barres vertes au-dessus de la tête.
 *
 * Le découpage : regles.ts (distances, volume), micro.ts (capture, détection de voix),
 * liaisons.ts (WebRTC et spatialisation), server.ts (qui est relié à qui).
 * Dans la console : `gloubiVoix.etat()` résume les liaisons en cours.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { haut } from "../physics/planete.js";
import type {} from "../son/types.js";
import { creerLiaisons } from "./liaisons.js";
import { creerMicro, type Mode, SILENCE_DB } from "./micro.js";
import { PORTEE } from "./regles.js";
import type { Config, Etat, Lien, Signal } from "./types.js";
import "./types.js";

const CLE = "gloubi:voix";
/** Hauteur du témoin au-dessus du centre de la tête : comme l'étiquette du pseudo, qu'il surmonte. */
const AU_DESSUS = 0.9;
/** Au-delà, on ne montre plus qui parle (mètres). */
const PORTEE_TEMOIN = 45;

interface Preferences {
  /** Le joueur a déjà ouvert son micro ici : on le rouvre à la prochaine visite si le navigateur l'autorise encore. */
  actif: boolean;
  coupe: boolean;
  sourd: boolean;
  mode: Mode;
  seuil: number;
  volume: number;
  appareil: string;
}
const DEFAUT: Preferences = { actif: false, coupe: false, sourd: false, mode: "voix", seuil: -48, volume: 1, appareil: "" };

const svg = (chemins: string, taille = 16) =>
  `<svg viewBox="0 0 24 24" width="${taille}" height="${taille}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${chemins}</svg>`;
const MICRO = '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>';
const BARRE = '<path d="M4 4l16 16" stroke="#ff6b5e"/>';
const ICONE_MICRO = svg(MICRO);
const ICONE_MICRO_COUPE = svg(MICRO + BARRE);
const ICONE_REGLAGES = svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>');
const CASQUE = '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>';
const ICONE_SOURD = svg(CASQUE + BARRE, 14);
const ICONE_MUET = svg(MICRO + BARRE, 14);
const ICONE_HP_COUPE = svg('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/>' + BARRE, 14);

const CSS = `
#vx-barre { position:absolute; left:8px; top:172px; display:flex; gap:4px; pointer-events:auto; font:12px system-ui, sans-serif; }
#vx-barre button { height:26px; min-width:28px; padding:0 6px; display:flex; align-items:center; justify-content:center; gap:5px;
  border:1px solid #fff3; border-radius:14px; background:rgba(0,0,0,.55); color:#fff; cursor:pointer; opacity:.75;
  transition:opacity .15s, background .15s, transform .15s, box-shadow .08s; -webkit-tap-highlight-color:transparent; font:inherit; }
#vx-barre button:hover, #vx-barre button:focus-visible { opacity:1; transform:scale(1.06); }
#vx-barre button:active { transform:scale(.95); }
#vx-barre svg { display:block; filter:drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
#vx-barre kbd, .vx-fen kbd { font:inherit; font-weight:700; color:#ffd34d; }
#vx-micro[data-etat="aucun"] { color:#fffc; }
#vx-micro[data-etat="ouvert"] { opacity:1; }
#vx-micro[data-etat="parle"] { opacity:1; background:#1f9d55; border-color:#7dffb0; }
#vx-micro[data-etat="coupe"] { opacity:1; background:rgba(110,20,20,.75); border-color:#ff6b5e88; }
#vx-micro .vx-txt { white-space:nowrap; }
.vx-fen { position:absolute; left:50%; top:46%; transform:translate(-50%,-50%); width:min(380px,92vw); max-height:86vh; overflow:auto;
  padding:14px 16px; border-radius:10px; background:rgba(16,24,44,.95); color:#fff; font:13px/1.45 system-ui, sans-serif;
  box-shadow:0 6px 30px #000a; pointer-events:auto; z-index:10; box-sizing:border-box; }
.vx-fen h3 { margin:0 0 8px; font-size:15px; display:flex; justify-content:space-between; align-items:center; }
.vx-fen h4 { margin:12px 0 4px; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:#fff9; }
.vx-fen p { margin:0 0 8px; }
.vx-fen .vx-x { border:0; background:none; color:#fff9; font-size:18px; cursor:pointer; padding:0 4px; }
.vx-fen .vx-x:hover { color:#fff; }
.vx-fen .vx-gros { width:100%; padding:9px 12px; border-radius:6px; border:0; background:#ffd34d; color:#222; font:700 14px system-ui, sans-serif; cursor:pointer; }
.vx-fen .vx-gros:hover { background:#ffe07a; }
.vx-fen .vx-gros[disabled] { opacity:.6; cursor:default; }
.vx-fen .vx-lien { border:0; background:none; color:#9cc7ff; cursor:pointer; padding:0; font:inherit; text-decoration:underline; }
.vx-fen .vx-err { color:#ff9a8a; margin-top:8px; }
.vx-fen .vx-note { color:#fff9; font-size:11.5px; }
.vx-fen label { display:flex; align-items:center; gap:8px; margin:4px 0; cursor:pointer; }
.vx-fen input[type=range] { flex:1; min-width:0; accent-color:#ffd34d; }
.vx-fen select { flex:1; min-width:0; padding:4px 6px; border-radius:5px; border:1px solid #fff4; background:#0008; color:#fff; font:inherit; }
.vx-fen .vx-ligne { display:flex; align-items:center; gap:8px; margin:4px 0; }
.vx-fen .vx-val { width:46px; white-space:nowrap; text-align:right; color:#fffb; font-variant-numeric:tabular-nums; }
.vx-jauge { position:relative; height:10px; border-radius:5px; background:#0009; overflow:hidden; margin:2px 0 6px; }
.vx-jauge i { position:absolute; left:0; top:0; bottom:0; width:0; background:#5b6b8c; border-radius:5px; }
.vx-jauge i.vx-oui { background:#3ddc84; }
.vx-jauge b { position:absolute; top:0; bottom:0; width:2px; background:#ffd34d; }
.vx-proche { display:flex; align-items:center; gap:8px; padding:3px 0; }
.vx-proche .vx-nom { flex:0 1 110px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.vx-proche .vx-note { white-space:nowrap; }
.vx-proche .vx-pt { width:8px; height:8px; border-radius:50%; background:#5b6b8c; flex:none; }
.vx-proche .vx-pt.vx-oui { background:#3ddc84; box-shadow:0 0 6px #3ddc84; }
.vx-proche .vx-pt.vx-non { background:#ff9a4a; }
.vx-proche button { border:1px solid #fff3; border-radius:5px; background:#0006; color:#fff; cursor:pointer; padding:2px 5px; display:flex; }
.vx-proche button[aria-pressed=true] { background:rgba(110,20,20,.8); }
.vx-temoin { position:absolute; transform:translate(-50%,-100%); margin-top:-22px; height:18px; padding:0 6px; border-radius:9px;
  display:flex; align-items:center; gap:2px; pointer-events:none; background:rgba(0,0,0,.5); color:#fff; }
.vx-temoin[data-sorte="parle"] { background:rgba(22,120,62,.92); box-shadow:0 0 8px #3ddc8488; }
.vx-temoin[data-sorte="inaudible"] { background:rgba(150,84,10,.92); }
.vx-temoin i { display:block; width:3px; height:12px; border-radius:2px; background:#fff; transform-origin:center; transform:scaleY(.25); }
[hidden].vx-fen, [hidden].vx-temoin, .vx-fen [hidden], #vx-barre [hidden] { display:none; }
`;

type Attrs = Record<string, string | number | boolean | ((e: Event) => void)>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...enfants: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") e.addEventListener(k, proteger(v));
    else if (k === "class") e.className = String(v);
    else if (k === "html") e.innerHTML = String(v); // seulement nos icônes, jamais du texte de joueur
    else e.setAttribute(k, String(v));
  }
  e.append(...enfants);
  return e;
}
/** Un écouteur du DOM tourne hors de `ctx` : une erreur ne doit pas rester muette ni casser la page. */
function proteger<A extends unknown[]>(fn: (...a: A) => void) {
  return (...a: A) => {
    try {
      fn(...a);
    } catch (err) {
      console.error("[voix]", err);
    }
  };
}
const enTrainDeTaper = () => {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  if (typeof RTCPeerConnection === "undefined" || typeof AudioContext === "undefined") {
    ctx.log("ce navigateur n'a pas WebRTC ou Web Audio : pas de chat vocal");
    return;
  }
  const microPossible = !!navigator.mediaDevices?.getUserMedia;

  // ---------------------------------------------------------------- préférences
  const prefs: Preferences = { ...DEFAUT };
  try {
    Object.assign(prefs, JSON.parse(localStorage.getItem(CLE) ?? "{}") as Partial<Preferences>);
  } catch {
    // stockage refusé ou abîmé : les réglages par défaut
  }
  if (prefs.mode !== "ptt") prefs.mode = "voix";
  if (!(prefs.seuil >= -80 && prefs.seuil <= -15)) prefs.seuil = DEFAUT.seuil;
  if (!(prefs.volume >= 0 && prefs.volume <= 2)) prefs.volume = 1;
  const garder = () => {
    try {
      localStorage.setItem(CLE, JSON.stringify(prefs));
    } catch {
      // navigation privée : les réglages valent pour cette visite
    }
  };

  // ---------------------------------------------------------------- le son
  const audio = new AudioContext({ latencyHint: "interactive" });
  const sortie = new GainNode(audio, { gain: prefs.volume });
  // Plusieurs voix proches à la fois ne doivent pas saturer.
  sortie.connect(new DynamicsCompressorNode(audio, { threshold: -14, knee: 10, ratio: 5, attack: 0.004, release: 0.2 })).connect(audio.destination);
  // Le navigateur bloque le son jusqu'au premier geste du joueur.
  const reveiller = proteger(() => void (audio.state === "suspended" && audio.resume().catch(() => {})));
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, reveiller);

  let config: Config = { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }], relaisSeul: false };
  const micro = creerMicro(audio, (evenement) => {
    if (evenement === "transmet") ctx.send("parle", { oui: micro.transmet });
    else {
      liaisons.changerPiste();
      if (evenement === "perdu") erreur = "Le micro s'est débranché.";
      annoncer();
    }
    afficher();
  });
  micro.mode = prefs.mode;
  micro.seuil = prefs.seuil;
  micro.coupe = prefs.coupe;
  const liaisons = creerLiaisons(ctx, audio, sortie, { config: () => config, piste: () => micro.piste });

  const etatMicro = () => (micro.piste ? (micro.coupe ? 2 : 1) : 0);
  let annonce = "";
  /** Dit au serveur où on en est (il relie les joueurs proches en conséquence). */
  const annoncer = () => {
    const e: Etat = { ecoute: !prefs.sourd, micro: etatMicro() };
    const cle = JSON.stringify(e);
    if (cle === annonce) return;
    annonce = cle;
    ctx.send("etat", e);
  };

  ctx.onMessage<Config>("config", (c) => {
    if (Array.isArray(c?.iceServers)) config = c;
  });
  ctx.onMessage<Lien>("lien", (l) => liaisons.relier(l));
  ctx.onMessage<{ avec: string }>("fin", ({ avec }) => liaisons.finir(avec));
  ctx.onMessage<Signal>("signal", (s) => liaisons.signal(s));

  // ---------------------------------------------------------------- ouvrir le micro
  let erreur = "";
  let ouverture = false;
  async function ouvrirMicro(appareil = prefs.appareil): Promise<boolean> {
    if (ouverture) return false;
    ouverture = true;
    erreur = "";
    afficher();
    try {
      try {
        await micro.ouvrir(appareil || undefined);
      } catch (err) {
        // Le micro choisi la dernière fois n'est plus là : celui par défaut.
        if (!appareil || (err as DOMException)?.name !== "OverconstrainedError") throw err;
        await micro.ouvrir();
      }
      prefs.actif = true;
      garder();
      void audio.resume().catch(() => {});
      return true;
    } catch (err) {
      const nom = (err as DOMException)?.name;
      erreur =
        nom === "NotAllowedError" || nom === "SecurityError"
          ? "Le navigateur a refusé le micro. Clique sur l'icône à gauche de l'adresse de la page (cadenas ou micro), autorise le micro, puis réessaie."
          : nom === "NotFoundError" || nom === "OverconstrainedError"
            ? "Aucun micro trouvé. Branche un micro ou un casque, puis réessaie."
            : nom === "NotReadableError"
              ? "Le micro est pris par une autre application (ou bloqué par le système)."
              : `Impossible d'ouvrir le micro (${nom ?? "erreur inconnue"}).`;
      ctx.log("micro :", String(err));
      return false;
    } finally {
      ouverture = false;
      annoncer();
      afficher();
      void listerMicros();
    }
  }

  const couper = (oui: boolean) => {
    micro.coupe = prefs.coupe = oui;
    micro.touche = micro.touche; // réévalue tout de suite
    garder();
    annoncer();
    afficher();
    ctx.emit("son:jouer", { son: oui ? "fermer" : "ouvrir", volume: 0.25 });
  };

  /** La touche M et le bouton : première fois, la fenêtre d'explication ; ensuite couper / rouvrir. */
  const basculerMicro = () => {
    if (micro.piste) couper(!micro.coupe);
    else ouvrirFenetre();
  };

  // ---------------------------------------------------------------- la barre (à côté du pseudo)
  const style = h("style");
  style.textContent = CSS;
  const txtMicro = h("span", { class: "vx-txt" });
  const icoMicro = h("span");
  const btnMicro = h("button", { id: "vx-micro", type: "button" }, icoMicro, txtMicro);
  const btnReglages = h("button", { id: "vx-reglages", type: "button", title: "Réglages de la voix", "aria-label": "Réglages de la voix", html: ICONE_REGLAGES });
  const barre = h("div", { id: "vx-barre" }, btnMicro, btnReglages);
  ctx.ui.append(style, barre);

  for (const b of [btnMicro, btnReglages]) {
    // Le clic ne doit pas atteindre le jeu (tir, capture de la souris…).
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "touchstart"]) b.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  }
  const rendreAuJeu = (b: HTMLElement) => {
    b.blur(); // Espace / Entrée doivent revenir au jeu, pas re-cliquer le bouton
    if (fen.hidden) ctx.canvas.focus();
  };
  btnMicro.addEventListener("click", proteger((e: Event) => {
    e.stopPropagation();
    basculerMicro();
    rendreAuJeu(btnMicro);
  }));
  btnReglages.addEventListener("click", proteger((e: Event) => {
    e.stopPropagation();
    if (fen.hidden) ouvrirFenetre();
    else fermerFenetre();
    rendreAuJeu(btnReglages);
  }));

  // Où la poser : dans la ligne du pseudo, sous le HUD (ou juste sous le HUD si elle est vide).
  const placer = proteger(() => {
    // (au bout de la ligne : pseudo, plein écran, images par seconde, puis la voix)
    const visible = (e: Element | null) => (e instanceof HTMLElement && e.offsetParent ? e : null);
    const voisin = visible(document.querySelector(".ql-badge")) ?? visible(document.getElementById("plein-ecran")) ?? visible(document.querySelector(".ps-badge"));
    const r = voisin?.getBoundingClientRect();
    if (r && r.width > 0) {
      barre.style.left = `${Math.round(r.right + 6)}px`;
      barre.style.top = `${Math.round(r.top + (r.height - 26) / 2)}px`;
      return;
    }
    const hud = document.getElementById("gloubi-hud");
    if (hud) {
      barre.style.left = "8px";
      barre.style.top = `${Math.round(hud.getBoundingClientRect().bottom + 6)}px`;
    }
  });
  // Avec le plugin ecran, la barre est rangée dans celle du haut : plus rien à calculer.
  const rangement = { el: barre, zone: "outils" as const, ordre: 30, place: false };
  ctx.emit("ecran:placer", rangement);
  if (!rangement.place) {
    placer();
    setInterval(placer, 500);
  }

  // ---------------------------------------------------------------- la fenêtre (explication, puis réglages)
  const accueil = h("div");
  const reglages = h("div");
  const zoneErreur = h("div", { class: "vx-err" });
  const btnActiver = h("button", { class: "vx-gros", type: "button", click: () => void ouvrirMicro() }, "🎙️ Activer mon micro");
  accueil.append(
    h("p", {}, "Tu entends déjà les joueurs proches. Pour leur parler, ouvre ton micro : ton navigateur va te demander l'autorisation."),
    h("p", { class: "vx-note" },
      "Ta voix n'est entendue que par les joueurs à moins de 40 m, de plus en plus faiblement avec la distance. " +
      "Elle va directement de ton navigateur au leur : rien n'est enregistré. Tu peux couper ton micro à tout moment (touche M). " +
      "Un casque évite que ton micro reprenne la voix des autres."),
    btnActiver,
  );
  if (!microPossible) {
    btnActiver.disabled = true;
    accueil.append(h("div", { class: "vx-err" }, "Ce navigateur ne donne pas accès au micro ici (il faut une page en https)."));
  }

  const jaugeNiveau = h("i");
  const jaugeSeuil = h("b");
  const valSeuil = h("span", { class: "vx-val" });
  const curseurSeuil = h("input", { type: "range", min: -80, max: -15, step: 1, "aria-label": "Sensibilité du micro" });
  const ligneSeuil = h("div", {},
    h("div", { class: "vx-ligne" }, "Sensibilité", curseurSeuil, valSeuil),
    h("div", { class: "vx-jauge", title: "Le niveau de ton micro ; la voix part quand il dépasse le trait" }, jaugeNiveau, jaugeSeuil),
  );
  const radio = (valeur: Mode, ...texte: Array<Node | string>) => {
    const r = h("input", { type: "radio", name: "vx-mode", value: valeur });
    r.addEventListener("change", proteger(() => {
      if (!r.checked) return;
      micro.mode = prefs.mode = valeur;
      garder();
      afficher();
    }));
    return { r, label: h("label", {}, r, h("span", {}, ...texte)) };
  };
  const modeVoix = radio("voix", "Détection de voix : le micro s'ouvre quand tu parles");
  const modePtt = radio("ptt", "Appuyer pour parler : tiens ", h("kbd", {}, "T"));
  const choixMicro = h("select", { "aria-label": "Micro" });
  const curseurVolume = h("input", { type: "range", min: 0, max: 200, step: 5, "aria-label": "Volume des voix" });
  const valVolume = h("span", { class: "vx-val" });
  const caseSourd = h("input", { type: "checkbox" });
  const btnCouper = h("button", { class: "vx-gros", type: "button", click: () => couper(!micro.coupe) });
  const zoneMicro = h("div", {},
    btnCouper,
    h("h4", {}, "Quand ma voix part"),
    modeVoix.label, modePtt.label, ligneSeuil,
    h("div", { class: "vx-ligne" }, "Micro", choixMicro),
    h("div", { class: "vx-ligne" }, h("button", { class: "vx-lien", type: "button", click: () => {
      micro.fermer();
      prefs.actif = false;
      garder();
    } }, "Fermer complètement mon micro")),
  );
  const listeProches = h("div");
  reglages.append(
    zoneMicro,
    h("h4", {}, "Ce que j'entends"),
    h("div", { class: "vx-ligne" }, "Volume des voix", curseurVolume, valVolume),
    h("label", {}, caseSourd, h("span", {}, "Ne plus entendre personne (et ne plus être entendu)")),
    h("h4", {}, "Joueurs à portée de voix"),
    listeProches,
  );
  const fen = h("div", { class: "vx-fen", role: "dialog", "aria-label": "Chat vocal" },
    h("h3", {}, "🎙️ Chat vocal de proximité", h("button", { class: "vx-x", type: "button", title: "Fermer (Échap)", click: () => fermerFenetre() }, "×")),
    accueil, reglages, zoneErreur,
  );
  fen.hidden = true;
  ctx.ui.append(fen);
  // Un clic ou une touche dans la fenêtre ne doit pas atteindre le jeu.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "wheel"]) fen.addEventListener(type, (e) => e.stopPropagation());
  fen.addEventListener("keydown", proteger((e: KeyboardEvent) => {
    if (e.key === "Escape") fermerFenetre();
    if (enTrainDeTaper()) e.stopPropagation();
  }));

  curseurSeuil.addEventListener("input", proteger(() => {
    micro.seuil = prefs.seuil = Number(curseurSeuil.value);
    garder();
    afficher();
  }));
  curseurVolume.addEventListener("input", proteger(() => {
    prefs.volume = Number(curseurVolume.value) / 100;
    sortie.gain.setTargetAtTime(prefs.volume, audio.currentTime, 0.05);
    garder();
    afficher();
  }));
  caseSourd.addEventListener("change", proteger(() => {
    prefs.sourd = caseSourd.checked;
    garder();
    annoncer();
    afficher();
  }));
  choixMicro.addEventListener("change", proteger(() => {
    prefs.appareil = choixMicro.value;
    garder();
    void ouvrirMicro(prefs.appareil);
  }));

  async function listerMicros() {
    try {
      if (!microPossible) return;
      const appareils = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId);
      choixMicro.replaceChildren(...appareils.map((d, i) => {
        const o = h("option", { value: d.deviceId }, d.label || `Micro ${i + 1}`);
        o.selected = d.deviceId === micro.appareil;
        return o;
      }));
      choixMicro.parentElement!.hidden = appareils.length < 2;
    } catch (err) {
      console.error("[voix]", err);
    }
  }
  if (microPossible) navigator.mediaDevices.addEventListener?.("devicechange", () => void listerMicros());

  function ouvrirFenetre() {
    fen.hidden = false;
    ctx.ui.style.zIndex = "30"; // au-dessus des panneaux des autres plugins, le temps qu'elle est ouverte
    // La souris est peut-être capturée (visée) : on la rend pour pouvoir cliquer.
    if (document.pointerLockElement) document.exitPointerLock();
    afficher();
    void listerMicros();
    (micro.piste ? btnCouper : btnActiver).focus();
  }
  function fermerFenetre() {
    fen.hidden = true;
    ctx.ui.style.zIndex = "";
    erreur = "";
    ctx.canvas.focus();
  }

  // ---------------------------------------------------------------- afficher l'état
  const players = ctx.component("player");
  const voix = ctx.component("voix");

  function afficher() {
    const etat = !micro.piste ? "aucun" : micro.coupe ? "coupe" : micro.transmet ? "parle" : "ouvert";
    if (btnMicro.dataset.etat !== etat) {
      btnMicro.dataset.etat = etat;
      icoMicro.innerHTML = etat === "aucun" || etat === "coupe" ? ICONE_MICRO_COUPE : ICONE_MICRO;
    }
    const ptt = micro.mode === "ptt" && etat !== "aucun" && etat !== "coupe";
    const titre =
      etat === "aucun" ? "Activer mon micro (M)" : etat === "coupe" ? "Micro coupé : le rouvrir (M)" : ptt ? "Micro ouvert : tiens T pour parler (M pour le couper)" : "Micro ouvert : le couper (M)";
    if (btnMicro.title !== titre) {
      btnMicro.title = titre;
      btnMicro.setAttribute("aria-label", titre);
    }
    txtMicro.replaceChildren(...(etat === "aucun" ? [h("kbd", {}, "M")] : ptt && etat !== "parle" ? [h("kbd", {}, "T"), " parler"] : []));
    txtMicro.hidden = !txtMicro.childNodes.length;
    if (fen.hidden) return;
    accueil.hidden = !!micro.piste;
    zoneMicro.hidden = !micro.piste;
    btnActiver.disabled = ouverture || !microPossible;
    btnActiver.textContent = ouverture ? "Le navigateur te demande l'autorisation…" : "🎙️ Activer mon micro";
    btnCouper.textContent = micro.coupe ? "🔇 Micro coupé : le rouvrir (M)" : "🎙️ Micro ouvert : le couper (M)";
    zoneErreur.textContent = erreur;
    modeVoix.r.checked = micro.mode === "voix";
    modePtt.r.checked = micro.mode === "ptt";
    ligneSeuil.hidden = micro.mode !== "voix";
    curseurSeuil.value = String(micro.seuil);
    valSeuil.textContent = `${micro.seuil} dB`;
    jaugeSeuil.style.left = `${((micro.seuil + 80) / 80) * 100}%`;
    curseurVolume.value = String(Math.round(prefs.volume * 100));
    valVolume.textContent = `${Math.round(prefs.volume * 100)} %`;
    caseSourd.checked = prefs.sourd;
  }

  /** La liste des joueurs à portée, dans la fenêtre : qui parle, le volume de chacun, le faire taire. */
  const lignes = new Map<string, { racine: HTMLElement; nom: HTMLElement; point: HTMLElement; etat: HTMLElement }>();
  let videTexte: HTMLElement | undefined;
  function afficherProches() {
    for (const [id, l] of liaisons.liaisons) {
      let ligne = lignes.get(id);
      if (!ligne) {
        const r = liaisons.reglage(id);
        const curseur = h("input", { type: "range", min: 0, max: 200, step: 5, value: Math.round(r.volume * 100), "aria-label": "Volume de ce joueur" });
        curseur.addEventListener("input", proteger(() => void (r.volume = Number(curseur.value) / 100)));
        const taire = h("button", { type: "button", title: "Ne plus entendre ce joueur", "aria-pressed": String(r.coupe), html: ICONE_HP_COUPE });
        taire.addEventListener("click", proteger(() => {
          r.coupe = !r.coupe;
          taire.setAttribute("aria-pressed", String(r.coupe));
        }));
        ligne = { racine: h("div", { class: "vx-proche" }), nom: h("span", { class: "vx-nom" }), point: h("span", { class: "vx-pt" }), etat: h("span", { class: "vx-note" }) };
        ligne.racine.append(ligne.point, ligne.nom, curseur, taire, ligne.etat);
        listeProches.append(ligne.racine);
        lignes.set(id, ligne);
      }
      const nom = players.get(id)?.name ?? "?";
      if (ligne.nom.textContent !== nom) ligne.nom.textContent = nom; // textContent : pas d'injection HTML
      const parle = !!voix.get(id)?.parle;
      ligne.point.className = `vx-pt${l.etat === "echec" ? " vx-non" : parle ? " vx-oui" : ""}`;
      const ou = l.distance < PORTEE ? `${Math.round(l.distance)} m` : "trop loin";
      const texte = l.etat === "echec" ? "liaison impossible" : l.etat === "connexion" ? "connexion…" : l.chemin ? `${ou} · ${l.chemin}` : ou;
      if (ligne.etat.textContent !== texte) ligne.etat.textContent = texte;
      const aide =
        l.etat === "echec"
          ? "Vos deux réseaux ne se joignent pas directement (il faudrait un relais TURN sur le serveur du jeu)."
          : l.chemin === "relais"
            ? "Sa voix passe par le relais du serveur (liaison directe impossible entre vos réseaux, ou relais imposé par le serveur)."
            : l.chemin === "direct"
              ? "Sa voix arrive directement de son navigateur, sans passer par un relais."
              : "";
      if (ligne.racine.title !== aide) ligne.racine.title = aide;
    }
    for (const [id, ligne] of lignes) {
      if (liaisons.liaisons.has(id)) continue;
      ligne.racine.remove();
      lignes.delete(id);
    }
    if (!lignes.size && !videTexte) listeProches.append((videTexte = h("div", { class: "vx-note" })));
    if (videTexte) {
      videTexte.hidden = lignes.size > 0;
      videTexte.textContent = prefs.sourd ? "Tu as coupé les voix." : "Personne à portée pour l'instant : approche-toi d'un joueur qui a ouvert son micro.";
    }
  }

  // ---------------------------------------------------------------- clavier
  window.addEventListener("keydown", proteger((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || enTrainDeTaper()) return;
    if (e.code === "KeyM" && !e.repeat) {
      e.preventDefault();
      basculerMicro();
    } else if (e.code === "KeyT" && micro.mode === "ptt" && micro.piste) {
      if (!e.repeat) micro.touche = true;
    } else if (e.key === "Escape" && !fen.hidden) fermerFenetre();
  }));
  window.addEventListener("keyup", proteger((e: KeyboardEvent) => {
    if (e.code === "KeyT") micro.touche = false;
  }));
  // Fenêtre quittée touche enfoncée : le « keyup » n'arrivera jamais.
  window.addEventListener("blur", proteger(() => void (micro.touche = false)));

  // ---------------------------------------------------------------- qui parle, au-dessus des têtes
  const temoins = new Map<string, { e: HTMLDivElement; sorte: string; barres: HTMLElement[] }>();
  const p = new Vector3();
  const hautLocal = { x: 0, y: 1, z: 0 };
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  let prochaineListe = 0;
  let phase = 0;

  ctx.onFrame((dt) => {
    liaisons.spatialiser();
    phase += dt / 1000;

    // Le bouton : un halo qui suit le niveau de la voix quand elle part.
    const fort = micro.transmet ? Math.min(1, Math.max(0, (micro.niveau + 60) / 45)) : 0;
    btnMicro.style.boxShadow = fort > 0.02 ? `0 0 0 ${(1 + fort * 4).toFixed(1)}px rgba(61,220,132,.45)` : "";
    if (!fen.hidden) {
      const n = micro.niveau <= SILENCE_DB ? 0 : Math.min(1, Math.max(0, (micro.niveau + 80) / 80));
      jaugeNiveau.style.width = `${n * 100}%`;
      jaugeNiveau.className = micro.niveau > micro.seuil ? "vx-oui" : "";
      const now = performance.now();
      if (now >= prochaineListe) {
        prochaineListe = now + 250;
        afficherProches();
      }
    }

    const moi = ctx.pose(ctx.selfId);
    const w = ctx.engine.getRenderWidth();
    const vue = ctx.camera.viewport.toGlobal(w, ctx.engine.getRenderHeight());
    const echelle = (largeurCss ||= ctx.canvas.clientWidth) / w;
    const vus = new Set<string>();
    for (const [id, v] of voix.entries()) {
      if (id === ctx.selfId) continue;
      const l = liaisons.liaisons.get(id);
      const tu = liaisons.reglage(id).coupe;
      // « inaudible » : il parle, mais sa voix n'arrive pas jusqu'ici (liaison pas encore faite, ou impossible).
      const sorte = tu ? "tu" : v.parle ? (prefs.sourd || l?.etat === "ok" ? "parle" : "inaudible") : v.micro === 2 ? "muet" : v.sourd ? "sourd" : "";
      const t = sorte ? ctx.pose(id) : undefined;
      const d = t && moi ? Math.hypot(t.x - moi.x, t.y - moi.y, t.z - moi.z) : Infinity;
      if (!t || d > PORTEE_TEMOIN) continue;
      vus.add(id);
      let temoin = temoins.get(id);
      if (!temoin) {
        temoin = { e: h("div", { class: "vx-temoin" }), sorte: "", barres: [] };
        ctx.ui.append(temoin.e);
        temoins.set(id, temoin);
      }
      if (temoin.sorte !== sorte) {
        temoin.sorte = temoin.e.dataset.sorte = sorte;
        temoin.barres = [];
        if (sorte === "parle" || sorte === "inaudible") {
          temoin.barres = [h("i"), h("i"), h("i"), h("i")];
          temoin.e.replaceChildren(...temoin.barres);
        } else temoin.e.innerHTML = sorte === "tu" ? ICONE_HP_COUPE : sorte === "muet" ? ICONE_MUET : ICONE_SOURD;
      }
      // Les barres dansent avec le niveau réel de la voix reçue (à défaut de liaison : un battement).
      const niveau = l?.etat === "ok" ? Math.max(0.15, l.niveau) : 0.45;
      temoin.barres.forEach((b, i) => {
        const onde = 0.55 + 0.45 * Math.sin(phase * (9 + i * 2.3) + i * 1.7);
        b.style.transform = `scaleY(${Math.min(1, 0.25 + niveau * onde * 1.1).toFixed(2)})`;
      });
      haut(t.x, t.y, t.z, hautLocal);
      const s = Vector3.Project(
        p.set(t.x + hautLocal.x * AU_DESSUS, t.y + hautLocal.y * AU_DESSUS, t.z + hautLocal.z * AU_DESSUS),
        Matrix.IdentityReadOnly, ctx.scene.getTransformMatrix(), vue,
      );
      temoin.e.hidden = s.z < 0 || s.z > 1;
      if (temoin.e.hidden) continue;
      temoin.e.style.left = `${s.x * echelle}px`;
      temoin.e.style.top = `${s.y * echelle}px`;
      temoin.e.style.opacity = String(Math.min(1, 1.4 - d / PORTEE_TEMOIN));
    }
    for (const [id, temoin] of temoins) {
      if (vus.has(id)) continue;
      temoin.e.remove();
      temoins.delete(id);
    }
  });

  // ---------------------------------------------------------------- démarrage
  annoncer();
  afficher();
  // Déjà autorisé lors d'une visite précédente : on rouvre le micro sans rien redemander
  // (coupé s'il l'avait laissé coupé). Sinon on attend que le joueur le décide.
  if (prefs.actif && microPossible) {
    void (async () => {
      try {
        const permission = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (permission.state === "granted") await ouvrirMicro();
      } catch {
        // navigateur sans cette question (vieux Firefox) : le joueur rappuiera sur M
      }
    })();
  }

  // Pour déboguer dans la console : gloubiVoix.etat()
  const debogage = {
    etat: () => ({
      audio: audio.state,
      micro: { ouvert: !!micro.piste, coupe: micro.coupe, transmet: micro.transmet, niveau: Math.round(micro.niveau), mode: micro.mode },
      liaisons: [...liaisons.liaisons.values()].map((l) => ({
        id: l.id, nom: players.get(l.id)?.name, etat: l.etat, chemin: l.chemin, ice: l.pc.iceConnectionState, distance: Math.round(l.distance * 10) / 10, niveau: Math.round(l.niveau * 100) / 100,
      })),
    }),
    liaisons: liaisons.liaisons,
    audio,
  };
  (globalThis as { gloubiVoix?: unknown }).gloubiVoix = debogage;
}
