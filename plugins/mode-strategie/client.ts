/**
 * La grande bataille, côté client : la vue et les commandes.
 *
 * - Touche B : lancer (ou proposer) une bataille. L'état (phase, chrono, lanceur) arrive dans le
 *   composant `partie` ; mon camp, dans le composant `camp`.
 * - Le lanceur (partie.lanceur, c'est lui qui a appuyé sur B) voit la bataille du dessus : on
 *   demande au plugin camera (camera:reglage) une caméra haute et presque verticale, on vise avec
 *   le curseur (son intersection avec le sol, calculée sans scene.pick). Les autres joueurs
 *   restent en troisième personne : clic pour capturer la souris, visée au centre de l'écran
 *   (comme le plugin combat, qui reste silencieux ici : le champ est une zone hors du monde, il
 *   ne capture jamais la souris tout seul et ne tire pas).
 * - L'interface : un bandeau (phase, chrono, camp) ; les annonces passent par le chat.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../combat/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import { horloge } from "./regles.js";
import "./types.js";

/** Vue de dessus : distance de la caméra au sol, angle vertical (0 = à la verticale), champ. */
const HAUT = 46;
const BETA = 0.2;
const FOV = 0.95;

const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const { camera, canvas, engine } = ctx;

  // --- L'état ------------------------------------------------------------------------------------

  const etat = () => {
    for (const [, p] of ctx.component("partie").entries()) return p;
    return undefined;
  };
  const enBataille = () => {
    const e = etat();
    return e?.phase === "bataille" && !!ctx.component("camp").get(ctx.selfId);
  };
  const estLanceur = () => etat()?.lanceur === ctx.selfId;

  // --- L'interface --------------------------------------------------------------------------------

  const bandeau = ctx.ui.appendChild(document.createElement("div"));
  bandeau.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);text-align:center;color:#fff;font:600 15px system-ui;text-shadow:0 1px 3px #000c;pointer-events:none;white-space:pre-line";
  let dernierTexte = "";
  const montrer = (texte: string) => {
    if (texte === dernierTexte) return;
    dernierTexte = texte;
    bandeau.textContent = texte;
  };

  ctx.onFrame(() => {
    const e = etat();
    const camp = ctx.component("camp").get(ctx.selfId)?.nom;
    if (!e || e.phase === "place") {
      montrer("");
      return;
    }
    if (e.phase === "decompte") {
      montrer(`⚔️ La bataille commence dans ${Math.ceil(e.chrono)} s…${estLanceur() ? "\nTu verras le champ du dessus." : ""}`);
      return;
    }
    if (!camp) {
      montrer("");
      return;
    }
    const qui = camp === "bleus" ? "les Bleus (uniforme français)" : "les Gris (uniforme allemand)";
    montrer(`⚔️ Tu es des ${qui} — ${horloge(e.chrono)}${estLanceur() ? "\nVue du dessus : ZQSD déplace ton soldat, le curseur vise, clic pour tirer." : "\nClic pour capturer la souris, clic pour tirer."}`);
  });

  // --- Lancer --------------------------------------------------------------------------------------

  addEventListener("keydown", (e) => {
    if (e.code !== "KeyB" || e.repeat || isTyping()) return;
    if (etat()?.phase !== "place") return;
    ctx.send("lancer", {});
  });

  // --- La caméra -----------------------------------------------------------------------------------

  // Le lanceur, et lui seul, joue du dessus : on impose à la caméra une distance et un angle
  // verticaux (le plugin camera ramène tout en douceur, et la souris reprend la main après).
  ctx.on("camera:reglage", (r) => {
    if (!enBataille() || !estLanceur()) return;
    r.beta = BETA;
    r.distance = HAUT;
    r.fov = FOV;
  });

  // --- La visée et le tir ---------------------------------------------------------------------------

  const tir = ctx.input("tir");
  const sonGroupe = () => {
    const ids = [ctx.selfId];
    for (const [pid, part] of ctx.component("peepPart").entries()) if (part.owner === ctx.selfId) ids.push(pid);
    return ids;
  };

  let mx = -1;
  let my = -1;
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    mx = ((e.clientX - r.left) / r.width) * engine.getRenderWidth();
    my = ((e.clientY - r.top) / r.height) * engine.getRenderHeight();
  });

  let tenu = false;
  const capture = () => document.pointerLockElement === canvas;
  let etaitEnBataille = false;

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || isTyping() || !enBataille()) return;
    if (!estLanceur() && !capture()) {
      void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
    }
    tenu = true;
    e.preventDefault();
  });
  addEventListener("pointerup", (e) => {
    if (e.button === 0) tenu = false;
  });
  canvas.addEventListener("contextmenu", (e) => {
    if (enBataille()) e.preventDefault();
  });

  /** Visée du lanceur, vue du dessus : le curseur vise le sol (à la hauteur de la poitrine). */
  const near = new Vector3();
  const loin = new Vector3();
  const dir = new Vector3();
  const cible = new Vector3();
  const moi = new Vector3();
  const identite = Matrix.Identity();
  function viserDessus() {
    const p = ctx.pose(ctx.selfId);
    if (!p) return;
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    if (mx < 0) {
      mx = w / 2;
      my = h / 2;
    }
    Vector3.UnprojectToRef(near.set(mx, my, 0), w, h, identite, camera.getViewMatrix(), camera.getProjectionMatrix(), near);
    Vector3.UnprojectToRef(loin.set(mx, my, 1), w, h, identite, camera.getViewMatrix(), camera.getProjectionMatrix(), loin);
    loin.subtractToRef(near, dir);
    const yc = p.y - 0.2; // la hauteur des fusils : on tire à plat, comme tout le monde ici
    if (dir.y < -1e-3) {
      cible.copyFrom(near).addInPlace(dir.scale((yc - near.y) / dir.y));
    } else {
      // Le curseur au-dessus de l'horizon : on tire droit devant, à 60 m.
      const n = Math.hypot(dir.x, dir.z) || 1;
      cible.set(p.x + (dir.x / n) * 60, yc, p.z + (dir.z / n) * 60);
    }
    moi.set(p.x, yc, p.z);
    cible.subtractInPlace(moi);
    if (cible.lengthSquared() < 1e-4) cible.set(1, 0, 0);
    cible.normalize();
    tir.dx = cible.x;
    tir.dy = 0;
    tir.dz = cible.z;
  }

  /** Visée des autres, en troisième personne : le centre de l'écran (comme le plugin combat). */
  const regard = new Vector3();
  const vise = new Vector3();
  function viserEpaule() {
    const p = ctx.pose(ctx.selfId);
    if (!p) return;
    camera.target.subtractToRef(camera.position, regard);
    if (regard.lengthSquared() < 1e-6) return;
    regard.normalize();
    const de = camera.target;
    const q: { from: Vector3; to: Vector3; ignore: string[]; hit?: { x: number; y: number; z: number } } = {
      from: de.clone(),
      to: de.add(regard.scale(400)),
      ignore: sonGroupe(),
    };
    ctx.emit("physics:raycast", q as never);
    vise.set(q.hit?.x ?? q.to.x, q.hit?.y ?? q.to.y, q.hit?.z ?? q.to.z);
    vise.subtractFromFloats(p.x, p.y, p.z);
    // Cible collée à la tête (ou derrière) : on tire tout droit dans l'axe de la caméra.
    if (vise.lengthSquared() < 1 || Vector3.Dot(vise, regard) <= 0) vise.copyFrom(regard);
    vise.normalize();
    tir.dx = vise.x;
    tir.dy = vise.y;
    tir.dz = vise.z;
  }

  ctx.onFrame(() => {
    const bataille = enBataille();
    if (etaitEnBataille && !bataille && capture()) document.exitPointerLock();
    etaitEnBataille = bataille;
    if (!bataille) {
      tenu = false;
      return;
    }
    if (estLanceur()) viserDessus();
    else viserEpaule();
    if (tenu) tir.feu = true;
  });

  // --- Les sons des soldats ---------------------------------------------------------------------------

  ctx.onMessage("tir-pnj", (m: { de: string }) => {
    ctx.emit("son:jouer", { son: "tir", sur: m.de, volume: 0.5 });
  });
}
