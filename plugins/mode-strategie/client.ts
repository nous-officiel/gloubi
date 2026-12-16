/**
 * La grande bataille, côté client : la vue, les commandes et l'interface.
 *
 * - Touche B : lancer (ou proposer) une bataille. L'état (phase, chrono, meneur, coureurs,
 *   arrivés) arrive dans le composant `partie` ; mon camp, dans le composant `camp`.
 * - Le meneur (partie.lanceur) voit la bataille du dessus : on demande au plugin camera
 *   (camera:reglage) une caméra haute et presque verticale. Ses ordres partent au curseur :
 *   clic = salve de bombes, J = vague de soldats, K = mitrailleuse (le point visé est
 *   l'intersection du curseur avec le sol, calculée sans scene.pick ; le serveur valide et
 *   limite les cadences).
 * - Les coureurs restent en troisième personne : clic pour capturer la souris, visée au centre
 *   de l'écran (comme le plugin combat, qui reste silencieux ici : le champ est hors du monde,
 *   il ne capture jamais la souris tout seul et ne tire pas).
 * - L'interface : un bandeau (phase, chrono, camp, score) ; les annonces passent par le chat ;
 *   les tirs des soldats et des mitrailleuses, l'explosion des bombes, font leur bruit.
 */
import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../combat/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import { ORIGINE, horloge } from "./regles.js";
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
  const enBataille = () => etat()?.phase === "bataille";
  const coureur = () => enBataille() && !!ctx.component("camp").get(ctx.selfId);
  const meneur = () => enBataille() && etat()?.lanceur === ctx.selfId;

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
    if (!e || e.phase === "place") {
      montrer("");
      return;
    }
    if (e.phase === "decompte") {
      montrer(`⚔️ La bataille commence dans ${Math.ceil(e.chrono)} s…${e.lanceur === ctx.selfId ? "\nTu verras le champ du dessus : à toi de défendre le front." : ""}`);
      return;
    }
    const score = ` — ${e.arrives}/${e.coureurs} arrivés — ${horloge(e.chrono)}`;
    if (meneur()) {
      montrer(`⚔️ Tu vois tout du dessus : empêche-les de traverser !${score}\nClic : salve de bombes · J : vague de soldats · K : mitrailleuse (au curseur)`);
      return;
    }
    if (!coureur()) {
      montrer(`⚔️ Bataille en cours (spectateur)${score}`);
      return;
    }
    const camp = ctx.component("camp").get(ctx.selfId)?.nom;
    montrer(`⚔️ Traverse le no man's land, atteins la tranchée d'en face ! (${camp === "bleus" ? "uniforme français" : "uniforme allemand"})${score}\nClic pour capturer la souris, clic pour tirer.`);
  });

  // --- Lancer --------------------------------------------------------------------------------------

  addEventListener("keydown", (e) => {
    if (e.code !== "KeyB" || e.repeat || isTyping()) return;
    if (etat()?.phase !== "place") return;
    ctx.send("lancer", {});
  });

  // --- La caméra -----------------------------------------------------------------------------------

  // Le meneur, et lui seul, voit du dessus : on impose à la caméra une distance et un angle
  // verticaux (le plugin camera ramène tout en douceur, et la souris reprend la main après).
  ctx.on("camera:reglage", (r) => {
    if (!meneur()) return;
    r.beta = BETA;
    r.distance = HAUT;
    r.fov = FOV;
  });

  // --- Le curseur du meneur : où frappe-t-il ? --------------------------------------------------------

  const near = new Vector3();
  const loin = new Vector3();
  const dir = new Vector3();
  const sol = new Vector3();
  const identite = Matrix.Identity();
  /** Le point du sol visé par le curseur (monde), ou undefined si l'on ne sait pas encore. */
  function curseurSol(): { x: number; y: number; z: number } | undefined {
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    if (mx < 0) {
      mx = w / 2;
      my = h / 2;
    }
    Vector3.UnprojectToRef(near.set(mx, my, 0), w, h, identite, camera.getViewMatrix(), camera.getProjectionMatrix(), near);
    Vector3.UnprojectToRef(loin.set(mx, my, 1), w, h, identite, camera.getViewMatrix(), camera.getProjectionMatrix(), loin);
    loin.subtractToRef(near, dir);
    const yc = ORIGINE.y + 0.8; // la hauteur des fusils : on vise le sol, pas le ciel
    if (dir.y < -1e-3) {
      sol.copyFrom(near).addInPlace(dir.scale((yc - near.y) / dir.y));
      return { x: sol.x, y: yc, z: sol.z };
    }
    return undefined; // le curseur est au-dessus de l'horizon : rien à viser au sol
  }

  // --- La visée et le tir des coureurs -----------------------------------------------------------------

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
    if (meneur()) {
      // Salve de bombes au point visé (le serveur valide la cible et la cadence).
      const p = curseurSol();
      if (p) ctx.send("bombe", { x: p.x, z: p.z });
      e.preventDefault();
      return;
    }
    if (!coureur()) return;
    if (!capture()) void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
    tenu = true;
    e.preventDefault();
  });
  addEventListener("pointerup", (e) => {
    if (e.button === 0) tenu = false;
  });
  canvas.addEventListener("contextmenu", (e) => {
    if (enBataille()) e.preventDefault();
  });

  // Vagues de soldats et mitrailleuses : deux touches, au point visé par le curseur.
  addEventListener("keydown", (e) => {
    if (isTyping() || !meneur() || e.repeat) return;
    const p = e.code === "KeyJ" || e.code === "KeyK" ? curseurSol() : undefined;
    if (!p) return;
    ctx.send(e.code === "KeyJ" ? "vague" : "mitrailleuse", { x: p.x, z: p.z });
  });

  /** Visée des coureurs, en troisième personne : le centre de l'écran (comme le plugin combat). */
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
    // Le meneur ne tire pas : ses clics sont des ordres. Les coureurs visent et tirent.
    if (!bataille || meneur()) {
      tenu = false;
      return;
    }
    if (coureur()) {
      viserEpaule();
      if (tenu) tir.feu = true;
    }
  });

  // --- Les bruits de la bataille -----------------------------------------------------------------------

  ctx.onMessage("tir-pnj", (m: { de: string }) => {
    ctx.emit("son:jouer", { son: "tir", sur: m.de, volume: 0.5 });
  });
  ctx.onMessage("boum", () => {
    ctx.emit("son:jouer", { son: "explosion", volume: 0.9 });
  });
}
