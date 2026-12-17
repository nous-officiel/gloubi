/**
 * La grande bataille, côté client : la vue, les commandes et l'interface.
 *
 * - Touche Y : lancer (ou proposer) une bataille. L'état (phase, chrono, meneur, coureurs,
 *   arrivés) arrive dans le composant `partie` ; mon camp, dans le composant `camp`.
 * - Le meneur (partie.lanceur) voit la bataille du dessus : on demande au plugin camera
 *   (camera:reglage) une caméra haute et presque verticale. Ses ordres partent au curseur :
 *   clic = salve de bombes, J = vague de soldats, K = mitrailleuse (le point visé est
 *   l'intersection du curseur avec le sol, calculée sans scene.pick ; le serveur valide et
 *   limite les cadences).
 * - Les coureurs restent en troisième personne : clic pour capturer la souris, visée au centre
 *   de l'écran (comme le plugin combat, qui reste silencieux ici : le champ est hors du monde,
 *   il ne capture jamais la souris tout seul et ne tire pas). Les armes au fond de la tranchée
 *   se ramassent ; touches 1, 2, 3 pour changer ; chaque tir laisse une traçante et un éclat de
 *   bouche.
 * - L'ambiance : casques Adrian (bleus) et Stahlhelm (gris) sur chaque tête au champ ; les tirs
 *   des soldats et des mitrailleuses laissent des traçantes ; une bombe, c'est un flash, de la
 *   terre qui gicle, un pan de fumée, une onde qui soulève la poussière et un souffle dans la
 *   caméra.
 * - L'interface : un bandeau (phase, chrono, camp, score, arme) ; les annonces passent par le
 *   chat ; les tirs et les explosions font leur bruit.
 */
import { Color3, MeshBuilder, type Mesh, Quaternion, StandardMaterial, TransformNode, Vector3, Matrix } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { ARMES } from "../combat/armes.js";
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
  bandeau.style.cssText = "position:absolute;top:56px;left:50%;transform:translateX(-50%);text-align:center;color:#fff;font:600 15px system-ui;text-shadow:0 1px 3px #000c;pointer-events:none;white-space:pre-line";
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
    const sac = ctx.component("sac").get(ctx.selfId);
    const arme = sac ? ARMES[sac.arme] ?? ARMES[""]! : ARMES[""]!;
    const muni = arme.sansMunitions ? "" : ` · ${sac!.munitions} munitions`;
    montrer(`⚔️ Traverse le no man's land, atteins la tranchée d'en face ! (${camp === "bleus" ? "uniforme français" : "uniforme allemand"})${score}\n${arme.nom}${muni} — clic pour capturer la souris et tirer · 1, 2, 3 : changer d'arme`);
  });

  // --- Lancer --------------------------------------------------------------------------------------

  addEventListener("keydown", (e) => {
    if (isTyping() || e.code !== "KeyY" || e.repeat) return;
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
      const now = performance.now();
      const sac = ctx.component("sac").get(ctx.selfId);
      if (tenu && sac && now >= prochainTir) {
        const arme = ARMES[sac.arme] ?? ARMES[""]!;
        prochainTir = now + Math.max(90, arme.cadence * 1000);
        tir.feu = true;
        tracerLocal(arme);
      }
    }
  });
  let prochainTir = 0;

  // --- Les effets : traçantes, éclats de bouche, explosions ---------------------------------------------

  const scene = ctx.scene;
  const ephemeres: Array<{ meshes: Mesh[]; vie: number; fin: number; maj?: (k: number) => void }> = [];
  const matEclat = new StandardMaterial("ms-éclat", scene);
  matEclat.emissiveColor = new Color3(1, 0.9, 0.5);
  matEclat.disableLighting = true;
  const matFlash = new StandardMaterial("ms-flash", scene);
  matFlash.emissiveColor = new Color3(1, 0.8, 0.3);
  matFlash.disableLighting = true;
  matFlash.alpha = 0.85;

  const laisses = (meshes: Mesh[], vie: number, maj?: (k: number) => void) => {
    for (const m of meshes) m.isPickable = false;
    ephemeres.push({ meshes, vie, fin: performance.now() + vie, maj });
  };

  /** Une traçante, avec son éclat de bouche et son impact. */
  function tracee(de: Vector3, vers: Vector3, touche: boolean) {
    const dir = vers.subtract(de);
    if (dir.lengthSquared() < 0.01) return;
    dir.normalize();
    const bouche = de.add(dir.scale(0.7)).add(new Vector3(dir.z, 0, -dir.x).scale(0.35));
    const ligne = MeshBuilder.CreateLines("ms-trait", { points: [bouche, vers] }, scene);
    ligne.color = new Color3(1, 0.95, 0.55);
    const flash = MeshBuilder.CreateSphere("ms-bouche", { diameter: 0.3, segments: 5 }, scene);
    flash.material = matFlash;
    flash.position.copyFrom(bouche);
    laisses([ligne, flash], 90);
    if (touche) {
      const eclat = MeshBuilder.CreateSphere("ms-impact", { diameter: 0.35, segments: 5 }, scene);
      eclat.material = matEclat;
      eclat.position.copyFrom(vers);
      laisses([eclat], 120);
    }
  }

  /** La traçante du tir d'un coureur : là où va cette balle (le serveur décide du reste). */
  function tracerLocal(arme: (typeof ARMES)[string]) {
    const p = ctx.pose(ctx.selfId);
    if (!p) return;
    const de = camera.target;
    const q: { from: Vector3; to: Vector3; ignore: string[]; hit?: { x: number; y: number; z: number } } = {
      from: de.clone(),
      to: de.add(regard.scale(arme.portee || 5)),
      ignore: sonGroupe(),
    };
    ctx.emit("physics:raycast", q as never);
    const bout = q.hit ?? q.to;
    tracee(new Vector3(p.x, p.y, p.z), new Vector3(bout.x, bout.y, bout.z), !!q.hit);
  }

  /** Une explosion : le flash, la terre qui gicle, la fumée, l'onde de poussière, le souffle. */
  function explosion(x: number, y: number, z: number, r: number) {
    const flash = MeshBuilder.CreateSphere("ms-boum-flash", { diameter: r, segments: 10 }, scene);
    const mat = new StandardMaterial("ms-boum-flash-mat", scene);
    mat.emissiveColor = new Color3(1, 0.75, 0.25);
    mat.disableLighting = true;
    mat.alpha = 0.9;
    flash.material = mat;
    flash.position.set(x, y, z);
    const fumees: Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const f = MeshBuilder.CreateSphere("ms-boum-fumee", { diameter: r * (0.7 + Math.random() * 0.5), segments: 8 }, scene);
      const mf = new StandardMaterial(`ms-boum-fumee-mat${i}`, scene);
      mf.emissiveColor = new Color3(0.22, 0.21, 0.19);
      mf.disableLighting = true;
      mf.alpha = 0.65;
      f.material = mf;
      f.position.set(x + (Math.random() - 0.5) * r, y + 1 + Math.random() * 2, z + (Math.random() - 0.5) * r);
      fumees.push(f);
    }
    const onde = MeshBuilder.CreateTorus("ms-boum-onde", { diameter: r, thickness: r * 0.12, tessellation: 32 }, scene);
    const mo = new StandardMaterial("ms-boum-onde-mat", scene);
    mo.emissiveColor = new Color3(0.45, 0.4, 0.32);
    mo.disableLighting = true;
    mo.alpha = 0.5;
    onde.material = mo;
    onde.position.set(x, ORIGINE.y + 0.1, z);
    const terre: Array<{ m: Mesh; vx: number; vy: number; vz: number }> = [];
    for (let i = 0; i < 7; i++) {
      const t = MeshBuilder.CreateSphere("ms-boum-terre", { diameter: 0.3 + Math.random() * 0.5, segments: 5 }, scene);
      const mt = new StandardMaterial(`ms-boum-terre-mat${i}`, scene);
      mt.emissiveColor = new Color3(0.16, 0.13, 0.09);
      mt.disableLighting = true;
      t.material = mt;
      t.position.set(x, y - 0.5, z);
      const a = Math.random() * Math.PI * 2;
      const v = 4 + Math.random() * 6;
      terre.push({ m: t, vx: Math.sin(a) * v, vy: 7 + Math.random() * 7, vz: Math.cos(a) * v });
    }
    laisses([flash], 320, (k) => {
      const e = r * (0.4 + 1.1 * Math.sqrt(k));
      flash.scaling.set(e / r, (e / r) * 0.9, e / r);
      mat.alpha = 0.9 * (1 - k);
    });
    laisses(fumees, 1900, (k) => {
      fumees.forEach((f, i) => {
        f.position.y += 0.014 + i * 0.002;
        const e = 1 + k * 1.6;
        f.scaling.set(e, e, e);
        (f.material as StandardMaterial).alpha = 0.65 * (1 - k);
      });
    });
    laisses([onde], 420, (k) => {
      const e = r * (0.6 + 1.8 * k);
      onde.scaling.set(e / r, 1, e / r);
      mo.alpha = 0.5 * (1 - k);
    });
    laisses(
      terre.map((t) => t.m),
      800,
      (k) => {
        for (const t of terre) {
          t.vy -= 0.5;
          t.m.position.x += t.vx * 0.016;
          t.m.position.y += t.vy * 0.016;
          t.m.position.z += t.vz * 0.016;
          if (t.m.position.y < ORIGINE.y) t.m.position.y = ORIGINE.y;
          (t.m.material as StandardMaterial).alpha = 1 - k;
        }
      },
    );
    // Le souffle : la caméra tremble d'autant moins qu'on est loin.
    const moi = ctx.pose(ctx.selfId);
    if (moi) {
      const d = Math.hypot(moi.x - x, moi.y - y, moi.z - z);
      souffle = Math.min(1, souffle + Math.max(0, 1 - d / (r * 7)));
    }
  }

  let souffle = 0;
  ctx.onFrame(() => {
    const now = performance.now();
    for (let i = ephemeres.length - 1; i >= 0; i--) {
      const e = ephemeres[i]!;
      e.maj?.(Math.min(1, Math.max(0, 1 - (e.fin - now) / e.vie)));
      if (now >= e.fin) {
        for (const m of e.meshes) {
          m.material?.dispose();
          m.dispose();
        }
        ephemeres.splice(i, 1);
      }
    }
    if (souffle > 0) {
      souffle = Math.max(0, souffle - 0.03);
      camera.target.addInPlaceFromFloats((Math.random() - 0.5) * souffle * 0.5, (Math.random() - 0.5) * souffle * 0.4, (Math.random() - 0.5) * souffle * 0.5);
    }
  });

  ctx.onMessage<{ de: string; x: number; y: number; z: number; hx: number; hy: number; hz: number; touche: boolean }>("tir-pnj", (m) => {
    const p = ctx.pose(m.de);
    if (p) tracee(new Vector3(p.x, p.y, p.z), new Vector3(m.hx, m.hy, m.hz), m.touche);
    ctx.emit("son:jouer", { son: "tir", sur: m.de, volume: 0.5 });
  });
  ctx.onMessage<{ x: number; y: number; z: number; r: number }>("boum", (m) => {
    ctx.emit("son:jouer", { son: "explosion", volume: 0.9 });
    explosion(m.x, m.y, m.z, m.r);
  });

  // --- Les casques : Adrian pour les Bleus, Stahlhelm pour les Gris -------------------------------------

  const matAdrian = new StandardMaterial("ms-adrian", scene);
  matAdrian.diffuseColor = new Color3(0.25, 0.3, 0.34);
  matAdrian.specularColor = new Color3(0.1, 0.1, 0.1);
  const matStahlhelm = new StandardMaterial("ms-stahlhelm", scene);
  matStahlhelm.diffuseColor = new Color3(0.28, 0.29, 0.24);
  matStahlhelm.specularColor = new Color3(0.1, 0.1, 0.1);

  /** Un casque complet, orienté comme la tête qui le porte (le nœud suit ensuite la pose). */
  function creerCasque(camp: string): TransformNode {
    const noeud = new TransformNode(`ms-casque-${camp}-${casques.size}`, scene);
    noeud.rotationQuaternion = new Quaternion();
    const calotte = MeshBuilder.CreateSphere("ms-calotte", { diameter: 0.72, segments: 10 }, scene);
    calotte.material = camp === "bleus" ? matAdrian : matStahlhelm;
    calotte.scaling.set(1, 0.82, 1.12);
    calotte.position.y = 0.12;
    const bord = MeshBuilder.CreateTorus("ms-bord", { diameter: 0.76, thickness: 0.07, tessellation: 20 }, scene);
    bord.material = calotte.material;
    bord.scaling.set(1.05, 1, 1.18);
    bord.position.y = -0.05;
    calotte.parent = noeud;
    bord.parent = noeud;
    if (camp === "bleus") {
      // La crête de l'Adrian.
      const crete = MeshBuilder.CreateBox("ms-crete", { width: 0.07, height: 0.14, depth: 0.5 }, scene);
      crete.material = matAdrian;
      crete.position.y = 0.34;
      crete.parent = noeud;
    }
    return noeud;
  }

  const casques = new Map<string, TransformNode>();
  const poseCasque = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  ctx.onFrame(() => {
    for (const [id, camp] of ctx.component("camp").entries()) {
      const p = ctx.pose(id, poseCasque);
      if (!p) continue;
      let n = casques.get(id);
      if (!n) {
        n = creerCasque(camp.nom);
        casques.set(id, n);
      }
      n.position.set(p.x, p.y + 0.28, p.z);
      n.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw).normalize();
    }
    for (const [id, n] of casques) {
      if (!ctx.component("camp").get(id)) {
        n.dispose(false, true);
        casques.delete(id);
      }
    }
  });
}
