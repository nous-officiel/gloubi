/**
 * La lune qu'on abat, côté client : on cache celle du ciel (`ciel:astres`) et on dessine la nôtre
 * au même endroit, qui se fissure à chaque coup, tremble, rougit, puis tombe derrière l'horizon
 * dans une traînée de feu et un grand éclair. Le jour se lève ensuite (le serveur avance le ciel).
 */
import {
  Color3,
  Color4,
  DynamicTexture,
  MeshBuilder,
  ParticleSystem,
  StandardMaterial,
  Vector3,
  type GlowLayer,
} from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ciel/client.js";
import type {} from "../son/types.js";
import { CHUTE_S } from "./regles.js";
import "./types.js";

const DISTANCE = 780; // comme le ciel : « à l'infini », autour de la caméra
const TAILLE = 52; // un peu plus grande que celle du ciel (30) : une cible
const TEX = 256;

/** Petite tache ronde et floue (étincelles, feu). */
function tache(ctx: ClientContext, nom: string) {
  const t = new DynamicTexture(nom, { width: 64, height: 64 }, ctx.scene, false);
  const g = t.getContext() as CanvasRenderingContext2D;
  const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  d.addColorStop(0, "rgba(255,255,255,1)");
  d.addColorStop(0.4, "rgba(255,255,255,0.5)");
  d.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = d;
  g.fillRect(0, 0, 64, 64);
  t.hasAlpha = true;
  t.update();
  return t;
}

export default function setup(ctx: ClientContext) {
  const { scene, camera } = ctx;

  // --- La lune, sa texture (cratères, puis fissures). -----------------------------------------
  const tex = new DynamicTexture("lune-tex", { width: TEX, height: TEX / 2 }, scene, true);
  const g = tex.getContext() as CanvasRenderingContext2D;
  let graine = 7;
  const hasard = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
  /** Les fissures déjà faites (pour tout repeindre avec une autre teinte). */
  const fissures: { force: number; points: number[] }[] = [];
  /** Teinte (0 = pâle, 1 = rouge braise) et éclat (la nuit : 1). */
  let rougeur = 0;
  let eclat = 1;
  function peindre() {
    graine = 7;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = "#dfe6ff";
    g.fillRect(0, 0, TEX, TEX / 2);
    for (let i = 0; i < 26; i++) {
      const x = hasard() * TEX;
      const y = 12 + hasard() * (TEX / 2 - 24);
      const r = 3 + hasard() ** 2 * 14;
      g.fillStyle = `rgba(120,135,190,${0.3 + hasard() * 0.3})`;
      g.beginPath();
      g.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.lineCap = "round";
    for (const f of fissures) {
      g.strokeStyle = f.force > 0.5 ? "#ff4a12" : "#23264a";
      g.lineWidth = 3 + f.force * 4;
      g.beginPath();
      g.moveTo(f.points[0]!, f.points[1]!);
      for (let i = 2; i < f.points.length; i += 2) g.lineTo(f.points[i]!, f.points[i + 1]!);
      g.stroke();
    }
    // La teinte multiplie : elle rougit et assombrit, elle n'éclaircit pas.
    g.globalCompositeOperation = "multiply";
    const v = Math.round(255 * eclat);
    g.fillStyle = `rgb(${v},${Math.round(v * (1 - 0.6 * rougeur))},${Math.round(v * (1 - 0.8 * rougeur))})`;
    g.fillRect(0, 0, TEX, TEX / 2);
    g.globalCompositeOperation = "source-over";
    tex.update();
  }
  /** Des fissures de plus (elles partent d'un point au hasard et zigzaguent). */
  function fissurer(force: number) {
    for (let b = 0; b < 4; b++) {
      let x = Math.random() * TEX;
      let y = 20 + Math.random() * (TEX / 2 - 40);
      let a = Math.random() * Math.PI * 2;
      const points = [x, y];
      for (let s = 0; s < 6; s++) {
        a += (Math.random() - 0.5) * 1.4;
        x += Math.cos(a) * 14;
        y += Math.sin(a) * 9;
        points.push(x, y);
      }
      fissures.push({ force, points });
    }
  }
  peindre();

  const lune = MeshBuilder.CreateSphere("lune-astre", { diameter: TAILLE, segments: 24 }, scene);
  const mat = new StandardMaterial("lune-mat", scene);
  mat.disableLighting = true;
  mat.emissiveTexture = tex; // la couleur est dans la texture (voir `peindre`)
  mat.emissiveColor = Color3.Black();
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.fogEnabled = false;
  lune.material = mat;
  lune.isPickable = false;
  lune.applyFog = false;
  lune.isVisible = false;
  (scene.getGlowLayerByName("ciel-halo") as GlowLayer | null)?.addExcludedMesh(lune);

  // L'éclair de l'impact : une boule qui gonfle et s'efface.
  const eclair = MeshBuilder.CreateSphere("lune-eclair", { diameter: 1, segments: 16 }, scene);
  const eclairMat = new StandardMaterial("lune-eclair-mat", scene);
  eclairMat.disableLighting = true;
  eclairMat.emissiveColor = new Color3(1, 0.75, 0.45);
  eclairMat.fogEnabled = false;
  eclairMat.backFaceCulling = false;
  eclair.material = eclairMat;
  eclair.isPickable = false;
  eclair.applyFog = false;
  eclair.isVisible = false;

  // Feu de la chute, et étincelles des coups.
  const feu = new ParticleSystem("lune-feu", 700, scene);
  feu.particleTexture = tache(ctx, "lune-feu-tex");
  feu.emitter = new Vector3();
  feu.minEmitBox = new Vector3(-10, -10, -10);
  feu.maxEmitBox = new Vector3(10, 10, 10);
  feu.minSize = 8;
  feu.maxSize = 22;
  feu.minLifeTime = 0.6;
  feu.maxLifeTime = 1.6;
  feu.emitRate = 0;
  feu.blendMode = ParticleSystem.BLENDMODE_ADD;
  feu.gravity = Vector3.Zero();
  feu.minEmitPower = 0;
  feu.maxEmitPower = 3;
  feu.addColorGradient(0, new Color4(1, 0.9, 0.6, 1));
  feu.addColorGradient(0.4, new Color4(1, 0.45, 0.1, 0.9));
  feu.addColorGradient(1, new Color4(0.3, 0.05, 0.05, 0));
  feu.start();
  const etincelles = new ParticleSystem("lune-etincelles", 200, scene);
  etincelles.particleTexture = feu.particleTexture;
  etincelles.emitter = new Vector3();
  etincelles.minEmitBox = new Vector3(-6, -6, -6);
  etincelles.maxEmitBox = new Vector3(6, 6, 6);
  etincelles.minSize = 1.5;
  etincelles.maxSize = 4;
  etincelles.minLifeTime = 0.3;
  etincelles.maxLifeTime = 0.8;
  etincelles.emitRate = 0;
  etincelles.manualEmitCount = 0;
  etincelles.blendMode = ParticleSystem.BLENDMODE_ADD;
  etincelles.gravity = Vector3.Zero();
  etincelles.direction1 = new Vector3(-12, -12, -12);
  etincelles.direction2 = new Vector3(12, 12, 12);
  etincelles.addColorGradient(0, new Color4(1, 1, 0.8, 1));
  etincelles.addColorGradient(1, new Color4(1, 0.4, 0.1, 0));
  etincelles.start();
  for (const s of [feu, etincelles]) s.renderingGroupId = 0;

  // --- Interface : la barre de vie de la lune, les annonces, le flash. -------------------------
  const ui = ctx.ui;
  const annonce = document.createElement("div");
  annonce.style.cssText =
    "position:absolute;left:50%;top:17%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;font:700 16px system-ui,sans-serif;color:#eef2ff;text-shadow:0 1px 4px #000;pointer-events:none;opacity:0;transition:opacity .4s;text-align:center";
  const texte = document.createElement("div");
  const barre = document.createElement("div");
  barre.style.cssText = "width:240px;height:10px;border-radius:5px;background:#0009;border:1px solid #c9d4ff66;overflow:hidden";
  const rempli = document.createElement("div");
  rempli.style.cssText = "height:100%;width:100%;background:linear-gradient(90deg,#ff6a3d,#dfe6ff);transition:width .2s";
  barre.append(rempli);
  annonce.append(texte, barre);
  const flash = document.createElement("div");
  flash.style.cssText = "position:absolute;inset:0;pointer-events:none;background:#fff3dc;opacity:0;transition:opacity 1.8s ease-out";
  ui.append(flash, annonce);
  let efface: ReturnType<typeof setTimeout> | undefined;
  function annoncer(t: string, pv: number | null, ms = 4000) {
    texte.textContent = t;
    barre.style.display = pv === null ? "none" : "block";
    if (pv !== null) rempli.style.width = `${Math.round(pv * 100)}%`;
    annonce.style.opacity = "1";
    clearTimeout(efface);
    efface = setTimeout(() => (annonce.style.opacity = "0"), ms);
  }

  // --- État. --------------------------------------------------------------------------------
  const lunes = ctx.component("lune");
  const etat = () => {
    for (const [, l] of lunes.entries()) return l;
    return undefined;
  };
  const dir = new Vector3(); // direction de la lune dans le monde (du ciel)
  let visibleAuCiel = false;
  let nuit = 0;
  let tremble = 0;
  let chute = -1; // secondes depuis la chute, ou -1
  let eclairT = -1;
  const depart = new Vector3();
  const arrivee = new Vector3();
  const haut = new Vector3();

  // Le ciel nous dit où est la lune ; on la dessine nous-mêmes.
  ctx.on("ciel:astres", (a) => {
    dir.copyFrom(a.lune);
    visibleAuCiel = a.luneVisible;
    nuit = a.nuit;
    a.luneVisible = false;
  });

  // Une lune déjà abîmée quand on arrive : quelques fissures.
  lunes.onAdd((l) => {
    const f = 1 - l.pv / Math.max(1, l.max);
    for (let i = 0; i < Math.round(f * 12); i++) fissurer(i / 12);
    rougeur = f;
    peindre();
  });

  ctx.onMessage<{ par: string; pv: number; max: number }>("touchee", (m) => {
    const f = 1 - m.pv / Math.max(1, m.max);
    tremble = 0.35;
    fissurer(f);
    rougeur = f;
    peindre();
    etincelles.manualEmitCount = 40;
    annoncer(`🌙 ${m.par} tire sur la lune !`, m.pv / Math.max(1, m.max));
    ctx.emit("son:jouer", { son: "choc", volume: 0.45, hauteur: 0.6 });
  });
  ctx.onMessage("touche", () => ctx.emit("son:jouer", { son: "piece", volume: 0.5 }));

  ctx.onMessage<{ par: string }>("chute", (m) => {
    chute = 0;
    depart.copyFrom(dir);
    // Elle tombe vers l'horizon, du côté où elle était, et un peu en dessous.
    haut.copyFrom(camera.upVector).normalize();
    arrivee.copyFrom(dir).subtractInPlace(haut.scale(Vector3.Dot(dir, haut)));
    if (arrivee.lengthSquared() < 1e-4) arrivee.set(1, 0, 0).subtractInPlace(haut.scale(haut.x));
    arrivee.normalize().subtractInPlace(haut.scale(0.12)).normalize();
    annoncer(`💥 ${m.par} a abattu la lune ! Le jour se lève…`, null, 7000);
    ctx.emit("son:jouer", { son: "explosion", volume: 0.7, hauteur: 0.5 });
  });

  ctx.onMessage("revient", () => {
    fissures.length = 0;
    rougeur = 0;
    peindre();
    annoncer("🌙 Une nouvelle lune se lève.", 1, 4000);
  });

  const pos = new Vector3();
  ctx.onFrame((dtMs) => {
    const dt = dtMs / 1000;
    const l = etat();
    tremble = Math.max(0, tremble - dt);

    if (chute >= 0) {
      chute += dt;
      const t = Math.min(1, chute / CHUTE_S);
      const k = t * t; // elle accélère
      Vector3.LerpToRef(depart, arrivee, k, pos);
      pos.normalize().scaleInPlace(DISTANCE - 40 * k);
      lune.position.copyFrom(camera.position).addInPlace(pos);
      lune.scaling.setAll(1 + 0.8 * k);
      lune.rotation.z += dt * 3;
      if (rougeur < 1 || eclat < 1) {
        rougeur = eclat = 1; // en feu
        peindre();
      }
      lune.isVisible = t < 1;
      (feu.emitter as Vector3).copyFrom(lune.position);
      feu.emitRate = t < 1 ? 380 : 0;
      if (t >= 1) {
        chute = -1;
        eclairT = 0;
        feu.emitRate = 0;
        eclair.position.copyFrom(lune.position);
        flash.style.transition = "none";
        flash.style.opacity = "0.85";
        requestAnimationFrame(() => {
          flash.style.transition = "opacity 1.8s ease-out";
          flash.style.opacity = "0";
        });
        ctx.emit("son:jouer", { son: "explosion", volume: 1, hauteur: 0.3 });
        lune.scaling.setAll(1);
        lune.rotation.z = 0;
      }
    } else {
      lune.isVisible = visibleAuCiel && !!l && !l.tombee;
      if (lune.isVisible) {
        lune.position.copyFrom(camera.position).addInPlace(dir.scale(DISTANCE));
        if (tremble > 0) {
          const a = tremble * 6;
          lune.position.addInPlaceFromFloats((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
        }
        // Pâle au crépuscule, vive la nuit (repeinte seulement quand ça change assez).
        const e = Math.round((0.6 + 0.4 * nuit) * 10) / 10;
        if (e !== eclat) {
          eclat = e;
          peindre();
        }
      }
    }
    (etincelles.emitter as Vector3).copyFrom(lune.position);

    if (eclairT >= 0) {
      eclairT += dt;
      const t = eclairT / 2.6;
      eclair.isVisible = t < 1;
      eclair.position.copyFrom(camera.position).addInPlace(arrivee.scale(DISTANCE - 40));
      eclair.scaling.setAll(40 + 420 * Math.sqrt(t));
      eclairMat.alpha = Math.max(0, 1 - t) ** 1.5;
      if (t >= 1) eclairT = -1;
    }
  });
}
