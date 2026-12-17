/**
 * L'écran rangé : chaque sorte d'info a sa place, rien ne se superpose.
 *
 * ┌ outils (pseudo, plein écran, micro…) ──── évènement (boss…) ──── monnaies · 🔔 ┐  ← la barre
 * │ En cours (manif, prêt, quête…)                          notifications (3 au plus) │
 * │                                                                                   │
 * │                          action (« E : parler à … »)                              │
 * └ journal (chat + jeu)                                                              ┘
 *
 * Les autres plugins gardent leurs éléments (ils les remplissent, les montrent, les cachent) et
 * demandent à les ranger : `ctx.emit("ecran:placer", { el, zone: "encours" })`. Sans ce plugin, ils
 * restent où ils étaient. Les messages passagers passent par `ctx.emit("ecran:notif", { texte })` :
 * une carte à droite, qui s'efface seule et va dans le journal du chat (onglet « Jeu »).
 * Voir types.ts.
 */
import type { ClientContext } from "@gloubi/client/context";
import { type Carte, Pile, separerIcone } from "./pile.js";
import type { Notif, Ton, Zone } from "./types.js";
import "./types.js";

const BARRE = 44;

const CSS = `
#ecran-barre { position:fixed; left:0; right:0; top:0; height:${BARRE}px; z-index:12; display:flex; align-items:center; gap:10px;
  padding:0 10px; box-sizing:border-box; background:linear-gradient(#0e0a22ee,#0e0a22b0); border-bottom:1px solid #ffffff1f;
  font:600 13px system-ui, sans-serif; color:#fff; pointer-events:auto; }
.ecran-zone { display:flex; gap:6px; pointer-events:none; }
.ecran-zone > [hidden] { display:none !important; }
.ecran-zone > * { pointer-events:auto; position:static !important; inset:auto !important; transform:none !important; margin:0 !important; }
.ecran-outils { flex:1 1 0; min-width:0; align-items:center; }
.ecran-evenement { flex:0 1 auto; align-items:center; justify-content:center; max-width:46vw; }
.ecran-evenement > * { max-height:${BARRE - 4}px; }
.ecran-droite { flex:1 1 0; min-width:0; display:flex; justify-content:flex-end; align-items:center; gap:6px; }
.ecran-monnaies { align-items:center; justify-content:flex-end; overflow:hidden; }
.ecran-monnaies > * { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; padding:4px 10px !important; border-radius:999px !important;
  background:#100c22b8 !important; border:1px solid #ffffff1f !important; color:#fff; font:700 14px system-ui, sans-serif !important;
  box-shadow:none !important; text-shadow:none !important; }
.ecran-cloche { position:relative; width:32px; height:32px; flex:none; border-radius:50%; border:1px solid #ffffff1f; background:#100c22b8;
  color:#fff; font-size:15px; cursor:pointer; padding:0; }
.ecran-cloche:hover { background:#2a2150; }
.ecran-cloche b { position:absolute; top:-5px; right:-5px; min-width:16px; padding:0 4px; box-sizing:border-box; border-radius:9px;
  background:#ff5a5a; font:800 10px/16px system-ui, sans-serif; }
.ecran-cloche b:empty { display:none; }

/* La liste des plugins (le HUD du cœur) : une pastille « 🧩 43 » dans la barre, la liste en dépliant. */
#ecran-barre #gloubi-hud { position:relative !important; top:auto; left:auto; max-width:none; display:flex; align-items:center; gap:6px;
  padding:4px 10px; border-radius:999px; background:#100c22b8; border:1px solid #ffffff1f; font-size:0; white-space:nowrap; order:-100; }
#ecran-barre #gloubi-hud .toggle, #ecran-barre #gloubi-hud > .err, #ecran-barre #gloubi-hud > .note { font:600 12px system-ui, sans-serif; }
#ecran-barre #gloubi-hud:has(.ok) { position:absolute !important; top:${BARRE + 4}px !important; left:10px !important; display:block; z-index:13;
  max-width:min(560px,90vw); padding:8px 12px; border-radius:10px; background:#0e0a22f2; font:12px/1.45 monospace; white-space:pre-wrap; }
#gloubi-crashes { top:${BARRE + 8}px !important; }

.ecran-encours { position:fixed; left:12px; top:${BARRE + 10}px; z-index:11; flex-direction:column; align-items:flex-start; width:min(290px,40vw); }
.ecran-encours > * { --ton:#8f7cff; box-sizing:border-box; max-width:100%; padding:6px 10px !important; border-radius:8px !important;
  background:#100c22c7 !important; border:0 !important; border-left:3px solid var(--ton) !important; color:#fff !important;
  font:500 13px/1.35 system-ui, sans-serif !important; text-align:left !important; box-shadow:none !important; animation:none !important;
  white-space:normal !important; }
.ecran-encours > [data-ecran-ton=alerte] { --ton:#ff5a5a; } .ecran-encours > [data-ecran-ton=ok] { --ton:#4fd27a; }
.ecran-encours > [data-ecran-ton=info] { --ton:#ffc94d; }

.ecran-action { position:fixed; left:50%; bottom:22%; transform:translateX(-50%); z-index:11; flex-direction:column; align-items:center; }
.ecran-action > * { padding:7px 16px !important; border-radius:999px !important; background:#100c22d9 !important;
  border:1px solid #ffd23f8c !important; color:#ffe9a8 !important; font:600 15px system-ui, sans-serif !important; box-shadow:none !important;
  white-space:nowrap; }

.ecran-notifs { position:fixed; right:12px; top:${BARRE + 10}px; z-index:11; display:flex; flex-direction:column; gap:8px; align-items:flex-end;
  pointer-events:none; }
.ecran-notif { --ton:#8f7cff; display:flex; gap:10px; align-items:flex-start; box-sizing:border-box; width:min(340px,70vw); padding:9px 12px;
  border-radius:10px; background:#100c22e0; border-left:4px solid var(--ton); color:#fff; font:500 13px/1.35 system-ui, sans-serif;
  box-shadow:0 4px 14px #0006; transition:opacity .4s, transform .4s; animation:ecran-entre .25s ease-out; }
.ecran-notif.alerte { --ton:#ff5a5a; } .ecran-notif.ok { --ton:#4fd27a; } .ecran-notif.info { --ton:#ffc94d; }
.ecran-notif .i { font-size:18px; line-height:1.1; } .ecran-notif b { display:block; font-weight:700; }
.ecran-notif .t { overflow-wrap:anywhere; }
.ecran-notif.sort { opacity:0; transform:translateX(30px); }
@keyframes ecran-entre { from { opacity:0; transform:translateX(30px); } }

@media (max-width: 700px) {
  /* Deux lignes : les outils, puis les monnaies et la cloche. */
  #ecran-barre { height:auto; flex-wrap:wrap; gap:4px; padding:4px; }
  .ecran-outils { flex:1 1 100%; overflow-x:auto; scrollbar-width:none; }
  .ecran-evenement { display:none; }
  .ecran-droite { flex:1 1 100%; }
  .ecran-monnaies > * { font-size:12px !important; padding:3px 7px !important; }
  .ecran-encours, .ecran-notifs { top:${2 * BARRE + 12}px; }
  .ecran-encours { width:min(220px,55vw); max-height:45vh; overflow:hidden; }
  .ecran-encours > * { font-size:12px !important; }
  #gloubi-crashes { top:${2 * BARRE + 12}px !important; }
}
`;

export default function setup(ctx: ClientContext) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const div = (cls: string) => {
    const e = document.createElement("div");
    e.className = cls;
    return e;
  };
  const barre = div("");
  barre.id = "ecran-barre";
  const zones: Record<Zone, HTMLElement> = {
    outils: div("ecran-zone ecran-outils"),
    evenement: div("ecran-zone ecran-evenement"),
    monnaies: div("ecran-zone ecran-monnaies"),
    encours: div("ecran-zone ecran-encours"),
    action: div("ecran-zone ecran-action"),
  };
  const cloche = document.createElement("button");
  cloche.type = "button";
  cloche.className = "ecran-cloche";
  cloche.title = "Notifications : les revoir dans le journal du chat";
  const compteur = document.createElement("b");
  cloche.append("🔔", compteur);
  const droite = div("ecran-droite");
  droite.append(zones.monnaies, cloche);
  barre.append(zones.outils, zones.evenement, droite);
  const notifs = div("ecran-notifs");
  ctx.ui.append(barre, zones.encours, zones.action, notifs);

  // Un clic sur la barre ne doit pas atteindre le jeu (tir, capture de la souris…).
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    barre.addEventListener(type, (e) => e.stopPropagation());
  }

  // Le HUD du cœur (titre, compte, liste des plugins) devient une pastille de la barre.
  const hud = document.getElementById("gloubi-hud");
  if (hud) zones.outils.append(hud);

  // ---------------------------------------------------------------- les zones
  ctx.on("ecran:placer", (d) => {
    const zone = zones[d.zone];
    if (!zone || !(d.el instanceof HTMLElement)) return;
    if (d.ordre) d.el.style.order = String(d.ordre);
    if (d.ton) d.el.dataset.ecranTon = d.ton;
    zone.append(d.el);
    d.place = true;
  });

  // ---------------------------------------------------------------- les notifications
  const pile = new Pile();
  const cartes = new Map<Carte, HTMLElement>();
  let nonLues = 0;
  const majCompteur = () => void (compteur.textContent = nonLues ? String(Math.min(nonLues, 99)) : "");
  const sortir = (c: Carte) => {
    const el = cartes.get(c);
    cartes.delete(c);
    if (!el) return;
    el.classList.add("sort");
    setTimeout(() => el.remove(), 400);
  };
  ctx.on("ecran:notif", (n: Notif) => {
    if (!n || typeof n.texte !== "string" || !n.texte) return;
    const el = div(`ecran-notif ${tonValide(n.ton)}`);
    const { icone, texte } = separerIcone(n);
    if (icone) el.append(Object.assign(div("i"), { textContent: icone }));
    const corps = div("t");
    if (n.titre) corps.append(Object.assign(document.createElement("b"), { textContent: n.titre }));
    corps.append(document.createTextNode(texte)); // textContent : le texte peut venir d'un joueur
    el.append(corps);
    for (const c of pile.ajouter(n, performance.now())) sortir(c);
    cartes.set(pile.cartes[0]!, el);
    notifs.prepend(el);
    nonLues++;
    majCompteur();
    n.vue = true;
  });
  cloche.onclick = () => {
    nonLues = 0;
    majCompteur();
    ctx.emit("ecran:journal", { onglet: "jeu" });
  };
  ctx.onFrame(() => {
    if (!pile.cartes.length) return;
    for (const c of pile.expirer(performance.now())) sortir(c);
  });
}

const tonValide = (t: Ton | undefined): Ton => (t === "alerte" || t === "ok" || t === "info" ? t : "neutre");
