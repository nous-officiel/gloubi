/**
 * Les bestioles, côté client : leur allure (modeles.ts), leur nom quand on s'approche, la bulle
 * de capture (C), le bestiaire (B), la bestiole qui t'accompagne et son pouvoir (F).
 *
 * Le serveur décide de tout (où elles vont, si la capture réussit, la recharge des pouvoirs) :
 * ici, on dessine et on envoie des intentions.
 */
import { Color3, type InstancedMesh, Matrix, MeshBuilder, Quaternion, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../son/types.js";
import { haut, redresse } from "../physics/planete.js";
import { chanceDeCapture, DORT, ESPECES, ESSOUFFLEE, FUIT, PAR_CLE, PORTEE, depuisTexte, unOuUne, type Espece } from "./especes.js";
import { anime, atelier, type Modele } from "./modeles.js";
import "./types.js";

const CSS = `
.bt [hidden] { display:none !important; }
.bt-nom { position:absolute; transform:translate(-50%,-100%); padding:1px 7px; border-radius:8px; background:#0f2a1fcc; color:#d8ffb0;
  font:700 12px system-ui, sans-serif; white-space:nowrap; pointer-events:none; border:1px solid #9be36a88; }
.bt-nom.eclat { background:#3a2a00dd; color:#ffe36b; border-color:#ffe36b; }
.bt-indice { position:absolute; left:50%; bottom:24%; transform:translateX(-50%); padding:6px 14px; border-radius:6px; background:#0f2a1fe6;
  color:#d8ffb0; font:600 14px system-ui, sans-serif; border:1px solid #9be36a; pointer-events:none; white-space:nowrap; }
.bt-toasts { position:absolute; left:50%; top:14%; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:6px; pointer-events:none; }
.bt-toast { padding:7px 16px; border-radius:18px; background:#0f2a1fe6; color:#fff; font:600 14px system-ui, sans-serif; border:2px solid #9be36a;
  box-shadow:0 4px 18px #0007; transition:opacity .5s, transform .5s; }
.bt-toast.grand { font-size:20px; padding:10px 22px; border-color:#ffe36b; color:#ffe36b; }
.bt-toast.fin { opacity:0; transform:translateY(-10px); }
.bt-hud { position:absolute; right:14px; bottom:64px; min-width:190px; padding:8px 10px; border-radius:10px; background:#0f2a1fd9; color:#eaffd9;
  font:12px system-ui, sans-serif; border:1px solid #9be36a88; pointer-events:none; }
.bt-hud b { font-size:14px; color:#fff; } .bt-hud kbd, .bt-fen kbd { padding:0 5px; border-radius:3px; background:#eaffd9; color:#0f2a1f; font:700 11px ui-monospace, monospace; }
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
const ETAT = ["", "💨", "😮‍💨", "💤"];
const RARETE = { commune: "commune", "peu commune": "peu commune", rare: "★ rare" } as const;
const pct = (x: number) => `${Math.round(x * 100)} %`;

interface Vue {
  m: Modele;
  e: Espece;
  nom: HTMLElement;
  /** Dernière position dessinée, pour estimer la vitesse. */
  avant: Vector3;
  vitesse: number;
  /** Clin d'œil : invisible jusqu'à ce moment (ms). */
  cache: number;
  ronfle: number;
}

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  const racine = el("div", "bt");
  const style = el("style");
  style.textContent = CSS;
  const indice = el("div", "bt-indice");
  const toasts = el("div", "bt-toasts");
  const hud = el("div", "bt-hud");
  const fen = el("div", "bt-fen");
  indice.hidden = fen.hidden = hud.hidden = true;
  racine.append(style, indice, toasts, hud, fen);
  ctx.ui.append(racine);

  const son = (s: string, sur?: string, volume = 1, hauteur = 1) => ctx.emit("son:jouer", { son: s, sur, volume, hauteur });
  function toast(texte: string, grand = false) {
    const t = el("div", `bt-toast${grand ? " grand" : ""}`, texte);
    toasts.append(t);
    while (toasts.children.length > 4) toasts.firstElementChild?.remove();
    setTimeout(() => t.classList.add("fin"), grand ? 3500 : 2500);
    setTimeout(() => t.remove(), grand ? 4100 : 3100);
  }

  const fab = atelier(scene);
  const T = () => ctx.component("transform");
  const vues = new Map<string, Vue>();

  ctx.component("bestiole").onAdd((b, id) => {
    const e = PAR_CLE.get(b.espece);
    if (!e) return;
    const m = fab.creer(e.cle);
    m.racine.setEnabled(false);
    const nom = el("div", "bt-nom");
    nom.hidden = true;
    racine.append(nom);
    vues.set(id, { m, e, nom, avant: new Vector3(), vitesse: 0, cache: 0, ronfle: 0 });
  });
  ctx.component("bestiole").onRemove((_b, id) => {
    const v = vues.get(id);
    if (!v) return;
    fab.detruire(v.m);
    v.nom.remove();
    vues.delete(id);
  });

  // --- Effets : anneaux qui s'étendent, bulles ------------------------------------------------------
  const effets: Array<{ mesh: Mesh; mat: StandardMaterial; t: number; duree: number; maj: (k: number) => void }> = [];
  function anneau(pos: Vector3, couleur: string, rayon: number, duree = 0.7) {
    const mesh = MeshBuilder.CreateTorus("bt-anneau", { diameter: 1, thickness: 0.08, tessellation: 40 }, scene);
    const mat = new StandardMaterial("bt-anneau", scene);
    mat.emissiveColor = Color3.FromHexString(couleur);
    mat.disableLighting = true;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.position.copyFrom(pos);
    const u = haut(pos.x, pos.y, pos.z, { x: 0, y: 0, z: 0 });
    const q = redresse(u, { x: 0, y: 0, z: 0, w: 1 });
    mesh.rotationQuaternion = new Quaternion(q.x, q.y, q.z, q.w);
    effets.push({ mesh, mat, t: 0, duree, maj: (k) => { mesh.scaling.setAll(0.3 + k * rayon * 2); mat.alpha = 1 - k; } });
  }
  function bulle(pos: Vector3, couleur: string, taille: number, duree = 0.5) {
    const mesh = MeshBuilder.CreateSphere("bt-bulle", { diameter: 1, segments: 12 }, scene);
    const mat = new StandardMaterial("bt-bulle", scene);
    mat.diffuseColor = Color3.FromHexString(couleur);
    mat.emissiveColor = mat.diffuseColor.scale(0.6);
    mat.specularColor.set(1, 1, 1);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.position.copyFrom(pos);
    effets.push({ mesh, mat, t: 0, duree, maj: (k) => { mesh.scaling.setAll(taille * (0.5 + k)); mat.alpha = 0.55 * (1 - k); } });
  }
  /** Une bulle lancée de `de` vers `a`. */
  function lancer(de: Vector3, a: Vector3) {
    const mesh = MeshBuilder.CreateSphere("bt-lancer", { diameter: 0.45, segments: 10 }, scene);
    const mat = new StandardMaterial("bt-lancer", scene);
    mat.diffuseColor = Color3.FromHexString("#bfe8ff");
    mat.emissiveColor = new Color3(0.4, 0.6, 0.8);
    mat.specularColor.set(1, 1, 1);
    mat.alpha = 0.6;
    mesh.material = mat;
    mesh.isPickable = false;
    const u = haut(de.x, de.y, de.z, { x: 0, y: 0, z: 0 });
    const up = new Vector3(u.x, u.y, u.z);
    effets.push({
      mesh, mat, t: 0, duree: 0.28,
      maj: (k) => {
        Vector3.LerpToRef(de, a, k, mesh.position);
        mesh.position.addInPlace(up.scale(Math.sin(k * Math.PI) * 1.2));
      },
    });
  }

  // --- Ce que dit le serveur ------------------------------------------------------------------------
  const vec = (p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z);
  ctx.onMessage<{ x: number; y: number; z: number; espece: string; par: string; nom: string; nouvelle: boolean }>("capture", (m) => {
    const e = PAR_CLE.get(m.espece);
    if (!e) return;
    const p = vec(m);
    bulle(p, "#bfe8ff", e.taille * 1.8, 0.6);
    anneau(p, e.couleur, 2.5);
    if (m.par === ctx.selfId) {
      son(m.nouvelle ? "bonus" : "piece");
      toast(m.nouvelle ? `Nouvelle espèce : ${e.nom} ! (B : bestiaire)` : `${e.nom} capturé${e.genre === "f" ? "e" : ""} !`, m.nouvelle);
    } else {
      son("bulle", undefined, 0.5);
      toast(`${m.nom} a capturé ${unOuUne(e)}`);
    }
  });
  ctx.onMessage<{ x: number; y: number; z: number; espece: string; par: string; aides: number; seul: boolean }>("rate", (m) => {
    const e = PAR_CLE.get(m.espece);
    if (!e) return;
    bulle(vec(m), "#ffffff", e.taille * 1.4, 0.35);
    if (m.par !== ctx.selfId) return;
    son("pop");
    if (m.seul) toast(`${e.nom} est trop lourd pour toi seul·e : reviens à deux !`);
    else if (e.cle === "galetou") toast("Raté ! Le Galetou s'est roulé en boule. Attends qu'il se déroule.");
    else toast(`Raté ! ${e.genre === "f" ? "Elle" : "Il"} s'échappe… attends qu'${e.genre === "f" ? "elle" : "il"} s'essouffle.`);
  });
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
        anneau(p, e.couleur, 1.5, 0.5);
        son("saut", m.id);
        break;
      case "pelotin":
        anneau(p, e.couleur, 7, 0.9);
        bulle(p, "#ffc4e4", 3, 0.8);
        son("magie", m.id);
        break;
      case "flaquette":
        anneau(p, e.couleur, 8, 0.6);
        anneau(p, "#d9f2ff", 5, 0.45);
        son("vidange", m.id);
        break;
      case "galetou":
        son("choc", m.id, 0.8, 0.7);
        break;
      case "clignotte":
        bulle(p, e.couleur, 1.6, 0.35);
        son("elan", m.id);
        break;
      case "lucioline":
        anneau(p, e.couleur, 12, 1.2);
        son("magie", m.id, 1, 1.4);
        if (moi) {
          eclatFin = performance.now() + 15000;
          toast("Éclat : les bestioles proches brillent pendant 15 s");
        }
        break;
      case "zephyrin":
        anneau(p, e.couleur, 3, 0.5);
        son("souffle", m.id);
        break;
      case "ronflaon":
        anneau(p, e.couleur, 25, 1.6);
        anneau(p, "#e5dbff", 15, 1.2);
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
      document.createTextNode("Sur l'Île Sauvage, approche-toi d'une bestiole et appuie sur "),
      el("kbd", "", "C"),
      document.createTextNode(" pour lancer une bulle. Une bestiole qui fuit s'échappe souvent ; essoufflée (😮‍💨) ou endormie (💤), elle est à toi. "),
      el("kbd", "", "F"),
      document.createTextNode(" : le pouvoir de la bestiole qui t'accompagne. Le Ronflaon se soulève à deux."),
    );
    fen.append(grille, aide);
  }

  // --- Clavier -------------------------------------------------------------------------------------
  let cible: { id: string; v: Vue; d: number } | undefined;
  const avant = new Vector3();
  addEventListener("keydown", (ev) => {
    try {
      if (ev.repeat || isTyping()) return;
      if (ev.code === "KeyB") {
        fen.hidden = !fen.hidden;
        if (!fen.hidden) {
          rendu = "";
          dessinerBestiaire();
        }
      } else if (ev.code === "Escape" && !fen.hidden) {
        fen.hidden = true;
      } else if (ev.code === "KeyC") {
        const moi = ctx.pose(ctx.selfId);
        if (!cible || !moi) {
          if (vues.size && moi) toast("Aucune bestiole à portée de bulle");
          return;
        }
        ctx.send("capture", { cible: cible.id });
        lancer(new Vector3(moi.x, moi.y, moi.z), cible.v.m.racine.position.clone());
        son("bulle", undefined, 0.7);
      } else if (ev.code === "KeyF") {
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

  // --- Les compagnons et les carapaces ------------------------------------------------------------
  const compagnons = new Map<string, { m: Modele; e: Espece; pos: Vector3; bulle: InstancedMesh }>();
  const matBulle = new StandardMaterial("bt-compagnon-bulle", scene);
  matBulle.diffuseColor = Color3.FromHexString("#cfeeff");
  matBulle.emissiveColor = new Color3(0.15, 0.22, 0.3);
  matBulle.specularColor.set(1, 1, 1);
  matBulle.alpha = 0.22;
  const sourceBulle = MeshBuilder.CreateSphere("bt-compagnon-bulle", { diameter: 1, segments: 14 }, scene);
  sourceBulle.material = matBulle;
  sourceBulle.position.set(0, -20000, 0);
  sourceBulle.isPickable = false;
  const matCarapace = new StandardMaterial("bt-carapace", scene);
  matCarapace.diffuseColor = Color3.FromHexString("#b8b0a0");
  matCarapace.emissiveColor = new Color3(0.35, 0.32, 0.25);
  matCarapace.alpha = 0.35;
  const carapaces = new Map<string, Mesh>();

  // --- Chaque image ----------------------------------------------------------------------------------
  const w3 = new Vector3();
  const proj = new Vector3();
  const qTmp = new Quaternion();
  const uTmp = { x: 0, y: 0, z: 0 };
  const qp = { x: 0, y: 0, z: 0, w: 1 };
  let temps = 0;
  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    const now = performance.now();
    const moi = ctx.pose(ctx.selfId);
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const vue = ctx.camera.viewport.toGlobal(w, h);
    const echelle = ctx.canvas.clientWidth / w;
    const eclat = now < eclatFin;
    const placer = (e: HTMLElement, p: Vector3) => {
      const s = Vector3.Project(p, Matrix.IdentityReadOnly, scene.getTransformMatrix(), vue);
      e.hidden = s.z < 0 || s.z > 1;
      e.style.left = `${s.x * echelle}px`;
      e.style.top = `${s.y * echelle}px`;
    };

    // Les bestioles sauvages.
    let meilleure: typeof cible;
    for (const [id, v] of vues) {
      const b = ctx.component("bestiole").get(id);
      const p = ctx.pose(id) ?? T().get(id);
      if (!b || !p) continue;
      const d = moi ? Math.hypot(moi.x - p.x, moi.y - p.y, moi.z - p.z) : Infinity;
      const visible = d < 140 && now >= v.cache;
      v.m.racine.setEnabled(visible);
      if (!visible && !(eclat && d < 150)) {
        v.nom.hidden = true;
        continue;
      }
      w3.set(p.x, p.y, p.z);
      const dist = Vector3.Distance(w3, v.avant);
      v.vitesse += (Math.min(10, dist / Math.max(dt, 1e-3)) - v.vitesse) * Math.min(1, dt * 6);
      v.avant.copyFrom(w3);
      v.m.racine.position.copyFrom(w3);
      v.m.racine.rotationQuaternion!.set(p.qx ?? 0, p.qy ?? 0, p.qz ?? 0, p.qw ?? 1);
      anime(v.m, temps, b.etat, v.vitesse);
      // À portée de bulle ?
      if (d < PORTEE + v.e.taille / 2 && (!meilleure || d < meilleure.d)) meilleure = { id, v, d };
      // Le nom au-dessus, de près (ou de loin pendant l'Éclat).
      const montrer = d < 14 || (eclat && d < 150);
      if (montrer) {
        const texte = eclat && d >= 14 ? `✨ ${v.e.nom} · ${Math.round(d)} m` : `${v.e.nom} ${ETAT[b.etat] ?? ""}`;
        if (v.nom.textContent !== texte) v.nom.textContent = texte;
        v.nom.classList.toggle("eclat", eclat);
        haut(p.x, p.y, p.z, uTmp);
        const dessus = v.e.vol + v.e.taille * 1.15 + 0.25;
        placer(v.nom, proj.set(p.x + uTmp.x * dessus, p.y + uTmp.y * dessus, p.z + uTmp.z * dessus));
      } else v.nom.hidden = true;
      // Le Ronflaon ronfle.
      if (v.e.cle === "ronflaon" && d < 35 && now > v.ronfle) {
        v.ronfle = now + 3200;
        son("souffle", id, 0.6, 0.35);
      }
    }
    cible = meilleure;
    indice.hidden = !cible || !fen.hidden;
    if (cible) {
      const b = ctx.component("bestiole").get(cible.id);
      const etat = b?.etat ?? 0;
      let aides = 0;
      for (const [pid] of ctx.component("player").entries()) {
        if (pid === ctx.selfId) continue;
        const pp = ctx.pose(pid);
        if (pp && Vector3.Distance(cible.v.m.racine.position, w3.set(pp.x, pp.y, pp.z)) < 6) aides++;
      }
      const chance = chanceDeCapture(cible.v.e, etat, aides);
      const pourquoi = etat === DORT ? " (endormi·e)" : etat === ESSOUFFLEE ? " (essoufflé·e)" : etat === FUIT ? " (en fuite)" : "";
      const texte = `C : lancer une bulle sur ${cible.v.e.nom}${pourquoi} · ${pct(chance)}`;
      if (indice.textContent !== texte) indice.textContent = texte;
    }

    // Les compagnons (tous les joueurs), qui flottent dans leur bulle autour de la tête.
    const vus = new Set<string>();
    for (const [pid, d] of ctx.component("dresseur").entries()) {
      const e = d.actif ? PAR_CLE.get(d.actif) : undefined;
      const p = ctx.pose(pid);
      let c = compagnons.get(pid);
      if (c && (!e || c.e !== e)) {
        fab.detruire(c.m);
        c.bulle.dispose();
        compagnons.delete(pid);
        c = undefined;
      }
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
      if (!e || !p) continue;
      vus.add(pid);
      if (!c) {
        const m = fab.creer(e.cle);
        const b = sourceBulle.createInstance(`bt-compagnon-bulle-${pid}`);
        b.isPickable = false;
        c = { m, e, pos: new Vector3(p.x, p.y, p.z), bulle: b };
        compagnons.set(pid, c);
      }
      haut(p.x, p.y, p.z, uTmp);
      redresse(uTmp, qp);
      // Une orbite lente autour de la tête, dans le plan horizontal local.
      const a = temps * 0.7 + (pid.charCodeAt(0) % 7);
      const ox = Math.cos(a) * 1.1;
      const oz = Math.sin(a) * 1.1;
      qTmp.set(qp.x, qp.y, qp.z, qp.w);
      const off = new Vector3(ox, 0.8 + Math.sin(temps * 2) * 0.12, oz).rotateByQuaternionToRef(qTmp, w3);
      const cible3 = new Vector3(p.x + off.x, p.y + off.y, p.z + off.z);
      const k = Math.min(1, dt * 8);
      c.pos.addInPlace(cible3.subtract(c.pos).scale(k));
      if (Vector3.Distance(c.pos, cible3) > 12) c.pos.copyFrom(cible3);
      const echelleC = Math.min(0.75, 0.48 / e.taille);
      // Il regarde dans le sens de son orbite.
      const lacet = Quaternion.RotationAxis(Vector3.Up(), -a);
      qTmp.multiplyToRef(lacet, c.m.racine.rotationQuaternion!);
      // Le modèle a les pieds en y = 0 (sauf les volants) : on le centre dans sa bulle.
      const centre = e.vol > 0 ? 0 : e.taille * 0.45 * echelleC;
      c.m.racine.position.set(c.pos.x - uTmp.x * centre, c.pos.y - uTmp.y * centre, c.pos.z - uTmp.z * centre);
      anime(c.m, temps, 0, 0.3, echelleC);
      c.bulle.position.copyFrom(c.pos);
      c.bulle.scaling.setAll(0.75 + Math.sin(temps * 3) * 0.02);
    }
    for (const [pid, c] of compagnons) {
      if (vus.has(pid)) continue;
      fab.detruire(c.m);
      c.bulle.dispose();
      compagnons.delete(pid);
    }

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
          hud.append(el("b", "", "Aucune bestiole avec toi"), el("br"), document.createTextNode("C près d'une bestiole pour la capturer"));
        }
        hud.append(el("br"), el("kbd", "", "B"), document.createTextNode(` bestiaire (${nb}/${ESPECES.length})`));
      }
      const i = hud.querySelector<HTMLElement>(".bt-barre i");
      if (i && e) i.style.width = `${100 * (1 - Math.min(1, reste / e.pouvoir.recharge))}%`;
    }
    if (!fen.hidden) dessinerBestiaire();

    // Effets.
    for (let i = effets.length - 1; i >= 0; i--) {
      const f = effets[i]!;
      f.t += dt;
      const k = Math.min(1, f.t / f.duree);
      f.maj(k);
      if (k >= 1) {
        f.mesh.dispose();
        f.mat.dispose();
        effets.splice(i, 1);
      }
    }
  });
}
