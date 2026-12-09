/**
 * Combat, côté client : viser et tirer à la souris, le HUD (vie, arme, munitions), les traçantes,
 * les armes en main, le fil des morts.
 *
 * Hors de la zone sûre, un clic capture la souris (Échap la rend) : la souris tourne la caméra,
 * le clic tire, 1 2 3 4 changent d'arme (molette : zoom). On vise au centre de l'écran : la caméra
 * regarde à travers la tête, le serveur tire depuis la tête dans la même direction.
 */
import {
  type ArcRotateCameraPointersInput,
  type AssetContainer,
  Color3,
  type InstantiatedEntries,
  LoadAssetContainerAsync,
  type LinesMesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import type {} from "../son/types.js";
import { ARMES, ATOURS, ORDRE, RARETES, ZONE_SURE_Y } from "./armes.js";
import "./types.js";

const modeles = import.meta.glob("./assets/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const url = (nom: string) => modeles[`./assets/${nom}.glb`];

const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

/** Taille des armes en main (le modèle est long de ~1,6 à 1,9 m), et bascule (rad, autour de x) des modèles debout. */
const EN_MAIN: Record<string, number> = { pistolet: 0.32, mitraillette: 0.34, arbalete: 0.42, baguette: 0.75, violon: 1.5 };
const BASCULE: Record<string, number> = { baguette: Math.PI / 2, violon: Math.PI / 2 };

export default function setup(ctx: ClientContext) {
  const { scene, camera, canvas } = ctx;
  for (const nom of ["pistolet", "mitraillette", "arbalete", "soin", "munitions", "baguette", "violon"]) {
    const u = url(nom);
    if (u) ctx.emit("render:modele", { nom, url: u });
  }

  // --- HUD ----------------------------------------------------------------------------------------
  const hud = document.createElement("div");
  hud.style.cssText = "position:absolute;left:50%;bottom:52px;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;font:600 14px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000";
  const barre = document.createElement("div");
  barre.style.cssText = "width:260px;height:14px;border-radius:7px;background:#0008;overflow:hidden;border:1px solid #fff4";
  const rempli = document.createElement("div");
  rempli.style.cssText = "height:100%;width:100%;background:linear-gradient(90deg,#ff4d4d,#ffb347 40%,#6dff8a);transition:width .2s";
  barre.appendChild(rempli);
  const ligne = document.createElement("div");
  const emplacements = document.createElement("div");
  emplacements.style.cssText = "display:flex;gap:6px;font-size:12px";
  hud.append(emplacements, ligne, barre);
  const viseur = document.createElement("div");
  viseur.style.cssText = "position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;display:none;" +
    "background:radial-gradient(circle,#fff 0 1.5px,transparent 2px),linear-gradient(#fff,#fff) center/2px 6px no-repeat;border:2px solid #fffa;border-radius:50%;box-shadow:0 0 3px #000";
  const rouge = document.createElement("div");
  rouge.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .35s;box-shadow:inset 0 0 160px 40px #d00";
  const fil = document.createElement("div");
  fil.style.cssText = "position:absolute;right:14px;top:14px;display:flex;flex-direction:column;align-items:flex-end;gap:4px;font:500 13px system-ui,sans-serif;color:#fff";
  const grand = document.createElement("div");
  grand.style.cssText = "position:absolute;top:38%;left:50%;transform:translateX(-50%);font:700 34px system-ui,sans-serif;color:#fff;text-shadow:0 2px 10px #000;opacity:0;transition:opacity .5s;text-align:center";
  const aide = document.createElement("div");
  aide.style.cssText = "position:absolute;left:50%;bottom:122px;transform:translateX(-50%);font:500 13px system-ui,sans-serif;color:#fffc;text-shadow:0 1px 3px #000;display:none";
  ctx.ui.append(rouge, viseur, hud, fil, grand, aide);

  let grandFin = 0;
  const annonce = (texte: string, sous = "") => {
    grand.textContent = texte;
    if (sous) {
      const s = document.createElement("div");
      s.style.cssText = "font-size:16px;font-weight:400";
      s.textContent = sous;
      grand.appendChild(s);
    }
    grand.style.opacity = "1";
    grandFin = performance.now() + 3000;
  };
  const filAjoute = (texte: string) => {
    const l = document.createElement("div");
    l.style.cssText = "background:#0007;padding:3px 8px;border-radius:4px";
    l.textContent = texte;
    fil.prepend(l);
    while (fil.children.length > 5) fil.lastChild!.remove();
    setTimeout(() => l.remove(), 8000);
  };

  // --- Visée et tir -------------------------------------------------------------------------------
  const tir = ctx.input("tir");
  let tenu = false;
  let prochain = 0;
  const capture = () => document.pointerLockElement === canvas;
  const exterieur = () => {
    const p = ctx.selfId ? ctx.pose(ctx.selfId) : undefined;
    return !!p && p.y < ZONE_SURE_Y;
  };
  const pointeurs = () => camera.inputs.attached.pointers as ArcRotateCameraPointersInput | undefined;
  let sensibilite: [number, number] | undefined;
  document.addEventListener("pointerlockchange", () => {
    const p = pointeurs();
    if (capture()) {
      // La souris tourne la caméra nous-mêmes : on coupe la rotation au glisser de la caméra.
      if (p && !sensibilite) {
        sensibilite = [p.angularSensibilityX, p.angularSensibilityY];
        p.angularSensibilityX = p.angularSensibilityY = Number.POSITIVE_INFINITY;
      }
    } else {
      if (p && sensibilite) [p.angularSensibilityX, p.angularSensibilityY] = sensibilite;
      sensibilite = undefined;
      tenu = false;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!capture()) return;
    camera.alpha -= e.movementX * 0.0025;
    camera.beta = Math.min(Math.PI * 0.92, Math.max(0.15, camera.beta - e.movementY * 0.0025));
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || isTyping()) return;
    if (!capture()) {
      if (exterieur()) void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      return;
    }
    tenu = true;
    tirer();
  });
  window.addEventListener("pointerup", (e) => {
    if (e.button === 0) tenu = false;
  });

  const direction = new Vector3();
  const visee = () => camera.target.subtractToRef(camera.position, direction).normalize();

  /** Tir local : son et traçante tout de suite (le serveur décide de ce qui est touché). */
  function tirer() {
    const sac = ctx.component("sac").get(ctx.selfId);
    if (!sac || !exterieur()) return;
    const arme = ARMES[sac.arme] ?? ARMES[""]!;
    const now = performance.now() / 1000;
    if (now < prochain) return;
    if (!arme.sansMunitions && sac.munitions <= 0) {
      prochain = now + 0.4;
      ctx.emit("son:jouer", { son: [0.6, 0, 1800, 0, 0.01, 0.02, 0, 1, 0, 0, 0, 0, 0, 0.3], volume: 0.6 });
      return;
    }
    prochain = now + arme.cadence;
    visee();
    if (arme.onde) {
      // Pas de rayon : le serveur répond par une onde (message « onde »).
      tir.dx = direction.x;
      tir.dy = direction.y;
      tir.dz = direction.z;
      tir.feu = true;
      return;
    }
    tir.dx = direction.x;
    tir.dy = direction.y;
    tir.dz = direction.z;
    tir.feu = true;
    const p = ctx.pose(ctx.selfId);
    if (!p) return;
    const ignore = [ctx.selfId];
    for (const [pid, part] of ctx.component("peepPart").entries()) if (part.owner === ctx.selfId) ignore.push(pid);
    const fin = { x: p.x + direction.x * arme.portee, y: p.y + direction.y * arme.portee, z: p.z + direction.z * arme.portee };
    const q: { from: Vector3Like; to: Vector3Like; ignore: string[]; hit?: Vector3Like & { id: string } } = { from: { x: p.x, y: p.y, z: p.z }, to: fin, ignore };
    ctx.emit("physics:raycast", q as never);
    trace(ctx.selfId, sac.arme, q.hit ?? fin, !!q.hit);
  }
  ctx.onFrame(() => {
    // Tir continu (mitraillette), visée tenue à jour.
    const sac = ctx.component("sac").get(ctx.selfId);
    if (tenu && capture() && sac && ARMES[sac.arme]?.auto) tirer();
    if (capture()) {
      visee();
      tir.dx = direction.x;
      tir.dy = direction.y;
      tir.dz = direction.z;
    }
  });

  window.addEventListener("keydown", (e) => {
    if (isTyping()) return;
    const n = Number(e.key);
    if (!(n >= 1 && n <= ORDRE.length)) return;
    const arme = ORDRE[n - 1]!;
    const sac = ctx.component("sac").get(ctx.selfId);
    if (!sac || (arme !== "" && !sac.armes.split(",").includes(arme))) return;
    ctx.send("choisir", { arme });
    ctx.emit("son:jouer", { son: [0.5, 0, 600, 0, 0.01, 0.03, 0, 1, 0, 0, 0, 0, 0, 0.2], volume: 0.5 });
  });

  // --- Traçantes ----------------------------------------------------------------------------------
  const traits: Array<{ ligne: LinesMesh; fin: number }> = [];
  const impact = MeshBuilder.CreateSphere("combat-impact", { diameter: 0.35, segments: 6 }, scene);
  const impactMat = new StandardMaterial("combat-impact-mat", scene);
  impactMat.emissiveColor = new Color3(1, 0.85, 0.4);
  impactMat.disableLighting = true;
  impact.material = impactMat;
  impact.isVisible = false;
  impact.isPickable = false;
  const eclats: Array<{ m: ReturnType<typeof impact.createInstance>; fin: number }> = [];
  type Vector3Like = { x: number; y: number; z: number };

  function trace(de: string, arme: string, bout: Vector3Like, touche: boolean) {
    const p = ctx.pose(de);
    if (!p) return;
    const a = new Vector3(p.x, p.y, p.z);
    const b = new Vector3(bout.x, bout.y, bout.z);
    // La traçante part un peu devant la tête, du côté de l'arme.
    const dir = b.subtract(a);
    if (dir.lengthSquared() < 0.01) return;
    dir.normalize();
    a.addInPlace(dir.scale(0.7)).addInPlace(new Vector3(dir.z, 0, -dir.x).scale(0.35));
    armes.get(de)?.vise(dir);
    if (arme !== "" && (ARMES[arme]?.portee ?? 0) > 5) {
      const ligne = MeshBuilder.CreateLines("combat-trait", { points: [a, b] }, scene);
      ligne.color = arme === "arbalete" ? new Color3(1, 0.7, 0.3) : arme === "baguette" ? new Color3(1, 0.75, 0.1) : new Color3(1, 0.95, 0.6);
      ligne.isPickable = false;
      traits.push({ ligne, fin: performance.now() + (arme === "arbalete" ? 220 : 70) });
    }
    if (touche) {
      const m = impact.createInstance("combat-eclat");
      m.position.copyFrom(b);
      eclats.push({ m, fin: performance.now() + 120 });
    }
    const son = ARMES[arme]?.son ?? "choc";
    ctx.emit("son:jouer", { son, sur: de, volume: de === ctx.selfId ? 0.7 : 1 });
  }

  ctx.onMessage<{ de: string; arme: string; x: number; y: number; z: number; hx: number; hy: number; hz: number; touche: number }>("tir", (m) => {
    if (m.de === ctx.selfId) return; // déjà tracé en local
    trace(m.de, m.arme, { x: m.hx, y: m.hy, z: m.hz }, m.touche > 0);
  });

  // Explosions (Baguette du Maestro) et ondes (Diapason Brisé) : une sphère qui gonfle et s'efface.
  const bulles: Array<{ m: ReturnType<typeof MeshBuilder.CreateSphere>; debut: number; duree: number; r: number; aplatie: boolean }> = [];
  const bulle = (x: number, y: number, z: number, r: number, couleur: Color3, duree: number, aplatie = false) => {
    const m = MeshBuilder.CreateSphere("combat-bulle", { diameter: 2, segments: 12 }, scene);
    const mat = new StandardMaterial("combat-bulle-mat", scene);
    mat.emissiveColor = couleur;
    mat.disableLighting = true;
    mat.alpha = 0.55;
    m.material = mat;
    m.isPickable = false;
    m.position.set(x, y, z);
    bulles.push({ m, debut: performance.now(), duree, r, aplatie });
  };
  ctx.onMessage<{ x: number; y: number; z: number; r: number }>("explosion", ({ x, y, z, r }) => {
    bulle(x, y, z, r, new Color3(1, 0.7, 0.15), 380);
    ctx.emit("son:jouer", { son: [1.4, 0.1, 90, 0.01, 0.1, 0.5, 4, 1.5, 0, 0, 0, 0, 0, 1.2, 0, 0.4, 0, 0.5, 0.1], volume: 0.8 });
  });
  ctx.onMessage<{ de: string; x: number; y: number; z: number; r: number }>("onde", ({ de, x, y, z, r }) => {
    bulle(x, y, z, r, new Color3(0.6, 0.85, 1), 700, true);
    ctx.emit("son:jouer", { son: ARMES.diapason!.son, sur: de, volume: 1 });
  });
  ctx.onFrame(() => {
    const now = performance.now();
    for (let i = bulles.length - 1; i >= 0; i--) {
      const b = bulles[i]!;
      const k = (now - b.debut) / b.duree;
      if (k >= 1) {
        b.m.material?.dispose();
        b.m.dispose();
        bulles.splice(i, 1);
        continue;
      }
      const e = b.r * (0.3 + 0.7 * Math.sqrt(k));
      b.m.scaling.set(e, b.aplatie ? 0.25 * e : e, e);
      (b.m.material as StandardMaterial).alpha = 0.55 * (1 - k);
    }
  });

  // --- Ce qui arrive au joueur ------------------------------------------------------------------
  ctx.onMessage<{ montant: number; cause: string }>("aie", ({ montant }) => {
    rouge.style.transition = "none";
    rouge.style.opacity = String(Math.min(0.9, 0.25 + montant / 60));
    requestAnimationFrame(() => {
      rouge.style.transition = "opacity .6s";
      rouge.style.opacity = "0";
    });
    ctx.emit("son:jouer", { son: [1, 0.1, 180, 0, 0.02, 0.12, 2, 1, -6, 0, 0, 0, 0, 0.6], volume: 0.8 });
  });
  ctx.onMessage<{ montant: number; mort: boolean }>("touche", ({ mort }) => {
    viseur.style.borderColor = mort ? "#ff4d4d" : "#ffe66d";
    setTimeout(() => (viseur.style.borderColor = "#fffa"), 150);
    ctx.emit("son:jouer", { son: mort ? "bonus" : [0.4, 0, 1200, 0, 0.01, 0.03, 0, 1, 0, 0, 0, 0, 0, 0], volume: 0.6 });
  });
  ctx.onMessage<{ sorte: string }>("ramasse", ({ sorte }) => {
    ctx.emit("son:jouer", { son: sorte === "soin" ? "bonus" : "piece", volume: 0.7 });
    aide.textContent = `+ ${ARMES[sorte]?.nom ?? ATOURS[sorte]?.nom ?? (sorte === "soin" ? "Soin" : sorte === "munitions" ? "Munitions" : sorte)}`;
    aide.style.display = "block";
    setTimeout(() => (aide.style.display = "none"), 1500);
  });
  ctx.onMessage("vide", () => ctx.emit("son:jouer", { son: [0.6, 0, 1800, 0, 0.01, 0.02, 0, 1, 0, 0, 0, 0, 0, 0.3], volume: 0.6 }));
  ctx.onMessage<{ par: string; cause: string }>("toi", ({ par, cause }) => {
    if (capture()) void document.exitPointerLock();
    annonce("Tu es mort·e", par ? `par ${par}` : cause === "noyade" ? "noyé·e" : cause === "chute" ? "la chute était trop haute" : "");
  });
  ctx.onMessage<{ qui: string; par: string; cause: string; arme: string }>("mort", ({ qui, par, cause, arme }) => {
    if (par) filAjoute(`${par} ✦ ${qui}${arme ? ` (${arme})` : ""}`);
    else filAjoute(cause === "noyade" ? `${qui} s'est noyé·e` : cause === "chute" ? `${qui} s'est écrasé·e` : `${qui} est mort·e`);
  });

  // --- Les armes en main ----------------------------------------------------------------------------
  const conteneurs = new Map<string, Promise<AssetContainer | undefined>>();
  const charge = (nom: string) => {
    let c = conteneurs.get(nom);
    if (!c) {
      const u = url(nom);
      c = u ? LoadAssetContainerAsync(u, scene).catch(() => undefined) : Promise.resolve(undefined);
      conteneurs.set(nom, c);
    }
    return c;
  };
  interface EnMain {
    nom: string;
    racine: TransformNode;
    copie?: InstantiatedEntries;
    dir: Vector3;
    vers: Vector3;
    vise: (d: Vector3) => void;
    jusqua: number;
    avant: Vector3;
  }
  const armes = new Map<string, EnMain>();
  const lacher = (id: string) => {
    const a = armes.get(id);
    if (!a) return;
    a.copie?.dispose();
    a.racine.dispose();
    armes.delete(id);
  };
  ctx.component("sac").onRemove((_s, id) => lacher(id));
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const q = new Quaternion();

  let dernierPv = -1;
  ctx.onFrame((dt) => {
    // Armes en main : orientées comme la visée (le joueur local), sinon comme le dernier tir,
    // sinon dans le sens de la marche.
    for (const [id, sac] of ctx.component("sac").entries()) {
      const nom = sac.arme in EN_MAIN ? sac.arme : "";
      let a = armes.get(id);
      if (a && a.nom !== nom) {
        lacher(id);
        a = undefined;
      }
      if (!nom) continue;
      const p = ctx.pose(id, pose);
      if (!p) continue;
      if (!a) {
        const racine = new TransformNode(`combat-main-${id}`, scene);
        racine.rotationQuaternion = new Quaternion();
        racine.scaling.setAll(EN_MAIN[nom]!);
        // Modèles debout (baguette, violon) : couchés dans l'axe de la visée.
        const bascule = new TransformNode(`combat-main-bascule-${id}`, scene);
        bascule.parent = racine;
        bascule.rotation.x = BASCULE[nom] ?? 0;
        const neuf: EnMain = {
          nom,
          racine,
          dir: new Vector3(0, 0, 1),
          vers: new Vector3(0, 0, 1),
          jusqua: 0,
          avant: new Vector3(p.x, p.y, p.z),
          vise(d) {
            this.vers.copyFrom(d);
            this.jusqua = performance.now() + 2000;
          },
        };
        armes.set(id, neuf);
        a = neuf;
        void charge(nom).then((ct) => {
          if (!ct || armes.get(id) !== neuf) return;
          neuf.copie = ct.instantiateModelsToScene((n) => `${n}-main-${id}`, false, { doNotInstantiate: false });
          for (const n of neuf.copie.rootNodes) n.parent = bascule;
        });
      }
      if (id === ctx.selfId) {
        a.vers.copyFrom(visee());
      } else if (performance.now() > a.jusqua) {
        const vx = p.x - a.avant.x;
        const vz = p.z - a.avant.z;
        if (vx * vx + vz * vz > 0.0004) a.vers.set(vx, 0, vz).normalize();
      }
      a.avant.set(p.x, p.y, p.z);
      Vector3.LerpToRef(a.dir, a.vers, Math.min(1, dt / 80), a.dir);
      if (a.dir.lengthSquared() < 1e-4) a.dir.set(0, 0, 1);
      a.dir.normalize();
      // À droite de la tête, un peu devant, canon dans la visée.
      const droite = new Vector3(a.dir.z, 0, -a.dir.x).normalize();
      a.racine.position.set(p.x + droite.x * 0.6 + a.dir.x * 0.35, p.y - 0.15 + a.dir.y * 0.35, p.z + droite.z * 0.6 + a.dir.z * 0.35);
      Quaternion.FromLookDirectionLHToRef(a.dir, Vector3.Up(), q);
      a.racine.rotationQuaternion!.copyFrom(q);
    }

    // Traçantes et éclats qui s'effacent.
    const now = performance.now();
    for (let i = traits.length - 1; i >= 0; i--) {
      if (traits[i]!.fin < now) {
        traits[i]!.ligne.dispose();
        traits.splice(i, 1);
      }
    }
    for (let i = eclats.length - 1; i >= 0; i--) {
      if (eclats[i]!.fin < now) {
        eclats[i]!.m.dispose();
        eclats.splice(i, 1);
      }
    }
    if (grandFin && now > grandFin) {
      grand.style.opacity = "0";
      grandFin = 0;
    }

    // HUD.
    const sac = ctx.component("sac").get(ctx.selfId);
    const vie = ctx.component("vie").get(ctx.selfId);
    const dehors = exterieur();
    hud.style.display = dehors && sac && vie ? "flex" : "none";
    viseur.style.display = capture() ? "block" : "none";
    if (capture() && !dehors) void document.exitPointerLock();
    if (!sac || !vie) return;
    if (vie.pv !== dernierPv) {
      rempli.style.width = `${(100 * vie.pv) / (vie.max || 100)}%`;
      dernierPv = vie.pv;
    }
    const arme = ARMES[sac.arme] ?? ARMES[""]!;
    const atours = sac.atours ? sac.atours.split(",").map((a) => ATOURS[a]?.nom ?? a) : [];
    ligne.textContent = `${vie.pv} pv · ${arme.nom}${arme.sansMunitions ? "" : ` · ${sac.munitions} munitions`}${atours.length ? ` · ${atours.join(", ")}` : ""}`;
    const possede = new Set(sac.armes ? sac.armes.split(",") : []);
    const cle = ORDRE.map((n) => `${n}:${possede.has(n) || n === ""}:${n === sac.arme}`).join("|");
    if (emplacements.dataset.cle !== cle) {
      emplacements.dataset.cle = cle;
      emplacements.replaceChildren(
        ...ORDRE.flatMap((n, i) => {
          const a = possede.has(n) || n === "";
          const unique = ARMES[n]!.rarete === "unique";
          if (unique && !a) return []; // un objet unique ne se montre que si on l'a
          const s = document.createElement("span");
          s.textContent = `${i + 1} ${ARMES[n]!.nom}`;
          s.style.cssText = `padding:2px 7px;border-radius:4px;background:${n === sac.arme ? "#ffffffd0;color:#222" : "#0007"};opacity:${a ? 1 : 0.35}${unique ? `;border:1px solid ${RARETES.unique.couleur}` : ""}`;
          return [s];
        }),
      );
    }
    if (!capture() && dehors && aide.style.display === "none") {
      aide.textContent = "Clic : viser et tirer · Échap : libérer la souris";
      aide.style.display = "block";
      setTimeout(() => (aide.style.display = "none"), 2500);
    }
  });
}
