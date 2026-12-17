/**
 * Les bestioles, côté client : leur allure (modeles.ts), leurs réactions, la visée et le lancer
 * de bulle (C), la capture qui se secoue, le bestiaire (B), la bestiole qui t'accompagne et son
 * pouvoir (F).
 *
 * Les chiens (Canigun, Caminigun) tirent : traçantes depuis le bout de leur canon, éclairs,
 * recul. Une bestiole évolue sous les yeux de tous : une cinématique sur le compagnon.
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
import type {} from "../ecran/types.js";
import type {} from "../camera/types.js";
import type {} from "../peeps/types.js";
import type {} from "../son/types.js";
import { haut, redresse, versLocal, versMonde } from "../physics/planete.js";
import {
  depuisTexte,
  DORT,
  ENBULLE,
  EQUIPE_MAX,
  equipeDepuisTexte,
  forceDe,
  MACONNE,
  type Espece,
  ESSOUFFLEE,
  estNuit,
  FAMILLES,
  FLANE,
  formeDe,
  FUIT,
  GRONDE,
  lignee,
  MEUTE_M,
  niveauLien,
  PAR_CLE,
  peutEvoluer,
  progresLien,
  SAUVAGES,
  SONNEE,
  TIRE,
  unOuUne,
} from "./especes.js";
import { instant, type Horloge } from "../ciel/heure.js";
import type {} from "../ciel/types.js";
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
import { anime, atelier, bout, canons, luire, type Modele, recul, viser as viserChien } from "./modeles.js";
import { APPUI_LONG, creerRoue, CSS_ROUE, etoiles, part, type Place, pousser, suivante } from "./roue.js";
import { distanceSuivi, echelleCompagnon, tourner, TROP_HAUT, TROP_LOIN, vitesseSuivi } from "./compagnon.js";
import { enclosVue } from "./enclos-vue.js";
import { HAUTEUR, mureBestiole, mureJoueur, ouvrageDe, PENTE_MIN, plan, PORTEE_MUR, type Pose, poser, type Refus } from "./murs.js";
import { ouvrages } from "./ouvrages.js";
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
.bt-hud { position:absolute; right:14px; bottom:64px; min-width:190px; max-width:300px; padding:8px 10px; border-radius:10px; background:#0f2a1fd9; color:#eaffd9;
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
.bt-fam { display:inline-block; padding:0 6px; border-radius:6px; color:#fff; font:800 10px system-ui; text-transform:uppercase; letter-spacing:.05em; }
.bt-etoiles { color:#e8a800; font-size:13px; letter-spacing:1px; } .bt-etoiles i { font-style:normal; color:#c9d6c0; }
.bt-hud .bt-etoiles { color:#ffe36b; } .bt-hud .bt-etoiles i { color:#ffffff40; }
.bt-lien { height:4px; border-radius:2px; background:#e2ecd9; margin:4px 0 2px; overflow:hidden; } .bt-lien i { display:block; height:100%; background:#e8a800; }
.bt-passif { font-size:12px; padding:4px 7px; border-radius:6px; background:#eef4ff; margin-top:5px; }
.bt-bonus { font-size:11.5px; color:#7a6a3a; margin-top:4px; } .bt-bonus.ok { color:#a87a00; font-weight:700; }
.bt-carte.evoluee { background:linear-gradient(160deg,#fffdf0,#fff); border-color:#e8c860; }
.bt-carte.evoluee .bt-rare::after { content:" · forme évoluée"; }
.bt-carte button.evoluer { background:linear-gradient(90deg,#ffe36b,#ffb347); border-color:#e8a800; color:#4a3000; font-weight:800; animation:bt-evo 1.2s ease-in-out infinite; }
@keyframes bt-evo { 50% { box-shadow:0 0 12px #ffcf4a; } }
.bt-meute { display:inline-block; margin-left:6px; padding:0 6px; border-radius:6px; background:#ffe36b; color:#3a2600; font:800 10px system-ui; }
.bt-hud .evo { margin-top:5px; padding:3px 6px; border-radius:6px; background:#ffe36b; color:#3a2600; font:700 11.5px system-ui; }
.bt-annonce { position:absolute; left:50%; top:30%; transform:translate(-50%,-50%); text-align:center; pointer-events:none; color:#fff;
  font:900 34px system-ui, sans-serif; text-shadow:0 3px 0 #6b4a00, 0 0 30px #ffd23f; animation:bt-annonce 3.2s ease-out forwards; }
.bt-annonce small { display:block; font:700 16px system-ui; color:#fff6d0; text-shadow:0 2px 6px #000a; }
@keyframes bt-annonce { 0% { transform:translate(-50%,-50%) scale(.3); opacity:0 } 10% { transform:translate(-50%,-50%) scale(1.15); opacity:1 }
  18% { transform:translate(-50%,-50%) scale(1) } 80% { opacity:1 } 100% { opacity:0; transform:translate(-50%,-60%) scale(1) } }
.bt-flash { position:absolute; inset:0; pointer-events:none; background:radial-gradient(circle at 50% 50%, #fffbe6 0, #fff3 50%, transparent 80%); animation:bt-flash-e .9s ease-out forwards; }
@keyframes bt-flash-e { 0% { opacity:0 } 8% { opacity:1 } 100% { opacity:0 } }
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
const ETAT = ["", "💨", "😮‍💨", "💤", "🫧", "💢", "💥", "💫", "🧱"];
/** Pourquoi le mur ne se bâtit pas, en mots. */
const REFUS: Record<Refus | "enclos", string> = {
  sol: "Pas de sol ferme ici pour un mur.",
  pente: "Trop raide : un mur ne tient pas là.",
  quelquun: "Quelqu'un est là : on ne mure personne.",
  bestiole: "Une bestiole est là : on ne mure personne.",
  loin: "Trop loin pour bâtir.",
  enclos: "Elle t'attend à l'enclos du Village : va l'y chercher pour la prendre dans ton équipe.",
};
const RARETE = { commune: "commune", "peu commune": "peu commune", rare: "★ rare" } as const;
const pct = (x: number) => `${Math.round(x * 100)} %`;
const accord = (e: Espece, mot: string) => (e.genre === "f" ? `${mot}e` : mot);
/** L'état d'une bestiole, en mots (pour le viseur). */
function etatEnMots(e: Espece, etat: number): string {
  if (etat === DORT) return accord(e, "endormi");
  if (etat === ESSOUFFLEE && e.cle === "canigun") return "il recharge : c'est le moment !";
  if (etat === ESSOUFFLEE) return accord(e, "essoufflé");
  if (etat === SONNEE) return accord(e, "sonné");
  if (etat === MACONNE) return "il maçonne : c'est le moment !";
  if (etat === FUIT && e.cle === "limacon") return "tassé derrière son muret";
  if (etat === GRONDE) return "en garde, il gronde";
  if (etat === TIRE) return "il tire !";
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
  /** Le Limaçon : là où il a laissé sa dernière flaque de bave. */
  bave?: Vector3;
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
  // Rangés par le plugin ecran : l'indice dans la zone d'action, l'équipe dans « En cours ».
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  ctx.emit("ecran:placer", { el: hud, zone: "encours", ton: "ok" });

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
    const n = { texte, icone: "🐾", ton: grand ? ("ok" as const) : ("neutre" as const), duree: grand ? 4.5 : 3, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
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
  const ouv = ouvrages(ctx, fx, { sonEn, placer, calque });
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

  ctx.onMessage<{ x: number; y: number; z: number; id: string; espece: string; pour: Array<{ id: string; nom: string; nouvelle: boolean; enclos?: number }> }>("capture", (m) => {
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
      toast(moi.nouvelle ? `Nouvelle espèce : ${e.nom}${ensemble} !${moi.enclos ? "" : " (maintiens B pour changer)"}` : `${e.nom} ${accord(e, "capturé")}${ensemble} !`, moi.nouvelle);
      if (moi.enclos) {
        // Équipe pleine : elle part à l'enclos, sauf si on lui cède une place tout de suite.
        echange = { espece: e.cle, fin: performance.now() + moi.enclos * 1000 };
        setTimeout(() => toast(`Équipe pleine : ${e.nom} part à l'enclos du Village. Maintiens B pour lui céder une place (${moi.enclos} s).`, true), 900);
      }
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
  /** Fin de la recharge de chaque pouvoir (ms, horloge locale), et sa durée (s). */
  const recharges = new Map<string, number>();
  const durees = new Map<string, number>();
  let meuteVue = false;
  let eclatFin = 0;
  ctx.onMessage<{ espece: string; s: number; meute?: boolean }>("recharge", ({ espece, s, meute }) => {
    recharges.set(espece, performance.now() + s * 1000);
    durees.set(espece, s);
    if (meute && !meuteVue) {
      meuteVue = true;
      toast("Meute ! Avec un compagnon d'une autre famille près de toi, tes pouvoirs rechargent plus vite.");
    }
  });
  /** La recharge d'une espèce, vue d'ici : secondes restantes et durée totale. */
  const rechargeDe = (cle: string, now: number) => ({
    reste: Math.max(0, ((recharges.get(cle) ?? 0) - now) / 1000),
    total: durees.get(cle) ?? PAR_CLE.get(cle)?.pouvoir.recharge ?? 1,
  });
  ctx.onMessage<{ id: string; espece: string; x: number; y: number; z: number; force?: number }>("pouvoir", (m) => {
    const e = PAR_CLE.get(m.espece);
    if (!e) return;
    const p = vec(m);
    const moi = m.id === ctx.selfId;
    const force = m.force ?? 1;
    switch (e.cle) {
      case "bondouille":
        fx.anneau(p, e.couleur, 1.5, 0.5);
        son("saut", m.id);
        break;
      case "pelotin":
        fx.anneau(p, e.couleur, 7 * force, 0.9);
        fx.jaillir(p, "#ffc4e4", 16, { vitesse: 3, duree: 0.8, taille: 0.14, gravite: -1 });
        son("magie", m.id);
        break;
      case "flaquette":
        fx.anneau(p, e.couleur, 8 * force, 0.6);
        fx.anneau(p, "#d9f2ff", 5 * force, 0.45);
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
          eclatFin = performance.now() + 15000 * force;
          toast(`Éclat : les bestioles proches brillent pendant ${Math.round(15 * force)} s`);
        }
        break;
      case "zephyrin":
        fx.anneau(p, e.couleur, 3, 0.5);
        son("souffle", m.id);
        break;
      case "limacon":
      case "colimacon":
        son("bt-truelle", m.id, 0.7, e.de ? 0.8 : 1);
        if (moi) toast(e.de ? "Bastion ! Trois pans de mur, 20 s." : force > 1 ? "Parpaing ! Un mur à meurtrière, 20 s." : "Parpaing ! Un mur, 20 s.");
        break;
      case "ronflaon":
        fx.anneau(p, e.couleur, 25 * force, 1.6);
        fx.anneau(p, "#e5dbff", 15 * force, 1.2);
        son("souffle", m.id, 1, 0.5);
        if (moi) toast("Berceuse : les bestioles autour s'endorment 15 s");
        break;
    }
  });

  // --- Les chiens : salves, balles, sonnées ---------------------------------------------------------
  ctx.emit("son:definir", { nom: "bt-gronde", son: [0.9, 0.1, 62, 0.06, 0.55, 0.25, 2, 2.4, 0, 0, 0, 0, 0.04, 2.2, 0, 0.25, 0, 0.55, 0, 0.4] });
  ctx.emit("son:definir", { nom: "bt-aboie", son: [1.1, 0.06, 240, 0.01, 0.05, 0.09, 2, 1.6, -9, 0, 0, 0, 0, 1.4, 0, 0.12, 0.02, 0.7, 0.03] });
  ctx.emit("son:definir", { nom: "bt-canons", son: [0.55, 0, 90, 0.5, 0.25, 0.15, 3, 1, 14, 0, 0, 0, 0, 0.2, 0, 0, 0, 0.8] });
  /** Le compagnon d'un joueur est en train de tirer (jusqu'à `fin`, ms), vers `dir`. */
  const salves = new Map<string, { fin: number; dir: Vector3 }>();
  let prochaineVisee = 0;
  ctx.onMessage<{ id: string; espece: string; chauffe: number; duree: number }>("salve", (m) => {
    const now = performance.now();
    const c = compagnons.get(m.id);
    const p = ctx.pose(m.id);
    const dir = p ? visee3D(p) ?? new Vector3(0, 0, 1) : new Vector3(0, 0, 1);
    salves.set(m.id, { fin: now + (m.chauffe + m.duree) * 1000 + 250, dir });
    if (c && m.espece === "caminigun") {
      canons(c.m, 32);
      sonEn(c.m.racine.position, "bt-canons", 0.9);
    } else if (c) sonEn(c.m.racine.position, "bt-aboie", 0.7, 1.1);
  });
  ctx.onMessage<{ par: string; espece: string; pts: number[] }>("balles", (m) => {
    // D'où partent-elles ? Du bout du canon du chien qui tire (sauvage, ou compagnon).
    const v = vues.get(m.par);
    const c = compagnons.get(m.par);
    const modele = v?.m ?? c?.m;
    const depart = (modele && bout(modele)) ?? (ctx.pose(m.par) ? vec(ctx.pose(m.par)!).addInPlace(hautEn(ctx.pose(m.par)!).scale(0.8)) : undefined);
    if (!depart) return;
    const n = Math.floor(m.pts.length / 4);
    const lourd = m.espece === "caminigun";
    for (let i = 0; i < n; i++) {
      const a = new Vector3(m.pts[i * 4]!, m.pts[i * 4 + 1]!, m.pts[i * 4 + 2]!);
      const touche = m.pts[i * 4 + 3]!;
      // Les balles d'un même paquet partent l'une après l'autre (un pas du serveur = 33 ms).
      const retard = (i * 33) / Math.max(1, n);
      setTimeout(() => {
        try {
          const de = (modele && bout(modele)) ?? depart;
          fx.trait(de, a, lourd ? 0.045 : 0.035, lourd ? 0.08 : 0.1);
          fx.eclair(de, lourd ? 0.34 : 0.26);
          if (touche > 0) fx.jaillir(a, touche === 2 ? "#ff6b4a" : "#ffe3a0", touche === 2 ? 5 : 3, { vitesse: 2.6, duree: 0.25, taille: 0.06, gravite: 6 });
          if (modele) recul(modele);
        } catch (err) {
          console.error("[bestioles]", err);
        }
      }, retard);
    }
    sonEn(depart, lourd ? "rafale" : "tir", lourd ? 0.45 : 0.4, lourd ? 0.8 : 1.15);
    if (c) {
      const s = salves.get(m.par);
      const p = ctx.pose(m.par);
      if (s && p && n) s.dir = new Vector3(m.pts[(n - 1) * 4]!, m.pts[(n - 1) * 4 + 1]!, m.pts[(n - 1) * 4 + 2]!).subtractInPlace(vec(p)).normalize();
    }
  });
  ctx.onMessage<{ id: string }>("sonnee", ({ id }) => {
    const v = vues.get(id);
    if (!v) return;
    emote(v, "💫", "#ffe36b");
    const p = ctx.pose(id) ?? T().get(id);
    if (p) sonEn(vec(p), "choc", 0.5, 1.6);
  });

  /**
   * Où vise le joueur : le rayon de la caméra (à travers le pointeur, ou le centre si la souris
   * est capturée) jusqu'à ce qu'il touche ; rend la direction depuis son épaule (là d'où le serveur
   * fait partir les balles).
   */
  function visee3D(p: { x: number; y: number; z: number }): Vector3 | undefined {
    const r = new Ray(Vector3.Zero(), Vector3.Forward(), 1);
    if (document.pointerLockElement === canvas || !document.hasFocus()) {
      r.origin.copyFrom(camera.position);
      camera.getTarget().subtractToRef(camera.position, r.direction).normalize();
    } else scene.createPickingRayToRef(scene.pointerX, scene.pointerY, null, r, camera);
    const depart = Math.max(0, Vector3.Dot(camera.target.subtract(r.origin), r.direction));
    const origine = r.origin.add(r.direction.scale(depart));
    const hit = rayon(origine, origine.add(r.direction.scale(120)), joueursEtPantins());
    const cible = hit ? new Vector3(hit.x, hit.y, hit.z) : origine.add(r.direction.scale(120));
    const epaule = vec(p).addInPlace(hautEn(p).scale(0.7));
    const d = cible.subtract(epaule);
    return d.lengthSquared() > 1e-6 ? d.normalize() : undefined;
  }

  // --- Lien et évolution -----------------------------------------------------------------------------
  ctx.onMessage<{ espece: string; niveau: number }>("lien", ({ espece, niveau }) => {
    const e = PAR_CLE.get(espece);
    if (!e) return;
    son("bonus", undefined, 0.8, 1.2);
    if (niveau === 2) toast(`Lien ★★ avec ${e.nom} : son pouvoir recharge 20 % plus vite.`, true);
    else if (niveau === 3) toast(e.evolution ? `Lien ★★★ avec ${e.nom} : il peut évoluer ! (bestiaire, B)` : `Lien ★★★ avec ${e.nom} : ${e.etoile3}`, true);
  });
  /** Les évolutions annoncées : le prochain changement de compagnon de ce joueur en est une. */
  const evolutions = new Map<string, { de: string; vers: string; t: number; nom: string }>();
  ctx.onMessage<{ id: string; de: string; vers: string; nom: string }>("evolution", (m) => {
    evolutions.set(m.id, { de: m.de, vers: m.vers, t: performance.now(), nom: m.nom });
  });

  /** Une capture attend qu'on lui cède une place (équipe pleine) jusqu'à `fin` (ms). */
  let echange: { espece: string; fin: number } | undefined;
  ctx.onMessage<{ entre: string; sort: string }>("echange", (m) => {
    echange = undefined;
    const entre = PAR_CLE.get(m.entre);
    const sort = PAR_CLE.get(m.sort);
    if (entre && sort) toast(`${entre.nom} rejoint ton équipe ; ${sort.nom} t'attend à l'enclos.`, true);
    son("bonus", undefined, 0.6, 1.3);
  });
  ctx.onMessage<{ raison: Refus | "enclos" }>("refus", (m) => {
    toast(REFUS[m.raison] ?? "Impossible ici.");
    son("erreur", undefined, 0.4);
  });

  ctx.onMessage("relance", () => {
    echange = undefined;
    recharges.clear();
    durees.clear();
    toast("Nouvelle partie : les bestiaires repartent de zéro !", true);
  });

  // --- Bestiaire (B) ---------------------------------------------------------------------------------
  const moiDresseur = () => ctx.component("dresseur").get(ctx.selfId);
  /** Mes liens : points par lignée. */
  const mesLiens = () => depuisTexte(moiDresseur()?.liens ?? "");
  /** Mon niveau de lien avec la lignée d'une espèce (0 à 3). */
  function monNiveau(cle: string): number {
    const base = PAR_CLE.get(lignee(cle));
    if (!base) return 0;
    return niveauLien(mesLiens()[base.cle] ?? 0, !!formeDe(base, maCollection()));
  }
  let rendu = "";
  function carte(e: Espece, n: number, actif: string, points: number): HTMLElement {
    const evoluee = !!e.de;
    const c = el("div", `bt-carte${n ? "" : " inconnue"}${actif === e.cle ? " actif" : ""}${evoluee ? " evoluee" : ""}`);
    const tete = el("div", "bt-tete");
    const blob = el("div", "bt-blob");
    blob.style.background = e.couleur;
    const titre = el("div");
    titre.append(el("b", "", n ? e.nom : "???"), el("div", "bt-rare", RARETE[e.rarete]));
    tete.append(blob, titre);
    c.append(tete);
    const fam = el("span", "bt-fam", FAMILLES[e.famille].nom);
    fam.style.background = FAMILLES[e.famille].couleur;
    if (n) c.append(el("div", "n", `×${n}`));
    const base = PAR_CLE.get(lignee(e.cle))!;
    const possede = !!formeDe(base, maCollection());
    const niveau = niveauLien(points, possede);
    if (possede) {
      const ligne = el("div");
      const et = el("span", "bt-etoiles");
      et.innerHTML = etoiles(niveau);
      ligne.append(fam, document.createTextNode(" "), et);
      c.append(ligne);
      const pr = progresLien(points);
      const barre = el("div", "bt-lien");
      const i = el("i");
      i.style.width = `${Math.round(pr.k * 100)}%`;
      barre.append(i);
      barre.title = pr.prochain ? `Lien : ${points} / ${pr.prochain} (une capture : +10, un pouvoir : +1)` : "Lien au plus haut";
      c.append(barre);
    } else c.append(fam);
    c.append(el("p", "", n ? e.description : evoluee ? `Évolution d'${base.genre === "f" ? "une" : "un"} ${base.nom} ★★★.` : `Habitat : ${e.habitat}`));
    if (n) {
      if (!evoluee) c.append(el("p", "", `🏞 ${e.habitat}`));
      const pv = el("div", "bt-pouvoir");
      pv.append(el("b", "", `${e.pouvoir.nom} `), document.createTextNode(`(${e.pouvoir.recharge} s) : ${e.pouvoir.texte}`));
      c.append(pv);
      const pa = el("div", "bt-passif");
      pa.append(el("b", "", `${e.passif.nom} `), document.createTextNode(`(tant qu'${e.genre === "f" ? "elle" : "il"} t'accompagne) : ${e.passif.texte}`));
      c.append(pa);
      c.append(el("div", `bt-bonus${niveau >= 2 ? " ok" : ""}`, `★★ recharge −20 %`), el("div", `bt-bonus${niveau >= 3 ? " ok" : ""}`, `★★★ ${e.etoile3}`));
      if (monEquipe().includes(base.cle)) {
        const bouton = el("button", "", actif === e.cle ? "Ranger dans sa bulle" : "Prendre avec moi");
        bouton.onclick = () => ctx.send("choisir", { espece: actif === e.cle ? "" : e.cle });
        c.append(bouton);
      } else c.append(el("div", "bt-bonus ok", `🏡 ${e.genre === "f" ? "Elle" : "Il"} t'attend à l'enclos du Village.`));
      if (peutEvoluer(e, niveau, n)) {
        const evo = el("button", "evoluer", `Faire évoluer en ${PAR_CLE.get(e.evolution!)?.nom} ✨`);
        evo.onclick = () => {
          ctx.send("evoluer", { espece: e.cle });
          fen.hidden = true;
        };
        c.append(evo);
      } else if (e.evolution) {
        c.append(el("div", "bt-bonus", `Évolue à ★★★ en… ${maCollection()[e.evolution] ? PAR_CLE.get(e.evolution)?.nom : "???"}`));
      }
    }
    return c;
  }
  function dessinerBestiaire() {
    const d = moiDresseur();
    const col = depuisTexte(d?.collection ?? "");
    const actif = d?.actif ?? "";
    const cle = `${d?.collection}|${actif}|${d?.liens}|${d?.equipe}`;
    if (cle === rendu) return;
    rendu = cle;
    fen.replaceChildren();
    const fermer = el("button", "bt-fermer", "×");
    fermer.onclick = () => (fen.hidden = true);
    const connues = SAUVAGES.filter((e) => col[e.cle] || (e.evolution && col[e.evolution])).length;
    const total = Object.values(col).reduce((a, b) => a + b, 0);
    fen.append(fermer, el("h2", "", "Bestiaire"), el("div", "sous", `${connues} / ${SAUVAGES.length} espèces · ${total} bestiole${total > 1 ? "s" : ""} capturée${total > 1 ? "s" : ""}`));
    const eq = monEquipe();
    if (connues > 0) {
      const noms = eq.map((c) => formeDe(PAR_CLE.get(c)!, col)?.nom ?? "?").join(" · ");
      fen.append(el("div", "sous", `Ton équipe (${eq.length}/${EQUIPE_MAX}) : ${noms || "personne"}. Tu n'en portes que ${EQUIPE_MAX} sur toi ; les autres t'attendent à l'enclos du Village, où tu changes d'équipe.`));
    }
    const grille = el("div", "bt-grille");
    const liens = depuisTexte(d?.liens ?? "");
    for (const e of SAUVAGES) {
      // Une forme évoluée suit sa forme de base : même lignée, même lien.
      grille.append(carte(e, col[e.cle] ?? 0, actif, liens[e.cle] ?? 0));
      const ev = e.evolution ? PAR_CLE.get(e.evolution) : undefined;
      if (ev && (col[ev.cle] || col[e.cle])) grille.append(carte(ev, col[ev.cle] ?? 0, actif, liens[e.cle] ?? 0));
    }
    const aide = el("div", "bt-aide");
    aide.append(
      document.createTextNode("Sur l'Île Sauvage, maintiens "),
      el("kbd", "", "C"),
      document.createTextNode(
        " pour viser (la souris place le point d'arrivée) et relâche pour lancer la bulle. Au cœur de la bestiole, c'est plus sûr ; si elle court, vise devant elle. Endormie (💤), sonnée (💫), essoufflée (😮‍💨) ou tranquille, elle se laisse prendre bien plus souvent qu'en fuite ; trempée, un peu plus encore. ",
      ),
      el("kbd", "", "F"),
      document.createTextNode(" : le pouvoir de la bestiole qui t'accompagne (chacune a sa propre recharge). Maintiens "),
      el("kbd", "", "B"),
      document.createTextNode(
        ` pour la roue de ton équipe (1 à ${EQUIPE_MAX}). Le lien grandit à chaque capture (+10) et à chaque pouvoir (+1) : ★★ recharge plus vite, ★★★ renforce le pouvoir, et certaines bestioles évoluent. Deux compagnons de familles différentes, à moins de ${MEUTE_M} m l'un de l'autre, forment une meute : leurs pouvoirs rechargent plus vite.`,
      ),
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
        const chance = aide ? 1 : chanceDeCapture(v.e, b.etat, j.precision, j.qualite, b.trempe);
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
      else {
        const trempee = ctx.component("bestiole").get(cible.id)?.trempe ? " · trempé" + (e.genre === "f" ? "e" : "") + " 💧" : "";
        html = `${e.nom} · <b>${pct(cible.chance)}</b><small>${etatEnMots(e, cible.etat)}${trempee} · ${ou}</small>`;
      }
    }
    if (viseurInfo.dataset.h !== html) {
      viseurInfo.dataset.h = html;
      viseurInfo.innerHTML = html;
      viseurInfo.hidden = html === "";
    }
  }

  // --- Bâtir (F maintenu, avec un Limaçon ou un Colimaçon) ------------------------------------------
  let viseMur = false;
  /** Le mur prêt à être bâti (mis à jour à chaque image pendant la visée). */
  const murPret = { point: new Vector3(), devant: new Vector3(), valide: false, raison: "" as Refus | "" };
  function commencerMur() {
    if (viseMur) return;
    finirVisee();
    viseMur = true;
    canvas.style.cursor = "none";
    son("declic", undefined, 0.3, 1.2);
  }
  function finirMur() {
    if (!viseMur) return;
    viseMur = false;
    canvas.style.cursor = "";
    viseur.hidden = true;
    ouv.fantome(undefined, false, 0);
  }
  function batirMur() {
    if (!murPret.valide) {
      son("erreur", undefined, 0.4);
      if (murPret.raison) toast(REFUS[murPret.raison]);
      return;
    }
    const { point, devant } = murPret;
    ctx.send("pouvoir", { dx: devant.x, dy: devant.y, dz: devant.z, x: point.x, y: point.y, z: point.z });
    son("elan", undefined, 0.4, 0.8);
  }
  /**
   * Met à jour la visée du mur : le point du sol que désigne la souris (au pied de ce qu'on vise
   * si c'est une paroi, ramené à portée si c'est trop loin), le fantôme posé comme le serveur le
   * posera, vert si rien ne s'y oppose.
   */
  function majMur(now: number) {
    const p = ctx.pose(ctx.selfId);
    const e = PAR_CLE.get(moiDresseur()?.actif ?? "");
    if (!p || !e || lignee(e.cle) !== "limacon") return finirMur();
    const capturee = document.pointerLockElement === canvas;
    if (capturee) {
      ray.origin.copyFrom(camera.position);
      camera.getTarget().subtractToRef(camera.position, ray.direction).normalize();
    } else scene.createPickingRayToRef(scene.pointerX, scene.pointerY, null, ray, camera);
    const ignore = joueursEtPantins();
    const depart = Math.max(0, Vector3.Dot(camera.target.subtract(ray.origin), ray.direction));
    const origine = ray.origin.add(ray.direction.scale(depart));
    const corps = vec(p);
    const up = hautEn(p);
    const versLeBas = (q: Vector3, au = 3, sous = 10) => {
      const h = rayon(q.add(up.scale(au)), q.subtract(up.scale(sous)), ignore);
      return h ? new Vector3(h.x, h.y, h.z) : undefined;
    };
    const touche = rayon(origine, origine.add(ray.direction.scale(90)), ignore);
    let point = touche ? new Vector3(touche.x, touche.y, touche.z) : origine.add(ray.direction.scale(90));
    // Une paroi (un mur de maison, une falaise) : on bâtit à son pied, un peu en retrait.
    if (touche && touche.nx * up.x + touche.ny * up.y + touche.nz * up.z < PENTE_MIN) {
      const n = new Vector3(touche.nx, touche.ny, touche.nz);
      n.subtractInPlace(up.scale(Vector3.Dot(n, up)));
      if (n.lengthSquared() > 1e-6) point = versLeBas(point.add(n.normalize().scale(0.6)), 0.3, 12) ?? point;
    }
    // Trop loin (ou le ciel) : à portée, dans la même direction, sur le sol en dessous.
    haut(p.x, p.y, p.z, uTmp);
    versLocal(uTmp, { x: point.x - corps.x, y: point.y - corps.y, z: point.z - corps.z }, loc);
    const dh = Math.hypot(loc.x, loc.z);
    const max = PORTEE_MUR - 0.5;
    if (dh > max || !touche) {
      const k = max / Math.max(dh, 1e-3);
      versMonde(uTmp, loc.x * k, loc.z * k, dirM);
      point = versLeBas(corps.add(new Vector3(dirM.x, dirM.y, dirM.z)), 8, 16) ?? point;
    }
    const devant = point.subtract(corps);
    const ouvrage = ouvrageDe(e.cle, forceDe(monNiveau(e.cle)));
    let raison: Refus | "" = "";
    let poses: Pose[] = [];
    const r = poser(ouvrage, point, devant, (de, a) => {
      const h = rayon(vec(de), vec(a), ignore);
      if (!h) return undefined;
      // Comme le serveur : pas sur un autre mur, ni sur une caisse qui roule.
      const id = (h as { id?: string }).id;
      const dessous = id ? ctx.component("body")?.get(id) : undefined;
      const ferme = !(id && (ctx.component("mur")?.get(id) || (dessous && (dessous.mass > 0 || dessous.kinematic))));
      return { x: h.x, y: h.y, z: h.z, nx: h.nx, ny: h.ny, nz: h.nz, ferme };
    });
    if ("refus" in r) {
      raison = r.refus;
      // Refusé : on montre quand même où (en rouge), d'un seul bloc.
      const pan = plan(ouvrage)[0]!;
      poses = [{ centre: point.add(up.scale(HAUTEUR / 2)), haut: up, cap: Math.atan2(loc.x, loc.z), pan: { ...pan, x: 0, z: 0, lacet: 0 } }];
    } else {
      poses = r;
      if (Vector3.Distance(corps, point) > PORTEE_MUR + 1.5) raison = "loin";
      for (const [pid] of ctx.component("player").entries()) {
        const jp = ctx.pose(pid);
        if (jp && mureJoueur(poses, jp)) raison = "quelquun";
      }
      for (const [id, v] of vues) {
        const bp = ctx.pose(id) ?? T().get(id);
        if (bp && v.m.racine.isEnabled() && mureBestiole(poses, bp, v.e.taille)) raison = "bestiole";
      }
    }
    murPret.point.copyFrom(point);
    murPret.devant.copyFrom(devant);
    murPret.valide = raison === "";
    murPret.raison = raison;
    ouv.fantome(poses, murPret.valide, now);
    // Le viseur : au pointeur (ou au centre), avec ce qui va se bâtir ou ce qui l'empêche.
    viseur.hidden = false;
    viseur.style.left = capturee ? "50%" : `${scene.pointerX}px`;
    viseur.style.top = capturee ? "50%" : `${scene.pointerY}px`;
    viseur.style.setProperty("--c", murPret.valide ? "#8dff6a" : "#ff6b5a");
    viseur.classList.toggle("sur", murPret.valide);
    viseurRecharge.hidden = true;
    const html = murPret.valide ? `${e.pouvoir.nom} · <b>relâche F</b><small>clic droit ou Échap : renoncer</small>` : `${e.pouvoir.nom} · <b>impossible ici</b><small>${REFUS[raison as Refus]}</small>`;
    if (viseurInfo.dataset.h !== html) {
      viseurInfo.dataset.h = html;
      viseurInfo.innerHTML = html;
      viseurInfo.hidden = false;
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
        if (enclos.ouvert) return;
        appuyerB();
      } else if (ev.code === "Escape") {
        if (vise) finirVisee();
        else if (viseMur) finirMur();
        else if (!fen.hidden) fen.hidden = true;
      } else if (ev.code === "KeyC") {
        if (!fen.hidden || roueOuverte || enclos.ouvert) return;
        finirMur();
        commencerVisee();
      } else if (ev.code === "KeyF") {
        if (roueOuverte || enclos.ouvert) return;
        const d = moiDresseur();
        if (!d?.actif) return;
        if (performance.now() < (recharges.get(d.actif) ?? 0)) {
          son("erreur", undefined, 0.4);
          return;
        }
        // Les bâtisseurs : F maintenu pour viser où monter le mur, relâché pour bâtir.
        if (lignee(d.actif) === "limacon") {
          if (performance.now() < evolutionJusqua) son("erreur", undefined, 0.4);
          else commencerMur();
          return;
        }
        // Là où regarde la caméra (le serveur la ramène sur l'horizontale locale) ; les chiens, eux,
        // tirent de l'épaule vers ce que vise le réticule.
        ctx.camera.getTarget().subtractToRef(ctx.camera.position, avant);
        const p = ctx.pose(ctx.selfId);
        const tir = lignee(d.actif) === "canigun" && p ? visee3D(p) : undefined;
        if (tir) avant.copyFrom(tir);
        if (performance.now() < evolutionJusqua) {
          son("erreur", undefined, 0.4);
          return;
        }
        ctx.send("pouvoir", { dx: avant.x, dy: avant.y, dz: avant.z });
      }
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });
  addEventListener("keyup", (ev) => {
    try {
      if (ev.code === "KeyB") relacherB();
      if (ev.code === "KeyF" && viseMur) {
        batirMur();
        finirMur();
        return;
      }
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
    if (viseMur && ev.button === 2) finirMur();
  });
  canvas.addEventListener("contextmenu", (ev) => {
    if (vise || viseMur || roueOuverte) ev.preventDefault();
  });
  addEventListener("blur", () => {
    finirVisee();
    finirMur();
    bTenu = false;
    clearTimeout(minuteurB);
    if (roueOuverte) fermerRoue(undefined);
  });

  // --- La roue (B maintenu) ------------------------------------------------------------------------
  const roue = creerRoue(racine, EQUIPE_MAX);
  let roueOuverte = false;
  let bTenu = false;
  let minuteurB = 0;
  /** La part désignée (elle le reste quand la souris revient au centre). */
  let roueVise: number | undefined;
  const manche = { x: 0, y: 0 };
  const capturee = () => document.pointerLockElement === canvas;
  const maCollection = () => depuisTexte(moiDresseur()?.collection ?? "");
  /** Mon équipe : les lignées que je porte sur moi, place par place. */
  const monEquipe = () => equipeDepuisTexte(moiDresseur()?.equipe ?? "");
  const disponibles = () => placesRoue().map((p) => !!p?.etat.n);
  /** Une capture attend-elle qu'on lui cède une place ? (Son espèce, tant qu'il est temps.) */
  const enEchange = () => (echange && performance.now() < echange.fin && !monEquipe().includes(echange.espece) ? PAR_CLE.get(echange.espece) : undefined);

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
    if (roueOuverte || !moiDresseur() || enclos.ouvert) return;
    // Rien de capturé : rien à choisir, le bestiaire explique.
    if (!disponibles().some(Boolean)) {
      bTenu = false;
      ouvrirBestiaire();
      return;
    }
    finirVisee();
    finirMur();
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
    const base = i !== undefined ? placesRoue()[i]?.base : undefined;
    const e = base ? formeDe(base, maCollection()) : undefined;
    const d = moiDresseur();
    const nouvelle = enEchange();
    if (nouvelle && base && d) {
      // Celle-ci cède sa place à la capture qui attendait.
      roue.maj(placesRoue(), d.actif, i, undefined, nouvelle.nom);
      roue.fermer(true);
      ctx.send("echanger", { sort: base.cle });
      son("declic", undefined, 0.55, 0.9);
    } else if (e && d && d.actif !== e.cle && !nouvelle) {
      roue.maj(placesRoue(), d.actif, i, undefined);
      roue.fermer(true);
      ctx.send("choisir", { espece: e.cle });
      son("declic", undefined, 0.55, 1.1);
    } else {
      roue.fermer(false);
      son("fermer", undefined, 0.25, 1.2);
    }
  }
  /** L'équipe, place par place, avec ce que la roue montre de chacune. */
  function placesRoue(): Place[] {
    const col = maCollection();
    const now = performance.now();
    const liens = mesLiens();
    const eq = monEquipe();
    return Array.from({ length: EQUIPE_MAX }, (_, i): Place => {
      const e = eq[i] ? PAR_CLE.get(eq[i]!) : undefined;
      if (!e) return undefined;
      const forme = formeDe(e, col);
      const n = (col[e.cle] ?? 0) + (e.evolution ? (col[e.evolution] ?? 0) : 0);
      const niveau = niveauLien(liens[e.cle] ?? 0, !!forme);
      const r = rechargeDe(forme?.cle ?? e.cle, now);
      return { base: e, etat: { n, forme, reste: r.reste, total: r.total, niveau, evoluable: forme?.cle === e.cle && peutEvoluer(e, niveau, col[e.cle] ?? 0) } };
    });
  }
  function majRoue() {
    roue.maj(placesRoue(), moiDresseur()?.actif ?? "", roueVise, capturee() ? manche : undefined, enEchange()?.nom ?? "");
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
          viser(part(manche.x, manche.y, EQUIPE_MAX));
        } else {
          const r = roue.racine.getBoundingClientRect();
          viser(part(ev.clientX - r.left, ev.clientY - r.top, EQUIPE_MAX));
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
        if (i < EQUIPE_MAX && disponibles()[i]) fermerRoue(i);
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
    if (!vise && !viseMur) return;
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
    /** Elle évolue : depuis quand (ms), sa nouvelle forme, et ce qu'on en a déjà joué. */
    evo?: { debut: number; vers: Espece; nouveau: Modele; nom: string; vu: number; eclat: boolean; pilier: Mesh };
    /** Le Flair des chiens : le joueur qu'il a à l'œil. */
    flair?: string;
    /** Le Limaçon : il est au pied du mur qu'il monte ; ensuite il rejoint son dresseur d'un bond. */
    auChantier?: boolean;
    rentre?: boolean;
    bave?: Vector3;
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
    canons(m, 0);
    m.racine.setEnabled(false);
    anneau.setEnabled(false);
    compagnons.set(pid, c);
    return c;
  }
  function oublierCompagnon(c: Compagnon) {
    if (c.evo) {
      fab.detruire(c.evo.nouveau);
      c.evo.pilier.dispose();
    }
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

  // --- L'évolution : une cinématique sur le compagnon --------------------------------------------
  /** Durée de la cinématique (s). Le serveur bloque le pouvoir un peu plus longtemps. */
  const EVOLUTION = 4;
  /** Mon compagnon évolue : pas de pouvoir jusque-là (ms). */
  let evolutionJusqua = 0;
  const matPilier = new StandardMaterial("bt-pilier", scene);
  matPilier.emissiveColor = Color3.FromHexString("#fff2b0");
  matPilier.diffuseColor = Color3.Black();
  matPilier.specularColor = Color3.Black();
  matPilier.disableLighting = true;
  matPilier.alpha = 0;
  /** Le compagnon commence à évoluer : sa nouvelle forme attend, cachée, la fin de la cinématique. */
  function commencerEvolution(pid: string, c: Compagnon, vers: Espece, nom: string) {
    const nouveau = fab.creer(vers.cle);
    nouveau.racine.setEnabled(false);
    const pilier = MeshBuilder.CreateCylinder("bt-pilier", { diameterTop: 0.6, diameterBottom: 1.6, height: 14, tessellation: 24, cap: 0 }, scene);
    pilier.material = matPilier.clone("bt-pilier-c");
    pilier.isPickable = false;
    pilier.rotationQuaternion = new Quaternion();
    c.evo = { debut: performance.now(), vers, nouveau, nom, vu: -1, eclat: false, pilier };
    if (pid === ctx.selfId) {
      evolutionJusqua = performance.now() + EVOLUTION * 1000;
      toast(`Quoi ? ${c.e.nom} évolue !`, true);
    } else if (Vector3.Distance(moiPos() ?? c.pos, c.pos) < 60) toast(`Le ${c.e.nom} de ${nom} évolue !`);
    sonEn(c.pos, "magie", 1, 0.7);
  }
  /**
   * Une image de la cinématique : la bestiole devient une silhouette de lumière, un pilier doré
   * monte, l'ancienne et la nouvelle forme alternent de plus en plus vite ; un éclat, et la
   * nouvelle forme reprend ses couleurs.
   */
  function evoluer(pid: string, c: Compagnon, now: number, up: Vector3, echelle: number) {
    const ev = c.evo!;
    const k = Math.min(1, (now - ev.debut) / (EVOLUTION * 1000));
    const ancien = c.m;
    const nouveau = ev.nouveau;
    // Les deux formes au même endroit, tournées pareil.
    nouveau.racine.position.copyFrom(ancien.racine.position);
    nouveau.racine.rotationQuaternion!.copyFrom(ancien.racine.rotationQuaternion!);
    const centreC = c.pos.add(up.scale(c.e.taille * echelle * 0.5));
    // Le pilier de lumière.
    const mat = ev.pilier.material as StandardMaterial;
    ev.pilier.position.copyFrom(c.pos).addInPlace(up.scale(7));
    const qp2 = redresse({ x: up.x, y: up.y, z: up.z }, { x: 0, y: 0, z: 0, w: 1 });
    ev.pilier.rotationQuaternion!.set(qp2.x, qp2.y, qp2.z, qp2.w);
    mat.alpha = 0.28 * Math.sin(Math.min(1, k / 0.85) * Math.PI);
    ev.pilier.scaling.set(1 + 0.08 * Math.sin(now / 60), 1, 1 + 0.08 * Math.sin(now / 60));
    // Des étincelles qui montent du sol.
    if (Math.random() < 0.5 && k < 0.85) fx.jaillir(c.pos.add(up.scale(0.1)), Math.random() < 0.5 ? "#ffe36b" : "#ffffff", 1, { vitesse: 2, duree: 1, taille: 0.08, gravite: -3, monte: 3 });
    if (k < 0.15) {
      // Elle se fige et blanchit.
      luire(ancien, k / 0.15);
      anime(ancien, temps, FLANE, 0, echelle);
    } else if (k < 0.8) {
      // L'une, puis l'autre, de plus en plus vite.
      const u = (k - 0.15) / 0.65;
      const periode = 0.42 * (1 - u) + 0.05 * u;
      const t = (now - ev.debut) / 1000 - EVOLUTION * 0.15;
      const i = Math.floor(t / periode);
      const laNouvelle = i % 2 === 1;
      ancien.racine.setEnabled(!laNouvelle);
      nouveau.racine.setEnabled(laNouvelle);
      luire(ancien, 1);
      luire(nouveau, 1);
      const pulse = 1 + 0.08 * Math.sin(((t % periode) / periode) * Math.PI);
      anime(ancien, temps, FLANE, 0, echelle * pulse);
      anime(nouveau, temps, FLANE, 0, echelleCompagnon(ev.vers.taille) * pulse);
      if (i > ev.vu && (periode > 0.12 || i % 3 === 0)) {
        ev.vu = i;
        sonEn(centreC, "clic", 0.5, 0.8 + u * 1.4);
      }
    } else {
      if (!ev.eclat) {
        ev.eclat = true;
        ancien.racine.setEnabled(false);
        nouveau.racine.setEnabled(true);
        fx.anneau(c.pos.add(up.scale(0.1)), "#ffe36b", 5, 0.9, 0.12);
        fx.anneau(c.pos.add(up.scale(0.1)), "#ffffff", 3, 0.6, 0.08);
        fx.jaillir(centreC, "#ffe36b", 40, { vitesse: 8, duree: 1.1, taille: 0.16, gravite: 3 });
        fx.jaillir(centreC, ev.vers.couleur, 20, { vitesse: 5, duree: 0.9, taille: 0.13, gravite: 5 });
        sonEn(centreC, "bonus", 1, 0.9);
        sonEn(centreC, "explosion", 0.35, 1.6);
        const pres = Vector3.Distance(moiPos() ?? c.pos, c.pos) < 40;
        if (pid === ctx.selfId || pres) {
          const flash = el("div", "bt-flash");
          racine.append(flash);
          setTimeout(() => flash.remove(), 950);
        }
        if (pid === ctx.selfId) {
          const a = el("div", "bt-annonce", `${ev.vers.nom} !`);
          a.append(el("small", "", `Ton ${c.e.nom} a évolué. Nouveau pouvoir : ${ev.vers.pouvoir.nom}.`));
          racine.append(a);
          setTimeout(() => a.remove(), 3300);
        } else if (pres) toast(`Le ${c.e.nom} de ${ev.nom} est devenu ${ev.vers.nom} !`, true);
      }
      luire(nouveau, 1 - (k - 0.8) / 0.2);
      anime(nouveau, temps, FLANE, 0, echelleCompagnon(ev.vers.taille));
    }
    if (k >= 1) {
      // Fin : la nouvelle forme devient le compagnon.
      luire(nouveau, 0);
      fab.detruire(ancien);
      ev.pilier.material?.dispose();
      ev.pilier.dispose();
      c.m = nouveau;
      c.e = ev.vers;
      c.evo = undefined;
    }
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
    // Trop loin (il a pris la Rafale…), ou il a sauté d'une falaise, d'une île flottante : elle
    // le rejoint d'un « pop » dès qu'il a retrouvé le sol (pas pendant sa chute).
    const decroche = sortie && Math.abs(loc.y) > TROP_HAUT && !!solSous(p.x, p.y, p.z, 0.3, 1.8, ignore);
    // Le bâtisseur file au pied du mur qui monte, et le longe d'un bout à l'autre, du côté de son dresseur.
    const ch = sortie && lignee(e.cle) === "limacon" ? ouv.enChantier(pid, now) : undefined;
    let capMur: number | undefined;
    if (ch) {
      if (!c.auChantier) {
        c.auChantier = true;
        fx.jaillir(c.pos.add(up.scale(0.3)), e.couleur, 8, { vitesse: 2, duree: 0.4, taille: 0.09, gravite: 4 });
        sonEn(ch.de, "pop", 0.4, 1.2);
      }
      const le = ch.a.subtract(ch.de);
      const n = Vector3.Cross(ch.haut, le).normalize();
      const cote = Vector3.Dot(vec(p).subtractInPlace(ch.de), n) >= 0 ? 1 : -1;
      Vector3.LerpToRef(ch.de, ch.a, lisse(ch.k), c.pos);
      c.pos.addInPlace(n.scale(cote * 0.55)).subtractInPlace(ch.haut.scale(0.22));
      versLocal(uTmp, { x: le.x, y: le.y, z: le.z }, loc);
      capMur = Math.atan2(loc.x, loc.z);
      c.vitesse = 0.4;
      versLocal(uTmp, { x: p.x - c.pos.x, y: p.y - c.pos.y, z: p.z - c.pos.z }, loc);
      dh = Math.hypot(loc.x, loc.z);
    } else if (c.auChantier) {
      c.auChantier = false;
      c.rentre = true;
    }
    const rentre = !!c.rentre && !ch && dh > 5;
    if (!ch) c.rentre = false;
    if ((dh > TROP_LOIN || decroche || rentre) && sortie && !ch) {
      // Juste sous lui : on le rejoint derrière, du côté où elle regarde.
      const k = dh > 0.5 ? R / dh : 0;
      if (k > 0) versMonde(uTmp, -loc.x * k, -loc.z * k, dirM);
      else versMonde(uTmp, -Math.sin(c.cap) * R, -Math.cos(c.cap) * R, dirM);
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
    // Elle tire, ou elle évolue : elle reste plantée là.
    const salve = salves.get(pid);
    const tire = !!salve && now < salve.fin;
    if (salve && !tire) {
      salves.delete(pid);
      canons(c.m, 0);
    }
    const fige = tire || !!c.evo;
    // Elle court vers lui tant qu'elle est trop loin, s'arrête à sa distance.
    if (sortie && !ch) {
      const voulue = fige ? 0 : vitesseSuivi(dh - R);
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
    // Elle regarde où elle va, ou son dresseur quand elle l'attend (en jetant un œil alentour) ;
    // un chien qui tire se tourne vers sa cible, et y pointe sa tête (son arme).
    let etatAnim = FLANE;
    let lacet = 0;
    let tangage = 0;
    if (tire && salve) {
      versLocal(uTmp, { x: salve.dir.x, y: salve.dir.y, z: salve.dir.z }, loc);
      const vers = Math.atan2(loc.x, loc.z);
      c.cap = tourner(c.cap, vers, dt * 14);
      lacet = Math.atan2(Math.sin(vers - c.cap), Math.cos(vers - c.cap));
      tangage = -Math.asin(Math.max(-1, Math.min(1, loc.y)));
      etatAnim = GRONDE;
      // Le dresseur qui tient le Barrage : on envoie la visée au serveur, dix fois par seconde.
      if (pid === ctx.selfId && now > prochaineVisee) {
        prochaineVisee = now + 100;
        const d = visee3D(p);
        if (d) {
          salve.dir.copyFrom(d);
          ctx.send("visee", { dx: d.x, dy: d.y, dz: d.z });
        }
      }
    } else if (c.evo) {
      etatAnim = FLANE;
    } else if (dh > 0.2) {
      const vers = Math.atan2(loc.x, loc.z) + (c.vitesse < 0.3 ? Math.sin(temps * 0.6 + c.m.phase) * 0.6 : 0);
      c.cap = tourner(c.cap, vers, dt * (c.vitesse > 0.3 ? 10 : 3));
    }
    // Le Flair des chiens : il se tourne vers le premier joueur qui approche, et gronde.
    if (!tire && !c.evo && lignee(e.cle) === "canigun" && sortie) {
      let qui: string | undefined;
      let dq = 20;
      for (const [aid] of ctx.component("player").entries()) {
        if (aid === pid) continue;
        const ap = ctx.pose(aid);
        if (!ap) continue;
        const da = Math.hypot(ap.x - c.pos.x, ap.y - c.pos.y, ap.z - c.pos.z);
        if (da < dq) {
          dq = da;
          qui = aid;
        }
      }
      if (qui !== c.flair) {
        c.flair = qui;
        if (qui) sonEn(c.pos, "bt-gronde", pid === ctx.selfId ? 0.8 : 0.4, lignee(e.cle) === "canigun" && e.de ? 0.8 : 1);
      }
      const ap = qui ? ctx.pose(qui) : undefined;
      if (ap) {
        versLocal(uTmp, { x: ap.x - c.pos.x, y: ap.y - c.pos.y, z: ap.z - c.pos.z }, loc);
        const vers = Math.atan2(loc.x, loc.z);
        lacet = Math.atan2(Math.sin(vers - c.cap), Math.cos(vers - c.cap));
        if (Math.abs(lacet) > 1.1 && c.vitesse < 0.3) c.cap = tourner(c.cap, vers, dt * 4);
        if (c.vitesse < 0.3) etatAnim = GRONDE;
      }
    }
    if (ch && capMur !== undefined) {
      c.cap = capMur;
      etatAnim = MACONNE;
    }
    // Les limaces laissent leur bave derrière elles (elle sèche vite, derrière un compagnon).
    if (sortie && lignee(e.cle) === "limacon" && (!c.bave || Vector3.DistanceSquared(c.bave, c.pos) > 0.3)) {
      (c.bave ??= new Vector3()).copyFrom(c.pos);
      ouv.bave(c.pos, up, 7, e.de ? 0.42 : 0.28);
    }
    viserChien(c.m, lacet, tangage);
    // Où on la dessine.
    const bob = e.vol > 0 ? e.vol * 0.75 + Math.sin(temps * 2.2 + c.m.phase) * 0.12 : 0;
    const k = sortie ? Math.min(1, (now - c.sortie) / 380) : 0;
    c.m.racine.setEnabled(sortie);
    c.m.racine.position.copyFrom(c.pos).addInPlace(up.scale(bob));
    redresse(uTmp, qp);
    qHaut.set(qp.x, qp.y, qp.z, qp.w);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, c.cap, qCap);
    qHaut.multiplyToRef(qCap, c.m.racine.rotationQuaternion!);
    if (c.evo) evoluer(pid, c, now, up, echelle);
    else anime(c.m, temps, etatAnim, c.vitesse, echelle * (sortie ? ressort(k) : 0));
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

  // --- L'enclos du Village : les bestioles qu'on ne porte pas, et le panneau pour changer d'équipe ---
  const enclos = enclosVue(ctx, {
    fab,
    racine,
    calque,
    placer,
    son,
    collection: maCollection,
    equipe: monEquipe,
    liens: mesLiens,
    occupe: () => vise || viseMur || roueOuverte || !fen.hidden,
  });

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
  let astuceRecharge = false;
  let astuceMuret = false;
  /** L'instant du ciel (le jour, la nuit), comme le serveur. */
  const instantDuCiel = () => {
    let h: Horloge | undefined;
    for (const [, v] of ctx.component("horloge")?.entries() ?? []) h = v;
    return instant(h, Date.now());
  };
  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    const now = performance.now();
    const moi = ctx.pose(ctx.selfId);
    const eclat = now < eclatFin;
    // Les bulles de savon chatoient (une teinte qui tourne lentement sur les bords).
    const teinte = Color3.FromHSV((temps * 40) % 360, 0.35, 1);
    fx.savon.emissiveFresnelParameters!.leftColor = teinte;

    // Les bestioles sauvages. La nuit, la Veilleuse de la Lucioline montre leur nom de plus loin.
    let proche: { v: Vue; d: number } | undefined;
    const actifMoi = moiDresseur()?.actif ?? "";
    const veilleuse = actifMoi === "lucioline" && estNuit(instantDuCiel());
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
        if (d < 60 && b.etat === GRONDE && v.etat !== TIRE) {
          // Le Canigun t'a vu : il gronde, puis aboie.
          emote(v, "!", "#ff5a52");
          sonEn(w3.set(p.x, p.y, p.z), "bt-gronde", 0.9);
          setTimeout(() => sonEn(w3.set(p.x, p.y, p.z), "bt-aboie", 0.8), 650);
        } else if (d < 45 && b.etat === ESSOUFFLEE && v.e.cle === "canigun") {
          emote(v, "🔄", "#ffe36b");
          if (d < 25 && !astuceRecharge) {
            astuceRecharge = true;
            toast("Le Canigun recharge : c'est le moment de lancer ta bulle !", true);
          }
        } else if (d < 45 && b.etat === MACONNE) {
          // Le Limaçon t'a vu : il monte son muret. Occupé, il se laisse prendre.
          emote(v, "🧱", "#ffb347");
          sonEn(w3.set(p.x, p.y, p.z), "bt-truelle", 0.8);
          if (d < 25 && !astuceMuret) {
            astuceMuret = true;
            toast("Le Limaçon monte un muret : lance ta bulle pendant qu'il maçonne, ou contourne le mur !", true);
          }
        } else if (d < 45 && b.etat === FUIT && v.e.cle === "limacon") {
          emote(v, "🫣", "#ffe36b");
        } else if (d < 45 && b.etat === FUIT && (v.etat === FLANE || v.etat === ESSOUFFLEE)) {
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
      // Le Limaçon : sa traînée de bave (on le piste), et la poussière du chantier quand il maçonne.
      if (v.e.cle === "limacon" && b.etat !== ENBULLE) {
        if (!v.bave || Vector3.DistanceSquared(v.bave, w3) > 0.2) {
          (v.bave ??= new Vector3()).copyFrom(w3);
          ouv.bave(w3, hautEn(p), 45);
        }
        if (b.etat === MACONNE && Math.random() < dt * 14) {
          const devant = Vector3.Forward().rotateByQuaternionToRef(v.m.racine.rotationQuaternion!, new Vector3());
          fx.jaillir(w3.add(devant.scale(0.9)).addInPlace(hautEn(p).scale(0.15)), "#c9c5bd", 1, { vitesse: 1.2, duree: 0.4, taille: 0.08, gravite: 2 });
          if (Math.random() < 0.25) sonEn(w3, "bt-parpaing", 0.3, 1.6 + Math.random() * 0.4);
        }
      }
      // Le nom au-dessus, de près (ou de loin pendant l'Éclat), et le compte à rebours du Ronflaon.
      const attente = v.capture?.attente ? Math.max(0, (v.capture.attente - now) / 1000) : 0;
      const montrer = d < 14 || (eclat && d < 150) || (attente > 0 && d < 80) || (veilleuse && d < 40);
      // Trempée : des gouttes tombent d'elle. Sonnée : des étoiles lui tournent autour de la tête.
      if (b.trempe && Math.random() < dt * 10) fx.jaillir(centre(v, p), "#7cc8ff", 1, { vitesse: 0.6, duree: 0.5, taille: 0.06, gravite: 7, monte: -0.5 });
      if (b.etat === SONNEE && Math.random() < dt * 8) {
        const tete = centre(v, p).addInPlace(hautEn(p).scale(v.e.taille * 0.55));
        fx.jaillir(tete, "#ffe36b", 1, { vitesse: 1.4, duree: 0.45, taille: 0.07, gravite: -0.5, monte: 0.2 });
      }
      const dessus = v.e.vol + v.e.taille * (b.etat === ENBULLE ? 1.55 : 1.15) + 0.25;
      proj.set(p.x + uTmp.x * dessus, p.y + uTmp.y * dessus, p.z + uTmp.z * dessus);
      if (montrer) {
        const texte =
          attente > 0
            ? `🫧 ${v.e.nom} : une 2ᵉ bulle ! ${Math.ceil(attente)} s`
            : eclat && d >= 14
              ? `✨ ${v.e.nom} · ${Math.round(d)} m`
              : `${v.e.nom} ${v.e.cle === "limacon" && b.etat === FUIT ? "🐚" : (ETAT[b.etat] ?? "")}${b.trempe ? "💧" : ""}${v.e.cle === "canigun" && b.etat === ESSOUFFLEE ? " recharge !" : ""}`;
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
    if (viseMur) majMur(now);
    if (roueOuverte) majRoue();
    if (echange && now > echange.fin) echange = undefined;
    indice.hidden = vise || viseMur || roueOuverte || !proche || !fen.hidden || enclos.ouvert;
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
      const evo = evolutions.get(pid);
      if (avant !== voulu && c && e && evo && avant === evo.de && voulu === evo.vers && performance.now() - evo.t < 6000) {
        // Une évolution : le même compagnon change de forme, sous nos yeux.
        dejaVu.set(pid, voulu);
        evolutions.delete(pid);
        commencerEvolution(pid, c, e, evo.nom);
      } else if (avant !== voulu) {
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

    // Le petit encart du compagnon : sa famille, ses étoiles, son pouvoir, la meute, l'évolution.
    const d = moiDresseur();
    const e = d?.actif ? PAR_CLE.get(d.actif) : undefined;
    const col = depuisTexte(d?.collection ?? "");
    const connues = SAUVAGES.filter((x) => formeDe(x, col)).length;
    hud.hidden = !d || (connues === 0 && vues.size === 0);
    if (!hud.hidden) {
      const r = e ? rechargeDe(e.cle, now) : { reste: 0, total: 1 };
      const niveau = e ? monNiveau(e.cle) : 0;
      // La meute : un autre joueur, près de moi, avec un compagnon d'une autre famille.
      let meute = false;
      const mp = e ? ctx.pose(ctx.selfId) : undefined;
      if (e && mp) {
        for (const [pid, od] of ctx.component("dresseur").entries()) {
          const f = od.actif ? PAR_CLE.get(od.actif)?.famille : undefined;
          if (pid === ctx.selfId || !f || f === e.famille) continue;
          const op = ctx.pose(pid);
          if (op && Math.hypot(op.x - mp.x, op.y - mp.y, op.z - mp.z) < MEUTE_M) meute = true;
        }
      }
      // L'indice ne se montre que sur la forme de base qu'on a avec soi (pas sur l'évoluée).
      const base = e?.evolution ? e : undefined;
      const evoluable = !!base && peutEvoluer(base, niveau, col[base.cle] ?? 0);
      const nouvelle = enEchange();
      const cle = `${e?.cle}|${Math.ceil(r.reste)}|${connues}|${niveau}|${meute}|${evoluable}|${d?.equipe}|${nouvelle ? Math.ceil((echange!.fin - now) / 1000) : ""}`;
      if (hud.dataset.cle !== cle) {
        hud.dataset.cle = cle;
        hud.replaceChildren();
        if (e) {
          const fam = el("span", "bt-fam", FAMILLES[e.famille].nom);
          fam.style.background = FAMILLES[e.famille].couleur;
          const et = el("span", "bt-etoiles");
          et.innerHTML = etoiles(niveau);
          hud.append(el("b", "", e.nom), document.createTextNode(" "), fam, document.createTextNode(" "), et);
          if (meute) hud.append(el("span", "bt-meute", "MEUTE"));
          const batisseur = lignee(e.cle) === "limacon";
          hud.append(el("br"), el("kbd", "", "F"), document.createTextNode(` ${e.pouvoir.nom}${r.reste > 0 ? ` (${Math.ceil(r.reste)} s)` : batisseur ? " : maintiens pour viser" : " : prêt !"}`));
          const barre = el("div", "bt-barre");
          barre.append(el("i"));
          hud.append(barre);
          hud.append(el("div", "", `${e.passif.nom} : ${e.passif.texte}`));
          if (evoluable) hud.append(el("div", "evo", `★★★ ${base!.nom} peut évoluer : B, puis « Faire évoluer »`));
        } else {
          hud.append(el("b", "", "Aucune bestiole avec toi"), el("br"), document.createTextNode("Maintiens C pour viser une bestiole"));
        }
        hud.append(el("br"), el("kbd", "", "B"), document.createTextNode(` bestiaire (${connues}/${SAUVAGES.length})`));
        const taille = monEquipe().length;
        if (taille > 1) hud.append(el("br"), document.createTextNode("maintiens "), el("kbd", "", "B"), document.createTextNode(` : changer (équipe ${taille}/${EQUIPE_MAX})`));
        if (nouvelle) hud.append(el("div", "evo", `${nouvelle.nom} attend une place : maintiens B (${Math.ceil((echange!.fin - now) / 1000)} s)`));
      }
      const i = hud.querySelector<HTMLElement>(".bt-barre i");
      if (i && e) {
        i.style.width = `${100 * (1 - Math.min(1, r.reste / r.total))}%`;
        i.style.background = FAMILLES[e.famille].couleur;
      }
    }
    if (!fen.hidden) dessinerBestiaire();
    ouv.maj(dt, now);
    enclos.maj(dt, temps);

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
