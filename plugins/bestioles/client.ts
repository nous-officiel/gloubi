/**
 * Les bestioles, côté client : leur allure (modeles.ts), leurs réactions, la visée et le lancer
 * de bulle (C), la capture qui se secoue, le bestiaire (B), la bestiole qui t'accompagne et son
 * pouvoir (F).
 *
 * Viser : maintiens C. Le pointeur de la souris (ou le centre de l'écran, souris capturée)
 * désigne un point, sur une bestiole ou devant elle ; l'arc de la bulle s'y dessine, et la
 * chance de capture s'affiche si elle tombe sur une bestiole. Relâche C pour lancer, clic droit
 * ou Échap pour renoncer. La bulle met un moment à arriver : une bestiole qui court, il faut
 * viser devant elle.
 *
 * Le serveur décide de tout (où elles vont, où la bulle tombe, si la capture réussit, la recharge
 * des pouvoirs) : ici, on dessine et on envoie des intentions.
 */
import { Color3, type InstancedMesh, Matrix, type Mesh, MeshBuilder, Quaternion, Ray, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../camera/types.js";
import type {} from "../peeps/types.js";
import type {} from "../son/types.js";
import { haut, redresse, versLocal, versMonde } from "../physics/planete.js";
import { DORT, ENBULLE, ESPECES, ESSOUFFLEE, FLANE, FUIT, PAR_CLE, depuisTexte, unOuUne, type Espece } from "./especes.js";
import { effets } from "./effets.js";
import {
  chanceDeCapture,
  dureeVol,
  ecartAuCorps,
  ENGLOBE,
  ENTRE_LANCERS,
  juger,
  MOTS,
  PORTEE_LANCER,
  type Precision,
  rayonCorps,
  RAYON_BULLE,
  SECOUSSE,
  surArc,
  vitesseDepart,
} from "./lancer.js";
import { anime, atelier, type Modele } from "./modeles.js";
import { APPUI_LONG, creerRoue, CSS_ROUE, type EtatCase, part, pousser, suivante } from "./roue.js";
import { distanceSuivi, echelleCompagnon, tourner, TROP_LOIN, vitesseSuivi } from "./compagnon.js";
import "./types.js";

const CSS = `
.bt [hidden] { display:none !important; }
.bt-nom { position:absolute; transform:translate(-50%,-100%); padding:1px 7px; border-radius:8px; background:#0f2a1fcc; color:#d8ffb0;
  font:700 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; border:1px solid #9be36a88; }
.bt-nom.eclat { background:#3a2a00dd; color:#ffe36b; border-color:#ffe36b; }
.bt-nom.attente { background:#2a1a4add; color:#f1e6ff; border-color:#c7a8ff; font-size:13px; }
.bt-emote { position:absolute; transform:translate(-50%,-100%); font:900 22px system-ui, sans-serif; pointer-events:none; color:#ffd23f;
  text-shadow:0 2px 0 #3a2600, 0 0 8px #000a; animation:bt-pop .9s ease-out forwards; }
@keyframes bt-pop { 0% { transform:translate(-50%,-60%) scale(.2); opacity:0 } 15% { transform:translate(-50%,-110%) scale(1.25); opacity:1 }
  30% { transform:translate(-50%,-100%) scale(1) } 80% { opacity:1 } 100% { transform:translate(-50%,-130%) scale(1); opacity:0 } }
.bt-mot { position:absolute; pointer-events:none; white-space:nowrap; font:800 18px system-ui, sans-serif; color:#fff;
  text-shadow:0 2px 0 #0008, 0 0 10px #0006; letter-spacing:.02em; }
.bt-mot.parfait { color:#ffe36b; font-size:24px; text-shadow:0 2px 0 #6b4a00, 0 0 14px #ffb000aa; }
.bt-mot.touche { color:#d8ffb0; } .bt-mot.frole { color:#d0d6dc; font-size:16px; } .bt-mot.rate { color:#aab2ba; font-size:15px; }
.bt-mot.prise { color:#9be36a; font-size:26px; text-shadow:0 2px 0 #1d4a12, 0 0 16px #9be36aaa; }
.bt-mot.fuite { color:#ff9c7a; font-size:20px; }
.bt-indice { position:absolute; left:50%; bottom:24%; transform:translateX(-50%); padding:6px 14px; border-radius:6px; background:#0f2a1fe6;
  color:#d8ffb0; font:600 14px system-ui, sans-serif; border:1px solid #9be36a; pointer-events:none; white-space:nowrap; }
.bt-indice kbd { padding:0 5px; border-radius:3px; background:#eaffd9; color:#0f2a1f; font:700 12px ui-monospace, monospace; }
.bt-viseur { position:absolute; width:0; height:0; pointer-events:none; --c:#ffffff; }
.bt-viseur .rond { position:absolute; left:-15px; top:-15px; width:26px; height:26px; border-radius:50%; border:2px solid var(--c);
  box-shadow:0 0 0 1px #0006, inset 0 0 0 1px #0004; transition:transform .12s, border-color .12s; }
.bt-viseur.sur .rond { transform:scale(.72); }
.bt-viseur .pt { position:absolute; left:-2px; top:-2px; width:4px; height:4px; border-radius:50%; background:var(--c); box-shadow:0 0 0 1px #0007; }
.bt-viseur .tr { position:absolute; background:var(--c); box-shadow:0 0 0 1px #0005; }
.bt-viseur .t1 { left:-1px; top:-24px; width:2px; height:7px; } .bt-viseur .t2 { left:-1px; top:17px; width:2px; height:7px; }
.bt-viseur .t3 { left:-24px; top:-1px; width:7px; height:2px; } .bt-viseur .t4 { left:17px; top:-1px; width:7px; height:2px; }
.bt-viseur .recharge { position:absolute; left:-19px; top:-19px; width:38px; height:38px; border-radius:50%;
  background:conic-gradient(#ffffffaa calc(var(--k,1) * 360deg), transparent 0); -webkit-mask:radial-gradient(circle, transparent 16px, #000 17px);
  mask:radial-gradient(circle, transparent 16px, #000 17px); }
.bt-viseur .info { position:absolute; left:24px; top:10px; padding:4px 9px; border-radius:8px; background:#0f2a1fe0; color:#fff; white-space:nowrap;
  font:700 13px system-ui, sans-serif; border:1px solid var(--c); }
.bt-viseur .info small { display:block; font:600 11px system-ui, sans-serif; color:#cfe6c0; }
.bt-viseur .info b { color:var(--c); }
.bt-toasts { position:absolute; left:50%; top:14%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:6px; pointer-events:none; }
.bt-toast { padding:7px 16px; border-radius:18px; background:#0f2a1fe6; color:#fff; font:600 14px system-ui, sans-serif; border:2px solid #9be36a;
  box-shadow:0 4px 18px #0007; transition:opacity .5s, transform .5s; }
.bt-toast.grand { font-size:20px; padding:10px 22px; border-color:#ffe36b; color:#ffe36b; }
.bt-toast.fin { opacity:0; transform:translateY(-10px); }
.bt-hud { position:absolute; right:14px; bottom:64px; min-width:190px; padding:8px 10px; border-radius:10px; background:#0f2a1fd9; color:#eaffd9;
  font:12px system-ui, sans-serif; border:1px solid #9be36a88; pointer-events:none; }
.bt-hud b { font-size:14px; color:#fff; } .bt-hud kbd, .bt-fen kbd { padding:0 5px; border-radius:3px; background:#eaffd9; color:#0f2a1f; font:700 11px ui-monospace, monospace; }
.bt-hud.flash { animation:bt-flash .6s ease-out; }
@keyframes bt-flash { 0% { transform:scale(1.08); box-shadow:0 0 0 3px #ffe36b, 0 0 24px #ffe36baa; } 100% { transform:none; box-shadow:none; } }
.bt-nom.bt-a { font-size:11px; padding:1px 6px; background:#0f2a1fb0; color:#eaffd9; border-width:2px; }
.bt-barre { height:5px; border-radius:3px; background:#ffffff22; margin-top:5px; overflow:hidden; }
.bt-barre i { display:block; height:100%; background:#9be36a; }
.bt-fen { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(860px,95vw); max-height:86vh; overflow:auto; padding:16px 18px;
  background:#f6fff0; color:#1d2a17; font:14px/1.4 system-ui, sans-serif; border:3px solid #6cc84a; border-radius:14px; box-shadow:0 12px 50px #000b; pointer-events:auto; }
.bt-fen h2 { margin:0 0 2px; font-size:22px; color:#2f6b1f; } .bt-fen .sous { color:#5d7552; font-size:13px; margin-bottom:12px; }
.bt-grille { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:10px; }
.bt-carte { position:relative; padding:10px; border-radius:10px; background:#fff; border:2px solid #d5e8c8; }
.bt-carte.actif { border-color:#ffb000; box-shadow:0 0 0 2px #ffe3a0; }
.bt-carte.inconnue { background:#eef1ec; color:#8a9585; }
.bt-tete { display:flex; align-items:center; gap:8px; margin-bottom:6px; }
.bt-blob { position:relative; width:42px; height:36px; border-radius:50% 50% 46% 46%; flex:none; box-shadow:inset -4px -5px 0 #0002; }
.bt-blob::before, .bt-blob::after { content:""; position:absolute; top:11px; width:9px; height:10px; border-radius:50%; background:#fff; box-shadow:inset 2px 1px 0 3px #1b1420; }
.bt-blob::before { left:10px; } .bt-blob::after { right:10px; }
.bt-carte.inconnue .bt-blob { background:#c8cfc4 !important; } .bt-carte.inconnue .bt-blob::before, .bt-carte.inconnue .bt-blob::after { display:none; }
.bt-carte b { font-size:15px; } .bt-rare { font-size:11px; text-transform:uppercase; letter-spacing:.05em; color:#7d8f73; }
.bt-carte .n { position:absolute; right:10px; top:8px; font:700 13px system-ui; color:#2f6b1f; }
.bt-carte p { margin:4px 0; font-size:12.5px; } .bt-pouvoir { font-size:12.5px; padding:5px 7px; border-radius:6px; background:#f0f8e8; margin-top:6px; }
.bt-carte button { margin-top:7px; width:100%; padding:5px; border-radius:14px; border:1px solid #6cc84a; background:#fff; color:#2f6b1f; font:600 12.5px system-ui; cursor:pointer; }
.bt-carte button:hover { background:#e6f7da; } .bt-carte.actif button { background:#ffe3a0; border-color:#ffb000; color:#6b4a00; }
.bt-fermer { position:absolute; right:12px; top:10px; border:none; background:none; font-size:22px; cursor:pointer; color:#5d7552; }
.bt-aide { margin-top:12px; font-size:12.5px; color:#4c6142; }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};
const isTyping = () => {
  const a = document.activeElement;
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || !!(a as HTMLElement | null)?.isContentEditable;
};
const ETAT = ["", "💨", "😮‍💨", "💤", "🫧"];
const RARETE = { commune: "commune", "peu commune": "peu commune", rare: "★ rare" } as const;
const pct = (x: number) => `${Math.round(x * 100)} %`;
const accord = (e: Espece, mot: string) => (e.genre === "f" ? `${mot}e` : mot);
/** L'état d'une bestiole, en mots (pour le viseur). */
function etatEnMots(e: Espece, etat: number): string {
  if (etat === DORT) return accord(e, "endormi");
  if (etat === ESSOUFFLEE) return accord(e, "essoufflé");
  if (etat === FUIT) return "en fuite";
  if (etat === ENBULLE) return "dans une bulle";
  return e.genre === "f" ? "tranquille, elle ne t'a pas vu" : "tranquille, il ne t'a pas vu";
}
const lisse = (k: number) => k * k * (3 - 2 * k);
const ressort = (k: number) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);

/** Une bestiole prise dans une bulle, vue d'ici. */
interface Capture {
  mesh: Mesh;
  /** Début de l'enveloppe, puis des secousses (ms, horloge locale). */
  debut: number;
  secousses: number;
  n: number;
  /** Ronflaon : on attend la seconde bulle jusqu'à ce moment (ms) ; 0 = non. */
  attente: number;
  /** Dernière secousse dont on a joué le son. */
  jouee: number;
}

interface Vue {
  m: Modele;
  e: Espece;
  nom: HTMLElement;
  emote: HTMLElement;
  /** Dernière position dessinée, pour estimer la vitesse. */
  avant: Vector3;
  vitesse: number;
  /** Clin d'œil : invisible jusqu'à ce moment (ms). */
  cache: number;
  ronfle: number;
  etat: number;
  capture?: Capture;
}

export default function setup(ctx: ClientContext) {
  const { scene, camera, canvas } = ctx;
  const racine = el("div", "bt");
  const style = el("style");
  style.textContent = CSS + CSS_ROUE;
  const indice = el("div", "bt-indice");
  const toasts = el("div", "bt-toasts");
  const hud = el("div", "bt-hud");
  const fen = el("div", "bt-fen");
  const viseur = el("div", "bt-viseur");
  const viseurInfo = el("div", "info");
  const viseurRecharge = el("div", "recharge");
  viseur.append(el("div", "rond"), el("div", "pt"), el("div", "tr t1"), el("div", "tr t2"), el("div", "tr t3"), el("div", "tr t4"), viseurRecharge, viseurInfo);
  indice.hidden = fen.hidden = hud.hidden = viseur.hidden = true;
  const calque = el("div");
  racine.append(style, calque, indice, viseur, toasts, hud, fen);
  ctx.ui.append(racine);

  const T = () => ctx.component("transform");
  const vec = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);
  const moiPos = () => {
    const p = ctx.pose(ctx.selfId);
    return p ? new Vector3(p.x, p.y, p.z) : undefined;
  };
  const son = (s: string, sur?: string, volume = 1, hauteur = 1) => ctx.emit("son:jouer", { son: s, sur, volume, hauteur });
  /** Un son qui vient d'un point : plus faible au loin. */
  const sonEn = (p: Vector3, s: string, volume = 1, hauteur = 1) => {
    const m = moiPos();
    const d = m ? Vector3.Distance(m, p) : 0;
    if (d < 70) son(s, undefined, volume * Math.max(0.15, 1 - d / 70), hauteur);
  };
  function toast(texte: string, grand = false) {
    const t = el("div", `bt-toast${grand ? " grand" : ""}`, texte);
    toasts.append(t);
    while (toasts.children.length > 4) toasts.firstElementChild?.remove();
    setTimeout(() => t.classList.add("fin"), grand ? 3500 : 2500);
    setTimeout(() => t.remove(), grand ? 4100 : 3100);
  }

  // Projection d'un point du monde sur l'écran (en pixels du calque).
  const projTmp = new Vector3();
  const projeter = (p: Vector3) => {
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const s = Vector3.ProjectToRef(p, Matrix.IdentityReadOnly, scene.getTransformMatrix(), camera.viewport.toGlobal(w, h), projTmp);
    const echelle = canvas.clientWidth / w;
    return { x: s.x * echelle, y: s.y * echelle, devant: s.z >= 0 && s.z <= 1 };
  };
  const placer = (e: HTMLElement, p: Vector3) => {
    const s = projeter(p);
    e.hidden = !s.devant;
    e.style.left = `${s.x}px`;
    e.style.top = `${s.y}px`;
  };

  const fx = effets(scene, calque, projeter);
  const fab = atelier(scene);
  const vues = new Map<string, Vue>();
  const uTmp = { x: 0, y: 0, z: 0 };
  const hautEn = (p: { x: number; y: number; z: number }) => {
    haut(p.x, p.y, p.z, uTmp);
    return new Vector3(uTmp.x, uTmp.y, uTmp.z);
  };
  /** Le centre du corps d'une bestiole (là où il faut viser). */
  const centre = (v: Vue, p: { x: number; y: number; z: number }, out = new Vector3()) => {
    haut(p.x, p.y, p.z, uTmp);
    const k = v.e.vol > 0 ? 0 : v.e.taille * 0.45;
    return out.set(p.x + uTmp.x * k, p.y + uTmp.y * k, p.z + uTmp.z * k);
  };

  ctx.component("bestiole").onAdd((b, id) => {
    const e = PAR_CLE.get(b.espece);
    if (!e) return;
    const m = fab.creer(e.cle);
    m.racine.setEnabled(false);
    const nom = el("div", "bt-nom");
    const emote = el("div", "bt-emote");
    nom.hidden = emote.hidden = true;
    calque.append(nom, emote);
    vues.set(id, { m, e, nom, emote, avant: new Vector3(), vitesse: 0, cache: 0, ronfle: 0, etat: b.etat });
  });
  ctx.component("bestiole").onRemove((_b, id) => {
    const v = vues.get(id);
    if (!v) return;
    fab.detruire(v.m);
    v.capture?.mesh.dispose();
    v.nom.remove();
    v.emote.remove();
    vues.delete(id);
  });

  /** Une petite bulle de pensée au-dessus de la bestiole : « ! », « ? », « 💢 »… */
  function emote(v: Vue, texte: string, couleur = "#ffd23f") {
    v.emote.textContent = texte;
    v.emote.style.color = couleur;
    v.emote.hidden = false;
    // Relancer l'animation CSS.
    v.emote.style.animation = "none";
    void v.emote.offsetWidth;
    v.emote.style.animation = "";
    clearTimeout(Number(v.emote.dataset.fin));
    v.emote.dataset.fin = String(setTimeout(() => (v.emote.hidden = true), 900));
  }

  // --- La bulle lancée ----------------------------------------------------------------------------
  /** La main qui lance : un peu au-dessus du centre du joueur, côté droit de la caméra. */
  function main(p: { x: number; y: number; z: number }, cote: boolean): Vector3 {
    const up = hautEn(p);
    const h = new Vector3(p.x, p.y, p.z).addInPlace(up.scale(0.55));
    if (cote) {
      const regard = camera.getTarget().subtract(camera.position);
      const droite = Vector3.Cross(up, regard).normalize();
      h.addInPlace(droite.scale(0.35));
    }
    return h;
  }

  /** Fait voler une bulle de `de` à `a` en `t` s (s'arrête à `arret` s si un obstacle la coupe). */
  function voler(de: Vector3, a: Vector3, t: number, arret = t) {
    const up = hautEn(de);
    const v = vitesseDepart(de, a, up, t);
    const m = fx.bulle("bt-vol", RAYON_BULLE * 2);
    m.position.copyFrom(de);
    const pos = { x: 0, y: 0, z: 0 };
    let traine = 0;
    fx.animer(
      arret,
      (k, dt) => {
        surArc(de, v, up, k * arret, pos);
        m.position.set(pos.x, pos.y, pos.z);
        // Elle tremble en volant (une bulle de savon n'est jamais tout à fait ronde).
        const w = Math.sin(k * arret * 38) * 0.08;
        m.scaling.set(1 + w, 1 - w, 1 + w);
        traine -= dt;
        if (traine <= 0) {
          traine = 0.035;
          fx.jaillir(m.position, "#d9f2ff", 1, { vitesse: 0.4, duree: 0.35, taille: 0.07, gravite: -1, monte: 1 });
        }
      },
      () => {
        // Elle éclate en arrivant ; si elle prend une bestiole, le serveur le dira tout de suite.
        fx.jaillir(m.position, "#cfeeff", 10, { vitesse: 3, duree: 0.45, taille: 0.1, gravite: 6 });
        fx.anneau(m.position, "#dff4ff", 0.8, 0.4, 0.05);
        sonEn(m.position, "pop", 0.45, 1.35);
        m.dispose();
      },
    );
  }

  // --- Ce que dit le serveur ----------------------------------------------------------------------
  ctx.onMessage<{ par: string; x: number; y: number; z: number; t: number }>("lancer", (m) => {
    if (m.par === ctx.selfId) return; // déjà lancée ici, sans attendre
    const p = ctx.pose(m.par);
    if (!p) return;
    voler(main(p, false), vec(m), m.t);
    son("elan", m.par, 0.4, 1.5);
  });

  ctx.onMessage<{ x: number; y: number; z: number; par: string; precision: Precision; id?: string }>("impact", (m) => {
    const v = m.id ? vues.get(m.id) : undefined;
    if (v && m.precision === "frole") emote(v, "!?");
    if (m.par !== ctx.selfId) return;
    fx.mot(vec(m), m.precision === "frole" ? "Frôlé" : "Raté", m.precision);
    if (m.precision === "frole" && v) toast(`À côté ! ${v.e.genre === "f" ? "Elle" : "Il"} a sursauté.`);
  });

  ctx.onMessage<{ id: string; par: string; nom: string; precision: Precision; n: number; attente?: number; aide?: boolean; chance?: number }>("enferme", (m) => {
    const v = vues.get(m.id);
    const now = performance.now();
    const p = ctx.pose(m.id) ?? T().get(m.id);
    if (!v || !p) return;
    const c = centre(v, p);
    if (v.capture && m.aide) {
      // La seconde bulle du Ronflaon : elle se fond dans la première, et ça se secoue.
      v.capture.attente = 0;
      v.capture.n = m.n;
      v.capture.secousses = now + ENGLOBE * 1000;
      v.capture.jouee = -1;
    } else {
      v.capture?.mesh.dispose();
      v.capture = {
        mesh: fx.bulle("bt-prise", 1),
        debut: now,
        secousses: now + ENGLOBE * 1000,
        n: m.n,
        attente: m.attente ? now + m.attente * 1000 : 0,
        jouee: -1,
      };
    }
    sonEn(c, "bulle", 0.9, 0.75);
    fx.jaillir(c, "#e6f6ff", 14, { vitesse: 2.5, duree: 0.5, taille: 0.09, gravite: 2 });
    const moi = m.par === ctx.selfId;
    if (moi) fx.mot(c.add(hautEn(c).scale(v.e.taille * 0.9)), MOTS[m.precision], m.precision, 1.1);
    if (moi && m.precision === "parfait") {
      fx.jaillir(c, "#ffe36b", 16, { vitesse: 5, duree: 0.6, taille: 0.11 });
      son("piece", undefined, 0.5, 1.6);
    }
    if (v.e.cle === "ronflaon") {
      if (m.aide) {
        toast(moi ? "À deux, le Ronflaon se soulève !" : `${m.nom} t'aide : à deux, le Ronflaon se soulève !`, true);
      } else if (m.attente) {
        const loin = Vector3.Distance(moiPos() ?? c, c);
        if (moi) toast("Tu retiens le Ronflaon ! Il faut la bulle de quelqu'un d'autre, vite.", true);
        else if (loin < 80) toast(`${m.nom} retient le Ronflaon dans sa bulle : lance la tienne, vite !`, true);
      }
    }
  });

  ctx.onMessage<{ id: string; n: number }>("secousses", (m) => {
    const v = vues.get(m.id);
    if (!v?.capture) return;
    v.capture.attente = 0;
    v.capture.n = m.n;
    v.capture.secousses = performance.now();
    v.capture.jouee = -1;
  });

  ctx.onMessage<{ id: string; x: number; y: number; z: number; espece: string; par: string; seul: boolean }>("echappe", (m) => {
    const e = PAR_CLE.get(m.espece);
    const v = vues.get(m.id);
    if (!e) return;
    const c = v ? centre(v, ctx.pose(m.id) ?? m) : vec(m);
    if (v?.capture) {
      v.capture.mesh.dispose();
      v.capture = undefined;
    }
    // La bulle éclate en gouttelettes.
    fx.jaillir(c, "#cfeeff", 26, { vitesse: 5.5, duree: 0.6, taille: 0.13, gravite: 9 });
    fx.jaillir(c, "#ffffff", 10, { vitesse: 3, duree: 0.4, taille: 0.08 });
    fx.anneau(c, "#ffffff", e.taille * 1.6, 0.45, 0.06);
    sonEn(c, "pop", 1, 0.8);
    if (v) emote(v, e.cle === "ronflaon" ? "💤" : "💢", "#ff6b4a");
    if (m.par !== ctx.selfId) return;
    fx.mot(c.add(hautEn(c).scale(e.taille)), e.cle === "ronflaon" ? "Trop lourd…" : "Échappé !", "fuite", 1.3);
    if (m.seul) toast(`${e.nom} est trop lourd pour toi seul·e : il faut deux bulles, de deux joueurs.`);
    else if (e.cle === "galetou") toast("Le Galetou s'est roulé en boule. Attends qu'il se déroule, et vise bien.");
    else toast(`${e.genre === "f" ? "Elle" : "Il"} s'échappe… Attends qu'${e.genre === "f" ? "elle" : "il"} s'essouffle, ou approche par derrière.`);
  });

  ctx.onMessage<{ x: number; y: number; z: number; id: string; espece: string; pour: Array<{ id: string; nom: string; nouvelle: boolean }> }>("capture", (m) => {
    const e = PAR_CLE.get(m.espece);
    if (!e) return;
    const v = vues.get(m.id);
    const c = v ? centre(v, ctx.pose(m.id) ?? m) : vec(m);
    if (v?.capture) {
      v.capture.mesh.dispose();
      v.capture = undefined;
    }
    if (v) v.m.racine.setEnabled(false);
    // La bulle se scelle : un éclair doré, des étoiles, puis elle file vers son (ses) dresseur(s).
    fx.jaillir(c, "#ffe36b", 22, { vitesse: 6, duree: 0.8, taille: 0.13, gravite: 4 });
    fx.jaillir(c, e.couleur, 14, { vitesse: 4, duree: 0.7, taille: 0.12, gravite: 6 });
    fx.anneau(c, "#ffe36b", e.taille * 2 + 1, 0.6);
    fx.anneau(c, e.couleur, e.taille * 1.2 + 0.6, 0.45);
    sonEn(c, "magie", 0.8, 1.2);
    for (const qui of m.pour) envoler(e, c, qui.id);
    const moi = m.pour.find((p) => p.id === ctx.selfId);
    if (moi) {
      fx.mot(c.add(hautEn(c).scale(e.taille + 0.3)), accord(e, "Capturé") + " !", "prise", 1.5);
      setTimeout(() => son(moi.nouvelle ? "bonus" : "piece", undefined, 0.9), 250);
      const avec = m.pour.filter((p) => p.id !== ctx.selfId).map((p) => p.nom);
      const ensemble = avec.length ? ` avec ${avec.join(" et ")}` : "";
      toast(moi.nouvelle ? `Nouvelle espèce : ${e.nom}${ensemble} ! (maintiens B pour changer)` : `${e.nom} ${accord(e, "capturé")}${ensemble} !`, moi.nouvelle);
    } else {
      toast(`${m.pour.map((p) => p.nom).join(" et ")} ${m.pour.length > 1 ? "ont" : "a"} capturé ${unOuUne(e)}`);
    }
  });

  /** Une bulle scellée, avec la bestiole dedans, qui file se ranger auprès de son dresseur. */
  function envoler(e: Espece, de: Vector3, qui: string) {
    const bulle = fx.bulle("bt-scellee", Math.max(0.9, e.taille * 1.5), true);
    const m = fab.creer(e.cle);
    bulle.position.copyFrom(de);
    const pos = new Vector3();
    const q = { x: 0, y: 0, z: 0, w: 1 };
    fx.animer(
      1.05,
      (k) => {
        // Elle se contracte sur place (un battement), puis s'envole en arc vers la tête du joueur.
        const p = ctx.pose(qui);
        const vers = p ? new Vector3(p.x, p.y, p.z).addInPlace(hautEn(p).scale(1.2)) : de;
        const up = hautEn(de);
        const vol = lisse(Math.max(0, (k - 0.35) / 0.65));
        Vector3.LerpToRef(de, vers, vol, pos);
        pos.addInPlace(up.scale(Math.sin(vol * Math.PI) * 2.2));
        const battement = k < 0.35 ? 1 + Math.sin((k / 0.35) * Math.PI) * 0.18 : 1;
        const s = battement * (1 - vol * 0.75);
        bulle.position.copyFrom(pos);
        bulle.scaling.setAll(s);
        const u = hautEn(pos);
        redresse(u, q);
        m.racine.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
        const echelle = 0.8 * s;
        const decale = e.vol > 0 ? 0 : e.taille * 0.45 * echelle;
        m.racine.position.copyFrom(pos).subtractInPlace(u.scale(decale));
        anime(m, performance.now() / 1000, ENBULLE, 0, echelle);
      },
      () => {
        fx.jaillir(bulle.position, "#ffe36b", 8, { vitesse: 2, duree: 0.4, taille: 0.08 });
        bulle.dispose();
        fab.detruire(m);
        if (qui === ctx.selfId) son("bulle", undefined, 0.5, 1.3);
      },
    );
  }

  ctx.onMessage<{ id: string }>("clin", ({ id }) => {
    const v = vues.get(id);
    if (v) v.cache = performance.now() + 180;
  });
  /** Fin de la recharge de chaque pouvoir (ms, horloge locale). */
  const recharges = new Map<string, number>();
  let eclatFin = 0;
  ctx.onMessage<{ espece: string; s: number }>("recharge", ({ espece, s }) => void recharges.set(espece, performance.now() + s * 1000));
  ctx.onMessage<{ id: string; espece: string; x: number; y: number; z: number }>("pouvoir", (m) => {
    const e = PAR_CLE.get(m.espece);
    if (!e) return;
    const p = vec(m);
    const moi = m.id === ctx.selfId;
    switch (e.cle) {
      case "bondouille":
        fx.anneau(p, e.couleur, 1.5, 0.5);
        son("saut", m.id);
        break;
      case "pelotin":
        fx.anneau(p, e.couleur, 7, 0.9);
        fx.jaillir(p, "#ffc4e4", 16, { vitesse: 3, duree: 0.8, taille: 0.14, gravite: -1 });
        son("magie", m.id);
        break;
      case "flaquette":
        fx.anneau(p, e.couleur, 8, 0.6);
        fx.anneau(p, "#d9f2ff", 5, 0.45);
        fx.jaillir(p, "#4fb6ff", 30, { vitesse: 7, duree: 0.7, taille: 0.14 });
        son("vidange", m.id);
        break;
      case "galetou":
        son("choc", m.id, 0.8, 0.7);
        break;
      case "clignotte":
        fx.jaillir(p, e.couleur, 14, { vitesse: 3, duree: 0.4, taille: 0.12, gravite: 0 });
        son("elan", m.id);
        break;
      case "lucioline":
        fx.anneau(p, e.couleur, 12, 1.2);
        son("magie", m.id, 1, 1.4);
        if (moi) {
          eclatFin = performance.now() + 15000;
          toast("Éclat : les bestioles proches brillent pendant 15 s");
        }
        break;
      case "zephyrin":
        fx.anneau(p, e.couleur, 3, 0.5);
        son("souffle", m.id);
        break;
      case "ronflaon":
        fx.anneau(p, e.couleur, 25, 1.6);
        fx.anneau(p, "#e5dbff", 15, 1.2);
        son("souffle", m.id, 1, 0.5);
        if (moi) toast("Berceuse : les bestioles autour s'endorment 15 s");
        break;
    }
  });
  ctx.onMessage("relance", () => {
    recharges.clear();
    toast("Nouvelle partie : les bestiaires repartent de zéro !", true);
  });

  // --- Bestiaire (B) ---------------------------------------------------------------------------------
  const moiDresseur = () => ctx.component("dresseur").get(ctx.selfId);
  let rendu = "";
  function dessinerBestiaire() {
    const d = moiDresseur();
    const col = depuisTexte(d?.collection ?? "");
    const actif = d?.actif ?? "";
    const cle = `${d?.collection}|${actif}`;
    if (cle === rendu) return;
    rendu = cle;
    fen.replaceChildren();
    const fermer = el("button", "bt-fermer", "×");
    fermer.onclick = () => (fen.hidden = true);
    const connues = ESPECES.filter((e) => col[e.cle]).length;
    const total = Object.values(col).reduce((a, b) => a + b, 0);
    fen.append(fermer, el("h2", "", "Bestiaire"), el("div", "sous", `${connues} / ${ESPECES.length} espèces · ${total} bestiole${total > 1 ? "s" : ""} capturée${total > 1 ? "s" : ""}`));
    const grille = el("div", "bt-grille");
    for (const e of ESPECES) {
      const n = col[e.cle] ?? 0;
      const carte = el("div", `bt-carte${n ? "" : " inconnue"}${actif === e.cle ? " actif" : ""}`);
      const tete = el("div", "bt-tete");
      const blob = el("div", "bt-blob");
      blob.style.background = e.couleur;
      const titre = el("div");
      titre.append(el("b", "", n ? e.nom : "???"), el("div", "bt-rare", RARETE[e.rarete]));
      tete.append(blob, titre);
      carte.append(tete);
      if (n) carte.append(el("div", "n", `×${n}`));
      carte.append(el("p", "", n ? e.description : `Habitat : ${e.habitat}`));
      if (n) {
        carte.append(el("p", "", `🏞 ${e.habitat}`));
        const pv = el("div", "bt-pouvoir");
        pv.append(el("b", "", `${e.pouvoir.nom} `), document.createTextNode(`(${e.pouvoir.recharge} s) : ${e.pouvoir.texte}`));
        carte.append(pv);
        const bouton = el("button", "", actif === e.cle ? "Ranger dans sa bulle" : "Prendre avec moi");
        bouton.onclick = () => ctx.send("choisir", { espece: actif === e.cle ? "" : e.cle });
        carte.append(bouton);
      }
      grille.append(carte);
    }
    const aide = el("div", "bt-aide");
    aide.append(
      document.createTextNode("Sur l'Île Sauvage, maintiens "),
      el("kbd", "", "C"),
      document.createTextNode(
        " pour viser (la souris place le point d'arrivée) et relâche pour lancer la bulle. Au cœur de la bestiole, c'est plus sûr ; si elle court, vise devant elle. Endormie (💤), essoufflée (😮‍💨) ou tranquille, elle se laisse prendre bien plus souvent qu'en fuite ; approche-la par derrière. ",
      ),
      el("kbd", "", "F"),
      document.createTextNode(" : le pouvoir de la bestiole qui t'accompagne (chacune a sa propre recharge). Maintiens "),
      el("kbd", "", "B"),
      document.createTextNode(" pour la roue : vise une bestiole à la souris (ou 1 à 8) et relâche pour l'appeler. Le Ronflaon se soulève à deux bulles, de deux joueurs."),
    );
    fen.append(grille, aide);
  }

  // --- Visée (C maintenu) --------------------------------------------------------------------------
  const arcSource = MeshBuilder.CreateSphere("bt-arc", { diameter: 1, segments: 6 }, scene);
  const matArc = new StandardMaterial("bt-arc", scene);
  matArc.emissiveColor = Color3.White();
  matArc.diffuseColor = Color3.Black();
  matArc.specularColor = Color3.Black();
  matArc.disableLighting = true;
  matArc.alpha = 0.85;
  arcSource.material = matArc;
  arcSource.isPickable = false;
  arcSource.position.set(0, -20000, 0);
  const POINTS = 26;
  const points: InstancedMesh[] = [];
  for (let i = 0; i < POINTS; i++) {
    const m = arcSource.createInstance(`bt-arc-${i}`);
    m.isPickable = false;
    m.setEnabled(false);
    points.push(m);
  }
  const marque = MeshBuilder.CreateTorus("bt-marque", { diameter: 1, thickness: 0.06, tessellation: 40 }, scene);
  marque.material = matArc;
  marque.isPickable = false;
  marque.rotationQuaternion = new Quaternion();
  marque.setEnabled(false);
  const cercle = MeshBuilder.CreateTorus("bt-cercle", { diameter: 1, thickness: 0.05, tessellation: 48 }, scene);
  const matCercle = new StandardMaterial("bt-cercle", scene);
  matCercle.disableLighting = true;
  matCercle.alpha = 0.9;
  cercle.material = matCercle;
  cercle.isPickable = false;
  cercle.rotationQuaternion = new Quaternion();
  cercle.setEnabled(false);

  let vise = false;
  let prochainLancer = 0;
  /** Le lancer prêt à partir (mis à jour à chaque image pendant la visée). */
  const lancerPret = { de: new Vector3(), a: new Vector3(), t: 0, arret: 0, valide: false };

  function commencerVisee() {
    if (vise) return;
    if (vues.size === 0) {
      toast("Les bestioles vivent sur l'Île Sauvage.");
      return;
    }
    vise = true;
    canvas.style.cursor = "none";
    son("declic", undefined, 0.3, 1.6);
  }
  function finirVisee() {
    if (!vise) return;
    vise = false;
    canvas.style.cursor = "";
    viseur.hidden = true;
    marque.setEnabled(false);
    cercle.setEnabled(false);
    for (const p of points) p.setEnabled(false);
  }
  function lancerBulle() {
    const now = performance.now();
    if (!lancerPret.valide) return;
    if (now < prochainLancer) {
      son("erreur", undefined, 0.35);
      return;
    }
    prochainLancer = now + ENTRE_LANCERS * 1000;
    const { de, a, t, arret } = lancerPret;
    // Le serveur compte le temps de vol depuis le joueur, comme ici.
    ctx.send("lancer", { x: a.x, y: a.y, z: a.z });
    voler(de.clone(), a.clone(), t, arret);
    son("elan", undefined, 0.45, 1.5);
    son("bulle", undefined, 0.5, 1.2);
  }

  /**
   * Ce que la bulle traverse : les joueurs et leurs pantins (soi-même, et un ami planté devant
   * le Ronflaon ne doit pas arrêter la seconde bulle).
   */
  const joueursEtPantins = () => {
    const ids: string[] = [];
    for (const [pid] of ctx.component("player").entries()) ids.push(pid);
    for (const [pid] of ctx.component("peepPart").entries()) ids.push(pid);
    return ids;
  };
  const rayon = (de: Vector3, a: Vector3, ignore: string[]) => {
    const q: { from: Vector3Like; to: Vector3Like; ignore: string[]; hit?: Vector3Like & { nx: number; ny: number; nz: number; distance: number } } = {
      from: { x: de.x, y: de.y, z: de.z },
      to: { x: a.x, y: a.y, z: a.z },
      ignore,
    };
    ctx.emit("physics:raycast", q as never);
    return q.hit;
  };
  type Vector3Like = { x: number; y: number; z: number };

  const ray = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
  const cTmp = new Vector3();
  const arcTmp = { x: 0, y: 0, z: 0 };
  const arcAvant = new Vector3();
  const arcApres = new Vector3();
  /** Met à jour la visée : le point visé, l'arc (coupé par les obstacles), le viseur et sa chance. */
  function majVisee(now: number) {
    const p = ctx.pose(ctx.selfId);
    if (!p) return;
    const capturee = document.pointerLockElement === canvas;
    // Le rayon de visée : à travers le pointeur, ou le centre de l'écran si la souris est capturée.
    if (capturee) {
      ray.origin.copyFrom(camera.position);
      camera.getTarget().subtractToRef(camera.position, ray.direction).normalize();
    } else {
      scene.createPickingRayToRef(scene.pointerX, scene.pointerY, null, ray, camera);
    }
    const ignore = joueursEtPantins();
    // Ce qui est entre la caméra et le joueur (sa propre tête, par-dessus l'épaule) ne compte pas :
    // le rayon part d'à côté de lui.
    const depart = Math.max(0, Vector3.Dot(camera.target.subtract(ray.origin), ray.direction));
    const origine = ray.origin.add(ray.direction.scale(depart));
    let loin = 160;
    let surBete: { id: string; v: Vue } | undefined;
    const sol = rayon(origine, origine.add(ray.direction.scale(loin)), ignore);
    loin = depart + (sol ? sol.distance : loin);
    // Les bestioles ne sont pas dans la physique : on teste leur silhouette (une sphère). Le point
    // visé est alors l'endroit où le rayon passe au plus près de leur cœur.
    for (const [id, v] of vues) {
      if (!v.m.racine.isEnabled()) continue;
      const bp = ctx.pose(id) ?? T().get(id);
      if (!bp) continue;
      centre(v, bp, cTmp);
      // Un peu plus large que la bestiole : viser « sur » elle n'a pas à être au pixel près.
      const r = v.e.taille * 0.75 + 0.15;
      const t = Vector3.Dot(cTmp.subtract(ray.origin), ray.direction);
      if (t < depart || t > loin + r + 0.5) continue;
      const proche = ray.origin.add(ray.direction.scale(t));
      if (Vector3.DistanceSquared(proche, cTmp) > r * r) continue;
      if (!surBete || t < loin) {
        loin = Math.min(loin, t);
        surBete = { id, v };
      }
    }
    const a = ray.origin.add(ray.direction.scale(loin));
    if (surBete) {
      const bp = ctx.pose(surBete.id) ?? T().get(surBete.id)!;
      centre(surBete.v, bp, cTmp);
      a.copyFrom(ray.origin.add(ray.direction.scale(Vector3.Dot(cTmp.subtract(ray.origin), ray.direction))));
    }
    const de = main(p, true);
    const corps = new Vector3(p.x, p.y, p.z);
    const up = hautEn(p);
    // Trop loin : la bulle tombe à la portée maximale, sur le sol en dessous.
    let tropLoin = false;
    if (Vector3.Distance(de, a) > PORTEE_LANCER) {
      tropLoin = true;
      a.copyFrom(de.add(a.subtract(de).normalize().scale(PORTEE_LANCER)));
      const bas = rayon(a.add(up.scale(4)), a.subtract(up.scale(40)), ignore);
      if (bas) a.set(bas.x, bas.y, bas.z);
      surBete = undefined;
    }
    const t = dureeVol(Vector3.Distance(corps, a));
    const v0 = vitesseDepart(de, a, up, t);
    // L'arc, segment par segment : un arbre, un mur ou une colline peuvent l'arrêter avant.
    let arret = t;
    let normale: Vector3 | undefined;
    const PAS = 14;
    arcAvant.copyFrom(de);
    for (let i = 1; i <= PAS; i++) {
      const ti = (t * i) / PAS;
      surArc(de, v0, up, ti, arcTmp);
      arcApres.set(arcTmp.x, arcTmp.y, arcTmp.z);
      // Le dernier bout est le but lui-même : on ne s'arrête pas au sol qu'on vise.
      const h = i < PAS ? rayon(arcAvant, arcApres, ignore) : undefined;
      if (h && Vector3.Distance(arcApres, a) > 0.4) {
        const seg = Vector3.Distance(arcAvant, arcApres);
        arret = (t * (i - 1)) / PAS + (t / PAS) * Math.min(1, h.distance / Math.max(seg, 1e-3));
        a.set(h.x, h.y, h.z);
        normale = new Vector3(h.nx, h.ny, h.nz);
        surBete = undefined;
        break;
      }
      arcAvant.copyFrom(arcApres);
    }
    if (!normale && sol && !surBete && !tropLoin) normale = new Vector3(sol.nx, sol.ny, sol.nz);
    lancerPret.de.copyFrom(de);
    lancerPret.a.copyFrom(a);
    lancerPret.t = t;
    lancerPret.arret = arret;
    lancerPret.valide = true;

    // Ce que la bulle toucherait si la bestiole ne bougeait plus : la plus proche du point d'arrivée.
    let cible: { id: string; v: Vue; etat: number; precision: Precision; chance: number; ecart: number } | undefined;
    for (const [id, v] of vues) {
      if (!v.m.racine.isEnabled()) continue;
      const bp = ctx.pose(id) ?? T().get(id);
      const b = ctx.component("bestiole").get(id);
      if (!bp || !b) continue;
      if (Vector3.Distance(a, new Vector3(bp.x, bp.y, bp.z)) > 8) continue;
      const ec = ecartAuCorps(a, bp, hautEn(bp), v.e);
      const j = juger(ec, v.e);
      if (j.precision === "frole" || j.precision === "rate") continue;
      if (!cible || ec < cible.ecart) {
        // Le Ronflaon qui attend une seconde bulle : avec la tienne, c'est sûr.
        const aide = v.e.cle === "ronflaon" && b.etat === ENBULLE && !!v.capture?.attente;
        const chance = aide ? 1 : chanceDeCapture(v.e, b.etat, j.precision, j.qualite);
        cible = { id, v, etat: b.etat, precision: j.precision, chance, ecart: ec };
      }
    }

    // L'arc : des points qui défilent vers le but.
    const pas = arret / POINTS;
    const defile = (now / 1000) % 1;
    for (let i = 0; i < POINTS; i++) {
      const ti = (i + defile) * pas;
      const m = points[i]!;
      m.setEnabled(ti <= arret);
      surArc(de, v0, up, ti, arcTmp);
      m.position.set(arcTmp.x, arcTmp.y, arcTmp.z);
      m.scaling.setAll(0.06 + 0.05 * (i / POINTS));
    }
    // La marque d'arrivée, à plat sur ce qu'elle touche (ou face au haut local, sur une bestiole).
    const n = normale ?? up;
    const q = redresse({ x: n.x, y: n.y, z: n.z }, { x: 0, y: 0, z: 0, w: 1 });
    marque.setEnabled(true);
    marque.position.copyFrom(a).addInPlace(n.scale(0.04));
    marque.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
    marque.scaling.setAll((RAYON_BULLE * 2 + 0.15) * (1 + Math.sin(now / 120) * 0.08));
    // Le cercle autour de la bestiole visée.
    const couleur = tropLoin ? "#ff9c4a" : !cible ? "#ffffff" : cible.chance >= 0.75 ? "#8dff6a" : cible.chance >= 0.4 ? "#ffe36b" : "#ff9c4a";
    matArc.emissiveColor = Color3.FromHexString(couleur);
    if (cible) {
      const bp = ctx.pose(cible.id) ?? cible.v.m.racine.position;
      const u = hautEn(bp);
      const qc = redresse({ x: u.x, y: u.y, z: u.z }, { x: 0, y: 0, z: 0, w: 1 });
      cercle.setEnabled(true);
      cercle.position.set(bp.x, bp.y, bp.z).addInPlace(u.scale(cible.v.e.vol > 0 ? -cible.v.e.taille * 0.4 : 0.05));
      cercle.rotationQuaternion!.set(qc.x, qc.y, qc.z, qc.w);
      cercle.scaling.setAll((rayonCorps(cible.v.e) + RAYON_BULLE) * 2 * (1 + Math.sin(now / 90) * 0.04));
      matCercle.emissiveColor = Color3.FromHexString(couleur);
    } else cercle.setEnabled(false);

    // Le viseur HTML : au pointeur (ou au centre), avec la chance.
    viseur.hidden = false;
    if (capturee) {
      viseur.style.left = "50%";
      viseur.style.top = "50%";
    } else {
      viseur.style.left = `${scene.pointerX}px`;
      viseur.style.top = `${scene.pointerY}px`;
    }
    viseur.style.setProperty("--c", couleur);
    viseur.classList.toggle("sur", !!cible);
    const reste = Math.max(0, prochainLancer - now) / (ENTRE_LANCERS * 1000);
    viseurRecharge.hidden = reste <= 0;
    viseurRecharge.style.setProperty("--k", String(1 - reste));
    let html = "";
    if (tropLoin) html = `Trop loin <small>${PORTEE_LANCER} m au plus : la bulle tombera avant</small>`;
    else if (cible) {
      const e = cible.v.e;
      const ou = cible.precision === "parfait" ? "en plein cœur ★" : "au bord : vise le cœur";
      if (e.cle === "ronflaon") {
        const aide = cible.chance >= 1;
        html = aide
          ? `${e.nom} · <b>seconde bulle : à coup sûr</b><small>il est déjà dans la bulle de quelqu'un</small>`
          : `${e.nom} · <b>${pct(cible.chance)}</b><small>seul, c'est presque impossible : il faut deux bulles de deux joueurs</small>`;
      } else if (cible.etat === ENBULLE) html = `${e.nom} <small>déjà dans une bulle</small>`;
      else html = `${e.nom} · <b>${pct(cible.chance)}</b><small>${etatEnMots(e, cible.etat)} · ${ou}</small>`;
    }
    if (viseurInfo.dataset.h !== html) {
      viseurInfo.dataset.h = html;
      viseurInfo.innerHTML = html;
      viseurInfo.hidden = html === "";
    }
  }

  // --- Clavier -------------------------------------------------------------------------------------
  const avant = new Vector3();
  addEventListener("keydown", (ev) => {
    try {
      if (ev.repeat || isTyping()) return;
      if (ev.code === "KeyB") {
        // Un appui bref : le bestiaire ; maintenu : la roue (voir plus bas).
        if (!fen.hidden) {
          fen.hidden = true;
          return;
        }
        appuyerB();
      } else if (ev.code === "Escape") {
        if (vise) finirVisee();
        else if (!fen.hidden) fen.hidden = true;
      } else if (ev.code === "KeyC") {
        if (!fen.hidden || roueOuverte) return;
        commencerVisee();
      } else if (ev.code === "KeyF") {
        if (roueOuverte) return;
        const d = moiDresseur();
        if (!d?.actif) return;
        if (performance.now() < (recharges.get(d.actif) ?? 0)) {
          son("erreur", undefined, 0.4);
          return;
        }
        // Là où regarde la caméra (le serveur la ramène sur l'horizontale locale).
        ctx.camera.getTarget().subtractToRef(ctx.camera.position, avant);
        ctx.send("pouvoir", { dx: avant.x, dy: avant.y, dz: avant.z });
      }
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });
  addEventListener("keyup", (ev) => {
    try {
      if (ev.code === "KeyB") relacherB();
      if (ev.code !== "KeyC" || !vise) return;
      lancerBulle();
      finirVisee();
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });
  // Clic droit : on renonce. Perdre la fenêtre aussi (sinon C resterait « enfoncé »).
  canvas.addEventListener("pointerdown", (ev) => {
    if (vise && ev.button === 2) finirVisee();
  });
  canvas.addEventListener("contextmenu", (ev) => {
    if (vise || roueOuverte) ev.preventDefault();
  });
  addEventListener("blur", () => {
    finirVisee();
    bTenu = false;
    clearTimeout(minuteurB);
    if (roueOuverte) fermerRoue(undefined);
  });

  // --- La roue (B maintenu) ------------------------------------------------------------------------
  const roue = creerRoue(racine);
  let roueOuverte = false;
  let bTenu = false;
  let minuteurB = 0;
  /** La part désignée (elle le reste quand la souris revient au centre). */
  let roueVise: number | undefined;
  const manche = { x: 0, y: 0 };
  const capturee = () => document.pointerLockElement === canvas;
  const maCollection = () => depuisTexte(moiDresseur()?.collection ?? "");
  const disponibles = () => {
    const col = maCollection();
    return ESPECES.map((e) => !!col[e.cle]);
  };

  let appuiB = 0;
  function appuyerB() {
    bTenu = true;
    appuiB = performance.now();
    clearTimeout(minuteurB);
    minuteurB = window.setTimeout(() => {
      try {
        if (bTenu) ouvrirRoue();
      } catch (err) {
        console.error("[bestioles]", err);
      }
    }, APPUI_LONG);
  }
  function relacherB() {
    if (!bTenu) return;
    bTenu = false;
    clearTimeout(minuteurB);
    if (roueOuverte) fermerRoue(roueVise);
    // Un appui bref ; s'il a duré (une image lente a retardé la roue), on n'ouvre rien.
    else if (performance.now() - appuiB < APPUI_LONG + 80) ouvrirBestiaire();
  }
  function ouvrirBestiaire() {
    fen.hidden = false;
    rendu = "";
    dessinerBestiaire();
  }
  function ouvrirRoue() {
    if (roueOuverte || !moiDresseur()) return;
    // Rien de capturé : rien à choisir, le bestiaire explique.
    if (!disponibles().some(Boolean)) {
      bTenu = false;
      ouvrirBestiaire();
      return;
    }
    finirVisee();
    roueOuverte = true;
    roueVise = undefined;
    manche.x = manche.y = 0;
    majRoue();
    roue.ouvrir();
    son("ouvrir", undefined, 0.35, 1.35);
  }
  /** Ferme la roue ; `i` : l'espèce à appeler (si on l'a, et si ce n'est pas déjà elle). */
  function fermerRoue(i: number | undefined) {
    if (!roueOuverte) return;
    roueOuverte = false;
    bTenu = false;
    clearTimeout(minuteurB);
    const e = i !== undefined ? ESPECES[i] : undefined;
    const d = moiDresseur();
    if (e && d && maCollection()[e.cle] && d.actif !== e.cle) {
      roue.maj(etatsRoue(), d.actif, i, undefined);
      roue.fermer(true);
      ctx.send("choisir", { espece: e.cle });
      son("declic", undefined, 0.55, 1.1);
    } else {
      roue.fermer(false);
      son("fermer", undefined, 0.25, 1.2);
    }
  }
  function etatsRoue() {
    const col = maCollection();
    const now = performance.now();
    const etats = new Map<string, EtatCase>();
    for (const e of ESPECES) etats.set(e.cle, { n: col[e.cle] ?? 0, reste: Math.max(0, ((recharges.get(e.cle) ?? 0) - now) / 1000) });
    return etats;
  }
  function majRoue() {
    roue.maj(etatsRoue(), moiDresseur()?.actif ?? "", roueVise, capturee() ? manche : undefined);
  }
  function viser(i: number | undefined) {
    if (i === undefined || i === roueVise) return;
    roueVise = i;
    son("clic", undefined, disponibles()[i] ? 0.25 : 0.12, 1.3 + i * 0.06);
  }
  // Roue ouverte, la souris et les chiffres sont à elle : on les attrape avant les autres plugins
  // (la caméra ne tourne pas, le combat ne tire pas et ne change pas d'arme).
  const garder = (ev: Event) => {
    ev.stopPropagation();
    if (ev.cancelable) ev.preventDefault();
  };
  addEventListener(
    "pointermove",
    (ev) => {
      if (!roueOuverte) return;
      try {
        if (capturee()) {
          pousser(manche, ev.movementX, ev.movementY);
          viser(part(manche.x, manche.y, ESPECES.length));
        } else {
          const r = roue.racine.getBoundingClientRect();
          viser(part(ev.clientX - r.left, ev.clientY - r.top, ESPECES.length));
        }
      } catch (err) {
        console.error("[bestioles]", err);
      }
      ev.stopPropagation();
    },
    true,
  );
  addEventListener(
    "pointerdown",
    (ev) => {
      if (!roueOuverte) return;
      garder(ev);
      if (ev.button === 0) fermerRoue(roueVise);
      else if (ev.button === 2) fermerRoue(undefined);
    },
    true,
  );
  addEventListener(
    "wheel",
    (ev) => {
      if (!roueOuverte) return;
      garder(ev);
      viser(suivante(roueVise, ev.deltaY > 0 ? 1 : -1, disponibles()));
    },
    { capture: true, passive: false },
  );
  addEventListener(
    "keydown",
    (ev) => {
      if (!roueOuverte) return;
      const m = /^Digit([1-9])$/.exec(ev.code) ?? /^Numpad([1-9])$/.exec(ev.code);
      if (m) {
        garder(ev);
        const i = Number(m[1]) - 1;
        if (i < ESPECES.length && disponibles()[i]) fermerRoue(i);
        else son("erreur", undefined, 0.3);
      } else if (ev.code === "Escape") {
        garder(ev);
        fermerRoue(undefined);
      }
    },
    true,
  );
  ctx.on("camera:reglage", (r) => {
    if (roueOuverte) r.sensibilite = 0;
  });

  // En visant : la caméra passe légèrement à l'épaule, la souris tourne moins vite.
  ctx.on("camera:reglage", (r) => {
    if (!vise) return;
    r.epaule = Math.max(r.epaule, 0.45);
    r.sensibilite *= 0.75;
  });

  // --- Les compagnons et les carapaces ------------------------------------------------------------
  /**
   * La bestiole qui accompagne un joueur : elle marche derrière lui (compagnon.ts), un anneau à
   * la couleur de son dresseur sous les pattes, son nom et celui du dresseur au-dessus (chez les
   * autres), et un fil de bulles qui la relie à lui quand elle traîne loin derrière.
   */
  interface Compagnon {
    m: Modele;
    e: Espece;
    /** Le point du sol sous elle. */
    pos: Vector3;
    cap: number;
    vitesse: number;
    /** Elle sort de sa bulle à ce moment (ms) : invisible avant, puis elle grandit d'un bond. */
    sortie: number;
    anneau: Mesh;
    nom: HTMLElement;
    perles: InstancedMesh[];
    /** Le fil se montre jusqu'à ce moment (ms), en plus de quand elle est loin. */
    lien: number;
  }
  const compagnons = new Map<string, Compagnon>();
  /** La dernière bestiole vue avec chaque joueur ("" = aucune) : un changement se joue en bulles. */
  const dejaVu = new Map<string, string>();
  const sourceBulle = MeshBuilder.CreateSphere("bt-compagnon-perle", { diameter: 1, segments: 10 }, scene);
  sourceBulle.material = fx.savon;
  sourceBulle.position.set(0, -20000, 0);
  sourceBulle.isPickable = false;
  const PERLES = 7;
  const matsAnneau = new Map<string, StandardMaterial>();
  const matAnneau = (couleur: string) => {
    let m = matsAnneau.get(couleur);
    if (!m) {
      m = new StandardMaterial(`bt-anneau-${couleur}`, scene);
      const c = Color3.FromHexString(/^#[0-9a-f]{6}$/i.test(couleur) ? couleur : "#9be36a");
      m.emissiveColor = c;
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.disableLighting = true;
      m.alpha = 0.75;
      matsAnneau.set(couleur, m);
    }
    return m;
  };
  const couleurDe = (pid: string) => ctx.component("peep").get(pid)?.color ?? "#9be36a";
  const nomDe = (pid: string) => ctx.component("player").get(pid)?.name ?? "";

  function creerCompagnon(pid: string, e: Espece, pos: Vector3, sortie: number): Compagnon {
    const m = fab.creer(e.cle);
    const anneau = MeshBuilder.CreateTorus(`bt-anneau-${pid}`, { diameter: 1, thickness: 0.07, tessellation: 36 }, scene);
    anneau.material = matAnneau(couleurDe(pid));
    anneau.isPickable = false;
    anneau.rotationQuaternion = new Quaternion();
    const nom = el("div", "bt-nom bt-a");
    nom.hidden = true;
    calque.append(nom);
    const perles: InstancedMesh[] = [];
    for (let i = 0; i < PERLES; i++) {
      const b = sourceBulle.createInstance(`bt-perle-${pid}-${i}`);
      b.isPickable = false;
      b.setEnabled(false);
      perles.push(b);
    }
    const c: Compagnon = { m, e, pos: pos.clone(), cap: 0, vitesse: 0, sortie, anneau, nom, perles, lien: 0 };
    m.racine.setEnabled(false);
    anneau.setEnabled(false);
    compagnons.set(pid, c);
    return c;
  }
  function oublierCompagnon(c: Compagnon) {
    fab.detruire(c.m);
    c.anneau.dispose();
    c.nom.remove();
    for (const b of c.perles) b.dispose();
  }

  /** Le sol sous un point (le long du haut local), ou undefined. */
  const solTmp = new Vector3();
  function solSous(x: number, y: number, z: number, au: number, sous: number, ignore: string[]): Vector3 | undefined {
    haut(x, y, z, uTmp);
    const q: { from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; ignore: string[]; hit?: { x: number; y: number; z: number } } = {
      from: { x: x + uTmp.x * au, y: y + uTmp.y * au, z: z + uTmp.z * au },
      to: { x: x - uTmp.x * sous, y: y - uTmp.y * sous, z: z - uTmp.z * sous },
      ignore,
    };
    ctx.emit("physics:raycast", q as never);
    return q.hit ? solTmp.set(q.hit.x, q.hit.y, q.hit.z) : undefined;
  }

  /** Une bulle qui monte de la main du joueur et file au sol, où la bestiole sortira. */
  function appeler(pid: string, e: Espece, p: { x: number; y: number; z: number }, ignore: string[]) {
    const up = hautEn(p);
    // Devant soi (là où regarde la caméra) ; chez les autres, vers nous (on voit la scène).
    const dir = new Vector3();
    if (pid === ctx.selfId) camera.getTarget().subtractToRef(camera.position, dir);
    else {
      const m = moiPos();
      if (m) m.subtractToRef(vec(p), dir);
    }
    dir.subtractInPlace(up.scale(Vector3.Dot(dir, up)));
    if (dir.lengthSquared() < 1e-6) dir.set(1, 0, 0).subtractInPlace(up.scale(up.x));
    dir.normalize();
    const loin = distanceSuivi(e.taille) + 0.8;
    const visee = vec(p).addInPlace(dir.scale(loin));
    const sol = solSous(visee.x, visee.y, visee.z, 3, 8, ignore);
    const point = sol ? sol.clone() : visee.subtractInPlace(up.scale(1.2));
    const de = main(p, pid === ctx.selfId);
    const t = 0.42;
    const c = creerCompagnon(pid, e, point, performance.now() + t * 1000);
    haut(point.x, point.y, point.z, uTmp);
    c.cap = Math.atan2(-dir.x, -dir.z); // provisoire : corrigé à la première image
    c.lien = performance.now() + 2200;
    voler(de, point.add(up.scale(0.25)), t);
    fx.animer(t, () => {}, () => {
      const centreC = point.add(up.scale(e.vol > 0 ? e.vol * 0.8 : e.taille * 0.4));
      fx.jaillir(centreC, e.couleur, 16, { vitesse: 3.2, duree: 0.6, taille: 0.11, gravite: 5 });
      fx.jaillir(centreC, "#ffffff", 8, { vitesse: 2, duree: 0.5, taille: 0.07, gravite: -1, monte: 1.5 });
      fx.anneau(point.add(up.scale(0.05)), couleurDe(pid), 1.4, 0.55, 0.06);
      sonEn(centreC, "magie", 0.35, 1.5);
      if (pid === ctx.selfId) fx.mot(centreC.add(up.scale(0.9)), `${e.nom} !`, "prise", 1);
    });
  }

  /** Elle rentre : la bulle l'enveloppe, puis file se loger dans la main de son dresseur. */
  function rappeler(pid: string, c: Compagnon) {
    const depart = c.m.racine.position.clone();
    const up = hautEn(depart);
    const centreC = depart.add(up.scale(c.e.vol > 0 ? 0 : c.e.taille * 0.4 * echelleCompagnon(c.e.taille)));
    const b = fx.bulle("bt-rappel", 1);
    const diam = Math.max(0.8, c.e.taille * echelleCompagnon(c.e.taille) * 1.5);
    const echelle0 = c.m.corps.scaling.x;
    c.anneau.setEnabled(false);
    c.nom.hidden = true;
    for (const p of c.perles) p.setEnabled(false);
    sonEn(centreC, "bulle", 0.45, 0.9);
    const pos = new Vector3();
    fx.animer(
      0.55,
      (k) => {
        if (k < 0.4) {
          const g = k / 0.4;
          b.position.copyFrom(centreC);
          b.scaling.setAll(diam * ressort(g));
          c.m.corps.scaling.setAll(echelle0 * (1 - 0.75 * lisse(g)));
        } else {
          c.m.racine.setEnabled(false);
          const g = lisse((k - 0.4) / 0.6);
          const p = ctx.pose(pid);
          const a = p ? main(p, pid === ctx.selfId) : centreC;
          Vector3.LerpToRef(centreC, a, g, pos);
          pos.addInPlace(up.scale(Math.sin(g * Math.PI) * 0.9));
          b.position.copyFrom(pos);
          b.scaling.setAll(diam * (1 - 0.8 * g));
        }
      },
      () => {
        fx.jaillir(b.position, "#d9f2ff", 7, { vitesse: 1.6, duree: 0.35, taille: 0.06, gravite: -1, monte: 1 });
        sonEn(b.position, "pop", 0.35, 1.7);
        b.dispose();
        oublierCompagnon(c);
      },
    );
  }

  /** Une image de la vie d'un compagnon : il rattrape son dresseur, se pose au sol, le regarde. */
  const loc = { x: 0, y: 0, z: 0 };
  const dirM = { x: 0, y: 0, z: 0 };
  const qCap = new Quaternion();
  const qHaut = new Quaternion();
  const perle = new Vector3();
  function suivre(pid: string, c: Compagnon, p: { x: number; y: number; z: number }, dt: number, now: number, ignore: string[]) {
    const e = c.e;
    const echelle = echelleCompagnon(e.taille);
    const R = distanceSuivi(e.taille);
    haut(p.x, p.y, p.z, uTmp);
    const up = new Vector3(uTmp.x, uTmp.y, uTmp.z);
    versLocal(uTmp, { x: p.x - c.pos.x, y: p.y - c.pos.y, z: p.z - c.pos.z }, loc);
    let dh = Math.hypot(loc.x, loc.z);
    const sortie = now >= c.sortie;
    if (dh > TROP_LOIN && sortie) {
      // Trop loin (il a sauté d'une falaise, pris la Rafale…) : elle le rejoint d'un « pop ».
      const k = R / dh;
      versMonde(uTmp, -loc.x * k, -loc.z * k, dirM);
      c.pos.set(p.x + dirM.x, p.y + dirM.y, p.z + dirM.z).subtractInPlace(up.scale(1));
      const s = solSous(c.pos.x, c.pos.y, c.pos.z, 3, 8, ignore);
      if (s) c.pos.copyFrom(s);
      fx.jaillir(c.pos.add(up.scale(0.4)), e.couleur, 10, { vitesse: 2.4, duree: 0.45, taille: 0.09, gravite: 4 });
      fx.anneau(c.pos.add(up.scale(0.05)), couleurDe(pid), 1, 0.4, 0.05);
      sonEn(c.pos, "pop", 0.4, 1.4);
      c.vitesse = 0;
      c.lien = now + 900;
      versLocal(uTmp, { x: p.x - c.pos.x, y: p.y - c.pos.y, z: p.z - c.pos.z }, loc);
      dh = Math.hypot(loc.x, loc.z);
    }
    // Elle court vers lui tant qu'elle est trop loin, s'arrête à sa distance.
    if (sortie) {
      const voulue = vitesseSuivi(dh - R);
      c.vitesse += (voulue - c.vitesse) * Math.min(1, dt * (voulue > c.vitesse ? 6 : 9));
      const pas = Math.min(c.vitesse * dt, Math.max(0, dh - R * 0.85));
      if (dh > 1e-3 && pas > 0) {
        versMonde(uTmp, (loc.x / dh) * pas, (loc.z / dh) * pas, dirM);
        c.pos.x += dirM.x;
        c.pos.y += dirM.y;
        c.pos.z += dirM.z;
      }
      // Le sol sous ses pattes (pentes, marches, toits), lissé.
      const h = Math.max(0, Vector3.Dot(vec(p).subtractInPlace(c.pos), up));
      const s = solSous(c.pos.x, c.pos.y, c.pos.z, h + 1.2, 6, ignore);
      if (s) {
        const ecart = Vector3.Dot(s.subtract(c.pos), up);
        c.pos.addInPlace(up.scale(Math.abs(ecart) > 3 ? ecart : ecart * Math.min(1, dt * 14)));
      }
    }
    // Elle regarde où elle va, ou son dresseur quand elle l'attend (en jetant un œil alentour).
    if (dh > 0.2) {
      const vers = Math.atan2(loc.x, loc.z) + (c.vitesse < 0.3 ? Math.sin(temps * 0.6 + c.m.phase) * 0.6 : 0);
      c.cap = tourner(c.cap, vers, dt * (c.vitesse > 0.3 ? 10 : 3));
    }
    // Où on la dessine.
    const bob = e.vol > 0 ? e.vol * 0.75 + Math.sin(temps * 2.2 + c.m.phase) * 0.12 : 0;
    const k = sortie ? Math.min(1, (now - c.sortie) / 380) : 0;
    c.m.racine.setEnabled(sortie);
    c.m.racine.position.copyFrom(c.pos).addInPlace(up.scale(bob));
    redresse(uTmp, qp);
    qHaut.set(qp.x, qp.y, qp.z, qp.w);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, c.cap, qCap);
    qHaut.multiplyToRef(qCap, c.m.racine.rotationQuaternion!);
    anime(c.m, temps, FLANE, c.vitesse, echelle * (sortie ? ressort(k) : 0));
    // L'anneau à la couleur du dresseur, sous elle.
    c.anneau.setEnabled(sortie);
    c.anneau.position.copyFrom(c.pos).addInPlace(up.scale(0.04));
    c.anneau.rotationQuaternion!.copyFrom(qHaut);
    const rAnneau = Math.max(0.55, e.taille * echelle * 1.15) * (sortie ? ressort(k) : 0);
    c.anneau.scaling.set(rAnneau * (1 + Math.sin(temps * 3) * 0.04), 1, rAnneau * (1 + Math.sin(temps * 3) * 0.04));
    // Son nom et celui de son dresseur (chez les autres, d'assez près).
    const moi = ctx.pose(ctx.selfId);
    const dMoi = moi ? Math.hypot(moi.x - c.pos.x, moi.y - c.pos.y, moi.z - c.pos.z) : Infinity;
    if (pid !== ctx.selfId && sortie && dMoi < 22) {
      const texte = `${e.nom} · ${nomDe(pid)}`;
      if (c.nom.textContent !== texte) c.nom.textContent = texte;
      c.nom.style.borderColor = couleurDe(pid);
      placer(c.nom, c.pos.add(up.scale(bob + e.taille * echelle * 1.15 + 0.35)));
    } else c.nom.hidden = true;
    // Le fil de bulles, de la main du dresseur à elle : quand elle traîne loin, et juste après l'appel.
    const fil = Math.max(sortie && now < c.lien ? Math.min(1, (c.lien - now) / 500) : 0, Math.min(1, Math.max(0, (dh - R - 1.5) / 3)));
    const de = main(p, false);
    const a = c.pos.add(up.scale(bob + e.taille * echelle * 0.5));
    for (let i = 0; i < PERLES; i++) {
      const b = c.perles[i]!;
      if (fil <= 0.02 || !sortie) {
        b.setEnabled(false);
        continue;
      }
      const t = (i + 1) / (PERLES + 1);
      Vector3.LerpToRef(de, a, t, perle);
      // Il pend un peu, et des ondes y courent vers la bestiole.
      perle.addInPlace(up.scale(-Math.sin(t * Math.PI) * 0.35));
      b.setEnabled(true);
      b.position.copyFrom(perle);
      b.scaling.setAll(fil * (0.1 + 0.05 * Math.sin(temps * 7 - i * 0.9)));
    }
  }

  const matCarapace = new StandardMaterial("bt-carapace", scene);
  matCarapace.diffuseColor = Color3.FromHexString("#b8b0a0");
  matCarapace.emissiveColor = new Color3(0.35, 0.32, 0.25);
  matCarapace.alpha = 0.35;
  const carapaces = new Map<string, Mesh>();

  // --- Chaque image ----------------------------------------------------------------------------------
  const w3 = new Vector3();
  const proj = new Vector3();
  const qTmp = new Quaternion();
  const qBranle = new Quaternion();
  const qp = { x: 0, y: 0, z: 0, w: 1 };
  const axeX = new Vector3(1, 0, 0);
  const axeZ = new Vector3(0, 0, 1);
  let temps = 0;
  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    const now = performance.now();
    const moi = ctx.pose(ctx.selfId);
    const eclat = now < eclatFin;
    // Les bulles de savon chatoient (une teinte qui tourne lentement sur les bords).
    const teinte = Color3.FromHSV((temps * 40) % 360, 0.35, 1);
    fx.savon.emissiveFresnelParameters!.leftColor = teinte;

    // Les bestioles sauvages.
    let proche: { v: Vue; d: number } | undefined;
    for (const [id, v] of vues) {
      const b = ctx.component("bestiole").get(id);
      const p = ctx.pose(id) ?? T().get(id);
      if (!b || !p) continue;
      const d = moi ? Math.hypot(moi.x - p.x, moi.y - p.y, moi.z - p.z) : Infinity;
      const visible = d < 140 && now >= v.cache;
      v.m.racine.setEnabled(visible);
      if (v.capture) v.capture.mesh.setEnabled(visible);
      // Ses réactions : un « ! » quand elle te repère, elle souffle, elle s'endort.
      if (b.etat !== v.etat) {
        if (d < 45 && b.etat === FUIT && (v.etat === FLANE || v.etat === ESSOUFFLEE)) {
          emote(v, "!");
          sonEn(w3.set(p.x, p.y, p.z), "clic", 0.5, 1.9);
        } else if (d < 45 && b.etat === ESSOUFFLEE) emote(v, "💦", "#9fd8ff");
        else if (d < 45 && b.etat === DORT && v.e.cle !== "ronflaon") emote(v, "💤", "#c7b8ff");
        v.etat = b.etat;
      }
      if (!visible && !(eclat && d < 150)) {
        v.nom.hidden = true;
        v.emote.hidden = true;
        continue;
      }
      w3.set(p.x, p.y, p.z);
      const dist = Vector3.Distance(w3, v.avant);
      v.vitesse += (Math.min(10, dist / Math.max(dt, 1e-3)) - v.vitesse) * Math.min(1, dt * 6);
      v.avant.copyFrom(w3);
      v.m.racine.position.copyFrom(w3);
      v.m.racine.rotationQuaternion!.set(p.qx ?? 0, p.qy ?? 0, p.qz ?? 0, p.qw ?? 1);
      haut(p.x, p.y, p.z, uTmp);
      if (b.etat === ENBULLE) dansLaBulle(v, p, now);
      else {
        if (v.capture) {
          v.capture.mesh.dispose();
          v.capture = undefined;
        }
        anime(v.m, temps, b.etat, v.vitesse);
      }
      if (d < 25 && b.etat !== ENBULLE && (!proche || d < proche.d)) proche = { v, d };
      // Le nom au-dessus, de près (ou de loin pendant l'Éclat), et le compte à rebours du Ronflaon.
      const attente = v.capture?.attente ? Math.max(0, (v.capture.attente - now) / 1000) : 0;
      const montrer = d < 14 || (eclat && d < 150) || (attente > 0 && d < 80);
      const dessus = v.e.vol + v.e.taille * (b.etat === ENBULLE ? 1.55 : 1.15) + 0.25;
      proj.set(p.x + uTmp.x * dessus, p.y + uTmp.y * dessus, p.z + uTmp.z * dessus);
      if (montrer) {
        const texte =
          attente > 0
            ? `🫧 ${v.e.nom} : une 2ᵉ bulle ! ${Math.ceil(attente)} s`
            : eclat && d >= 14
              ? `✨ ${v.e.nom} · ${Math.round(d)} m`
              : `${v.e.nom} ${ETAT[b.etat] ?? ""}`;
        if (v.nom.textContent !== texte) v.nom.textContent = texte;
        v.nom.classList.toggle("eclat", eclat && attente <= 0);
        v.nom.classList.toggle("attente", attente > 0);
        placer(v.nom, proj);
      } else v.nom.hidden = true;
      if (!v.emote.hidden) placer(v.emote, proj.addInPlace(new Vector3(uTmp.x, uTmp.y, uTmp.z).scale(montrer ? 0.45 : 0)));
      // Le Ronflaon ronfle.
      if (v.e.cle === "ronflaon" && d < 35 && now > v.ronfle && b.etat !== ENBULLE) {
        v.ronfle = now + 3200;
        son("souffle", id, 0.6, 0.35);
      }
    }
    if (vise) majVisee(now);
    if (roueOuverte) majRoue();
    indice.hidden = vise || roueOuverte || !proche || !fen.hidden;
    if (!indice.hidden && proche) {
      const cle = `${proche.v.e.cle}`;
      if (indice.dataset.cle !== cle) {
        indice.dataset.cle = cle;
        indice.replaceChildren(
          document.createTextNode(`${proche.v.e.nom} · maintiens `),
          el("kbd", "", "C"),
          document.createTextNode(" pour viser, relâche pour lancer la bulle"),
        );
      }
    }

    // Les compagnons (tous les joueurs), qui suivent leur dresseur.
    const vus = new Set<string>();
    const ignore: string[] = [];
    for (const [pid] of ctx.component("player").entries()) ignore.push(pid);
    for (const [pid] of ctx.component("peepPart").entries()) ignore.push(pid);
    for (const [pid, d] of ctx.component("dresseur").entries()) {
      const e = d.actif ? PAR_CLE.get(d.actif) : undefined;
      const p = ctx.pose(pid);
      // Carapace.
      let cara = carapaces.get(pid);
      if (d.carapace && p) {
        if (!cara) {
          cara = MeshBuilder.CreateSphere("bt-carapace", { diameter: 2.6, segments: 16 }, scene);
          cara.material = matCarapace;
          cara.isPickable = false;
          carapaces.set(pid, cara);
        }
        haut(p.x, p.y, p.z, uTmp);
        cara.position.set(p.x + uTmp.x * 0.5, p.y + uTmp.y * 0.5, p.z + uTmp.z * 0.5);
        cara.scaling.setAll(1 + Math.sin(temps * 6) * 0.03);
      } else if (cara) {
        cara.dispose();
        carapaces.delete(pid);
      }
      if (!p) continue;
      vus.add(pid);
      let c = compagnons.get(pid);
      const avant = dejaVu.get(pid);
      const voulu = e?.cle ?? "";
      if (avant !== voulu) {
        dejaVu.set(pid, voulu);
        // Un changement : l'ancienne rentre dans sa bulle, la nouvelle en sort. À la première
        // vue (on arrive, il revient), elle est déjà là, sans bulle.
        if (c) {
          compagnons.delete(pid);
          if (avant !== undefined) rappeler(pid, c);
          else oublierCompagnon(c);
          c = undefined;
        }
        if (e) {
          if (avant !== undefined) appeler(pid, e, p, ignore);
          else {
            haut(p.x, p.y, p.z, uTmp);
            const sol = solSous(p.x, p.y, p.z, 0.5, 4, ignore);
            creerCompagnon(pid, e, sol ? sol.clone() : vec(p), 0);
          }
        }
        if (pid === ctx.selfId) {
          hud.classList.remove("flash");
          void hud.offsetWidth;
          hud.classList.add("flash");
        }
        c = compagnons.get(pid);
      }
      if (!c || !e) continue;
      suivre(pid, c, p, dt, now, ignore);
    }
    for (const [pid, c] of compagnons) {
      if (vus.has(pid)) continue;
      oublierCompagnon(c);
      compagnons.delete(pid);
    }
    for (const pid of dejaVu.keys()) if (!vus.has(pid)) dejaVu.delete(pid);

    // Le petit encart du compagnon.
    const d = moiDresseur();
    const e = d?.actif ? PAR_CLE.get(d.actif) : undefined;
    const col = depuisTexte(d?.collection ?? "");
    const nb = Object.keys(col).length;
    hud.hidden = !d || (nb === 0 && vues.size === 0);
    if (!hud.hidden) {
      const fin = e ? (recharges.get(e.cle) ?? 0) : 0;
      const reste = Math.max(0, (fin - now) / 1000);
      const cle = `${e?.cle}|${Math.ceil(reste)}|${nb}`;
      if (hud.dataset.cle !== cle) {
        hud.dataset.cle = cle;
        hud.replaceChildren();
        if (e) {
          hud.append(el("b", "", e.nom), document.createTextNode(" t'accompagne"), el("br"));
          hud.append(el("kbd", "", "F"), document.createTextNode(` ${e.pouvoir.nom}${reste > 0 ? ` (${Math.ceil(reste)} s)` : " : prêt !"}`));
          const barre = el("div", "bt-barre");
          barre.append(el("i"));
          hud.append(barre);
        } else {
          hud.append(el("b", "", "Aucune bestiole avec toi"), el("br"), document.createTextNode("Maintiens C pour viser une bestiole"));
        }
        hud.append(el("br"), el("kbd", "", "B"), document.createTextNode(` bestiaire (${nb}/${ESPECES.length})`));
        if (nb > 1) hud.append(el("br"), document.createTextNode("maintiens "), el("kbd", "", "B"), document.createTextNode(" : changer de bestiole"));
      }
      const i = hud.querySelector<HTMLElement>(".bt-barre i");
      if (i && e) i.style.width = `${100 * (1 - Math.min(1, reste / e.pouvoir.recharge))}%`;
    }
    if (!fen.hidden) dessinerBestiaire();

    fx.maj(dt);
  });

  /**
   * Une bestiole prise dans la bulle : la bulle l'enveloppe (elle grossit en rebondissant), la
   * soulève un peu, puis se secoue N fois, de plus en plus fort ; entre deux, elle luit.
   */
  function dansLaBulle(v: Vue, p: { x: number; y: number; z: number }, now: number) {
    let c = v.capture;
    if (!c) {
      // Arrivé en cours de route (ou message perdu) : une bulle immobile.
      c = v.capture = { mesh: fx.bulle("bt-prise", 1), debut: now - ENGLOBE * 1000, secousses: now, n: 0, attente: 0, jouee: -1 };
    }
    const up = new Vector3(uTmp.x, uTmp.y, uTmp.z);
    const k = Math.min(1, (now - c.debut) / (ENGLOBE * 1000));
    const diametre = Math.max(1, v.e.taille * 1.55);
    const leve = lisse(k) * (0.25 + v.e.taille * 0.1);
    const milieu = new Vector3(p.x, p.y, p.z).addInPlace(up.scale((v.e.vol > 0 ? 0 : v.e.taille * 0.48) + leve));
    // Les secousses.
    let angle = 0;
    let gonfle = 0;
    let axe = axeX;
    const ts = (now - c.secousses) / 1000;
    if (c.n > 0 && ts >= 0) {
      const i = Math.floor(ts / SECOUSSE);
      if (i < c.n) {
        const f = (ts - i * SECOUSSE) / SECOUSSE;
        if (i > c.jouee) {
          c.jouee = i;
          sonEn(milieu, "declic", 0.8, 0.55 + i * 0.12);
          sonEn(milieu, "bulle", 0.35, 0.6 + i * 0.1);
        }
        if (f < 0.5) {
          const g = f / 0.5;
          angle = Math.sin(g * Math.PI * 3) * (1 - g) * (0.32 + i * 0.06) * (i % 2 ? -1 : 1);
          gonfle = Math.sin(g * Math.PI) * 0.06;
        }
        axe = i % 2 ? axeZ : axeX;
      } else {
        // Toutes les secousses passées : elle luit, le verdict tombe.
        gonfle = Math.sin(ts * 25) * 0.025;
      }
    } else if (c.attente) {
      // Le Ronflaon retenu : la bulle peine, elle se tord sous le poids.
      gonfle = Math.sin(now / 140) * 0.05;
      angle = Math.sin(now / 230) * 0.05;
    }
    const s = (0.3 + 0.7 * ressort(k)) * diametre;
    c.mesh.position.copyFrom(milieu);
    qTmp.copyFrom(v.m.racine.rotationQuaternion!);
    Quaternion.RotationAxisToRef(axe, angle, qBranle);
    qTmp.multiplyToRef(qBranle, c.mesh.rotationQuaternion!);
    c.mesh.scaling.set(s * (1 + gonfle), s * (1 - gonfle), s * (1 + gonfle));
    // La bestiole, dedans : rapetissée, soulevée, endormie de surprise, et qui tangue avec la bulle.
    const echelle = 1 - lisse(k) * 0.18;
    v.m.racine.rotationQuaternion!.copyFrom(c.mesh.rotationQuaternion!);
    const bas = v.e.vol > 0 ? 0 : v.e.taille * 0.48 * echelle;
    v.m.racine.position.copyFrom(milieu).subtractInPlace(up.scale(bas));
    anime(v.m, temps, ENBULLE, 0, echelle);
  }
}
