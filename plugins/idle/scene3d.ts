/**
 * L'Île du Gloubi en 3D, côté client : la marmite (liquide, feu, vapeur, bulles, débordement),
 * les louches des joueurs qui touillent, les machines autour, les améliorations visibles,
 * le panneau du niveau et le tourbillon de la Grande Vidange.
 *
 * Tout est décoratif et local : le serveur ne fait que diffuser l'état (IdleView) ; le sol, la
 * passerelle et la collision de la marmite sont des entités `shape`/`body` créées par server.ts.
 * Tout est fait de formes simples (pas de modèle à télécharger).
 */
import {
  Color3, Color4, DynamicTexture, GlowLayer, Mesh, MeshBuilder, ParticleSystem, StandardMaterial, TransformNode, Vector3, type Scene,
} from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { fmt, type IdleView } from "./game.js";
import { ANNEAUX, ILE, MARMITE, potScale, slot } from "./lieu.js";

const has = (v: IdleView, key: string) => v.upgrades.some((u) => u.key === key && u.owned);

export interface Scene3d {
  /** Nouvel état du serveur. */
  update(v: IdleView): void;
  /** Chaque image : `heat` et `fill` (0 à 1) extrapolés, `selfStirring` = je touille en ce moment. */
  frame(dtMs: number, heat: number, fill: number, gloubis: number, selfStirring: boolean): void;
  /** La Grande Vidange vient d'être votée. */
  vidange(): void;
}

export function createScene3d(ctx: ClientContext): Scene3d {
  const scene: Scene = ctx.scene;

  // ---------------------------------------------------------------- matériaux (partagés)
  const mats = new Map<string, StandardMaterial>();
  const mat = (hex: string, glow = 0, alpha = 1, spec = 0.08) => {
    const key = `${hex}|${glow}|${alpha}|${spec}`;
    let m = mats.get(key);
    if (!m) {
      m = new StandardMaterial(`idle-${key}`, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = new Color3(spec, spec, spec);
      if (glow) m.emissiveColor = m.diffuseColor.scale(glow);
      if (alpha < 1) m.alpha = alpha;
      mats.set(key, m);
    }
    return m;
  };
  const part = <T extends Mesh>(mesh: T, parent: TransformNode, hex: string, glow = 0, alpha = 1, spec = 0.08): T => {
    mesh.material = mat(hex, glow, alpha, spec);
    mesh.parent = parent;
    mesh.isPickable = false;
    return mesh;
  };
  const node = (name: string, parent?: TransformNode) => {
    const n = new TransformNode(name, scene);
    if (parent) n.parent = parent;
    return n;
  };

  // Les panneaux (texte blanc, auto-éclairés) ne doivent pas baver dans le halo du plugin ciel.
  const noGlow = new Set<Mesh>();
  const applyNoGlow = () => {
    for (const l of scene.effectLayers) if (l instanceof GlowLayer) for (const m of noGlow) if (!m.isDisposed()) l.addExcludedMesh(m);
  };

  // Texture ronde et floue pour les particules (vapeur, fumée).
  const puffTex = new DynamicTexture("idle-puff", 64, scene, false);
  {
    const g = puffTex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    puffTex.hasAlpha = true;
    puffTex.update();
  }

  // ---------------------------------------------------------------- la marmite
  const root = node("idle-ile");
  root.position.set(MARMITE.x, MARMITE.y, MARMITE.z);
  const pot = node("idle-marmite", root);

  part(MeshBuilder.CreateCylinder("idle-pot", { diameterTop: 3.3, diameterBottom: 2.5, height: 2, tessellation: 32, cap: Mesh.CAP_START, sideOrientation: Mesh.DOUBLESIDE }, scene), pot, "#2b2933", 0, 1, 0.4).position.y = 1.2;
  part(MeshBuilder.CreateTorus("idle-rim", { diameter: 3.3, thickness: 0.28, tessellation: 32 }, scene), pot, "#4a4656", 0, 1, 0.5).position.y = 2.2;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = part(MeshBuilder.CreateCylinder(`idle-leg${i}`, { diameter: 0.22, height: 0.8 }, scene), pot, "#1f1e25");
    leg.position.set(Math.cos(a) * 1.05, 0.35, Math.sin(a) * 1.05);
  }
  const liquid = part(MeshBuilder.CreateCylinder("idle-liquid", { diameter: 3.0, height: 0.08, tessellation: 32 }, scene), pot, "#a34bff", 0.55);
  const overflow: Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const drip = part(MeshBuilder.CreateSphere(`idle-drip${i}`, { diameterX: 0.35, diameterY: 0.7, diameterZ: 0.35, segments: 8 }, scene), pot, "#a34bff", 0.5);
    drip.position.set(Math.cos(a) * 1.62, 2, Math.sin(a) * 1.62);
    drip.metadata = { a, t: i / 8 };
    overflow.push(drip);
  }
  const bubbles: Array<{ mesh: Mesh; t: number; speed: number }> = [];
  for (let i = 0; i < 10; i++) {
    const b = part(MeshBuilder.CreateSphere(`idle-bubble${i}`, { diameter: 0.4, segments: 8 }, scene), pot, "#d9a6ff", 0.6);
    bubbles.push({ mesh: b, t: Math.random(), speed: 0.5 + Math.random() });
  }

  // Couvercle (améliorations « couvercle » et « double couvercle ») : appuyé de travers sur le bord.
  const lid = node("idle-lid", pot);
  part(MeshBuilder.CreateCylinder("idle-lid-disk", { diameter: 2.4, height: 0.12, tessellation: 32 }, scene), lid, "#6d6a78", 0, 1, 0.6);
  const lidKnob = part(MeshBuilder.CreateSphere("idle-lid-knob", { diameter: 0.35 }, scene), lid, "#6d6a78");
  lidKnob.position.y = 0.15;
  const lidRim = part(MeshBuilder.CreateTorus("idle-lid-rim", { diameter: 2.4, thickness: 0.1, tessellation: 32 }, scene), lid, "#ffd84d", 0.5);
  // Posé de travers sur le bord : on voit encore le liquide.
  lid.position.set(1.1, 2.45, 0);
  lid.rotation.z = -0.3;

  // Le feu : bûches, flammes, braises.
  const fire = node("idle-fire", root);
  for (let i = 0; i < 4; i++) {
    const log = part(MeshBuilder.CreateCylinder(`idle-log${i}`, { diameter: 0.3, height: 2.2 }, scene), fire, "#5a3b22");
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 4) * Math.PI;
    log.position.y = 0.15;
  }
  const flames: Mesh[] = [];
  const flameMat = new StandardMaterial("idle-flame", scene);
  flameMat.disableLighting = true;
  flameMat.alpha = 0.85;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const f = MeshBuilder.CreateCylinder(`idle-flame${i}`, { diameterBottom: 0.6, diameterTop: 0, height: 1, tessellation: 8 }, scene);
    f.material = flameMat;
    f.parent = fire;
    f.isPickable = false;
    f.position.set(Math.cos(a) * 0.55, 0.5, Math.sin(a) * 0.55);
    flames.push(f);
  }
  // Pierres autour du foyer.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const s = part(MeshBuilder.CreateSphere(`idle-stone${i}`, { diameterX: 0.7, diameterY: 0.4, diameterZ: 0.55, segments: 6 }, scene), root, "#8a8492");
    s.position.set(Math.cos(a) * 2.3, 0.15, Math.sin(a) * 2.3);
  }

  const steam = new ParticleSystem("idle-steam", 400, scene);
  steam.particleTexture = puffTex;
  steam.emitter = new Vector3(MARMITE.x, MARMITE.y + 2.2, MARMITE.z);
  steam.minEmitBox = new Vector3(-1, 0, -1);
  steam.maxEmitBox = new Vector3(1, 0, 1);
  steam.blendMode = ParticleSystem.BLENDMODE_STANDARD; // pas additif : sinon la vapeur sature en blanc
  steam.color1 = new Color4(0.95, 0.88, 1, 0.22);
  steam.color2 = new Color4(0.8, 0.7, 0.95, 0.16);
  steam.colorDead = new Color4(1, 1, 1, 0);
  steam.minSize = 0.5;
  steam.maxSize = 1.3;
  steam.minLifeTime = 1.5;
  steam.maxLifeTime = 3;
  steam.direction1 = new Vector3(-0.3, 2, -0.3);
  steam.direction2 = new Vector3(0.3, 3, 0.3);
  steam.minEmitPower = 0.4;
  steam.maxEmitPower = 0.9;
  steam.emitRate = 20;
  steam.start();

  // ---------------------------------------------------------------- louches (une par joueur qui touille)
  const ladles = new Map<string, { n: TransformNode; seen: number; phase: number }>();
  let ladleStyle = "";
  const ladleColor = (v: IdleView): [string, number] =>
    has(v, "touillage-legendaire") ? ["#ffd84d", 0.6] : has(v, "touillage-expert") ? ["#c9ccd6", 0.15] : has(v, "touillage-pro") ? ["#a0784f", 0] : ["#8a5a33", 0];
  let ladleHex: [string, number] = ["#8a5a33", 0];
  const makeLadle = (id: string) => {
    const n = node(`idle-ladle-${id}`, pot);
    const handle = part(MeshBuilder.CreateCylinder("h", { diameter: 0.14, height: 3.4 }, scene), n, ladleHex[0], ladleHex[1], 1, 0.5);
    handle.position.y = 1.7;
    const bowl = part(MeshBuilder.CreateSphere("b", { diameter: 0.6, segments: 10 }, scene), n, ladleHex[0], ladleHex[1], 1, 0.5);
    bowl.position.y = 0;
    n.rotation.z = 0.35;
    return n;
  };

  // ---------------------------------------------------------------- machines
  type Built = { n: TransformNode; anim: (t: number, dt: number) => void };
  const built = new Map<string, { sig: string; items: Built[] }>();

  const grey = "#8b8b93";
  /** Fabrique une machine (ou sa silhouette grise si `locked`) à l'emplacement donné. */
  const build = (key: string, i: number, v: IdleView, locked: boolean): Built => {
    const s = key === "trou-noir" ? { x: MARMITE.x, z: MARMITE.z, a: 0 } : slot(key, i);
    const n = node(`idle-${key}-${i}`);
    n.position.set(s.x, ILE.y, s.z);
    n.rotation.y = -s.a + Math.PI / 2; // face à la marmite
    const c = (hex: string) => (locked ? grey : hex);
    const seed = i * 1.7 + key.length;
    let anim: Built["anim"] = () => {};

    if (key === "cuillere") {
      const titane = !locked && has(v, "cuillere-titane");
      const color = titane ? "#dfe3ee" : "#a0703f";
      const spoon = node("s", n);
      const h = part(MeshBuilder.CreateCylinder("h", { diameter: 0.12, height: 1.5 }, scene), spoon, c(color), titane ? 0.25 : 0, 1, titane ? 0.9 : 0.08);
      h.position.y = 0.75;
      const b = part(MeshBuilder.CreateSphere("b", { diameterX: 0.45, diameterY: 0.6, diameterZ: 0.2, segments: 8 }, scene), spoon, c(color), titane ? 0.25 : 0, 1, titane ? 0.9 : 0.08);
      b.position.y = 1.6;
      if (!locked) anim = (t) => (spoon.rotation.y = t * 1.5 + seed);
    } else if (key === "mixeur") {
      const turbo = !locked && has(v, "mixeur-turbo");
      const base = part(MeshBuilder.CreateBox("base", { width: 0.8, height: 0.5, depth: 0.8 }, scene), n, c(turbo ? "#d94a4a" : "#e6e1d8"));
      base.position.y = 0.25;
      const jar = part(MeshBuilder.CreateCylinder("jar", { diameterTop: 0.75, diameterBottom: 0.55, height: 1, tessellation: 16 }, scene), n, c("#cfe8ff"), 0.1, locked ? 1 : 0.45);
      jar.position.y = 1;
      const goo = part(MeshBuilder.CreateCylinder("goo", { diameter: 0.55, height: 0.5, tessellation: 16 }, scene), n, c("#a34bff"), 0.4);
      goo.position.y = 0.8;
      const speed = turbo ? 60 : 30;
      if (!locked) anim = (t) => {
        n.position.x = s.x + Math.sin(t * speed + seed) * 0.03;
        goo.rotation.y = t * (turbo ? 20 : 10);
      };
    } else if (key === "marmite") {
      const fonte = !locked && has(v, "marmite-fonte");
      const body = part(MeshBuilder.CreateCylinder("p", { diameterTop: 1.6, diameterBottom: 1.2, height: 1.1, tessellation: 20 }, scene), n, c(fonte ? "#151418" : "#5c5866"), 0, 1, 0.4);
      body.position.y = 0.75;
      const top = part(MeshBuilder.CreateCylinder("t", { diameter: 1.45, height: 0.06, tessellation: 20 }, scene), n, c("#a34bff"), 0.5);
      top.position.y = 1.25;
      const puff = part(MeshBuilder.CreateSphere("puff", { diameter: 0.5, segments: 8 }, scene), n, "#f3e9ff", 0.3, 0.6);
      puff.setEnabled(!locked);
      if (!locked) anim = (t) => {
        const k = (t * 0.6 + seed) % 1;
        puff.position.y = 1.4 + k * 1.8;
        puff.scaling.setAll(0.5 + k);
      };
    } else if (key === "usine") {
      const troisHuit = !locked && has(v, "usine-3x8");
      const wall = part(MeshBuilder.CreateBox("w", { width: 2.2, height: 1.6, depth: 1.6 }, scene), n, c("#b5654a"));
      wall.position.y = 0.8;
      const roof = part(MeshBuilder.CreateBox("r", { width: 2.4, height: 0.2, depth: 1.8 }, scene), n, c("#5a5560"));
      roof.position.y = 1.7;
      const chim = part(MeshBuilder.CreateCylinder("c", { diameter: 0.4, height: 1.6 }, scene), n, c("#6b6672"));
      chim.position.set(0.7, 2.4, 0.3);
      for (let w = 0; w < 3; w++) {
        const win = part(MeshBuilder.CreateBox("win", { width: 0.4, height: 0.4, depth: 0.05 }, scene), n, c(troisHuit ? "#ffd84d" : "#3b4a5c"), troisHuit ? 0.9 : 0);
        win.position.set(-0.7 + w * 0.7, 0.9, -0.82);
      }
      const smoke: Mesh[] = [];
      if (!locked) {
        for (let p = 0; p < (troisHuit ? 5 : 3); p++) smoke.push(part(MeshBuilder.CreateSphere("sm", { diameter: 0.6, segments: 8 }, scene), n, "#9a96a3", 0, 0.55));
        anim = (t) => smoke.forEach((sm, p) => {
          const k = (t * 0.35 + p / smoke.length + seed) % 1;
          sm.position.set(0.7 + k * 0.8, 3.2 + k * 3, 0.3);
          sm.scaling.setAll(0.6 + k * 1.6);
        });
      }
    } else if (key === "fusee") {
      const or = !locked && has(v, "ergols");
      const pad = part(MeshBuilder.CreateCylinder("pad", { diameter: 2, height: 0.25 }, scene), n, c("#4b4e57"));
      pad.position.y = 0.12;
      const rocket = node("rk", n);
      const body = part(MeshBuilder.CreateCylinder("b", { diameter: 0.7, height: 2.2, tessellation: 16 }, scene), rocket, c(or ? "#ffd84d" : "#e9e9ef"), or ? 0.35 : 0, 1, 0.6);
      body.position.y = 1.4;
      const nose = part(MeshBuilder.CreateCylinder("n", { diameterBottom: 0.7, diameterTop: 0, height: 0.8, tessellation: 16 }, scene), rocket, c("#e0453a"));
      nose.position.y = 2.9;
      for (let f = 0; f < 3; f++) {
        const fin = part(MeshBuilder.CreateBox("f", { width: 0.06, height: 0.7, depth: 0.5 }, scene), rocket, c("#e0453a"));
        const a = (f / 3) * Math.PI * 2;
        fin.position.set(Math.cos(a) * 0.4, 0.6, Math.sin(a) * 0.4);
        fin.rotation.y = -a;
      }
      const flame = part(MeshBuilder.CreateCylinder("fl", { diameterTop: 0.5, diameterBottom: 0, height: 1, tessellation: 8 }, scene), rocket, "#ffb84a", 1);
      flame.position.y = -0.1;
      flame.setEnabled(false);
      // Décolle toutes les ~40 s (décalé par fusée), monte, redescend.
      if (!locked) anim = (t) => {
        const k = ((t + seed * 7) % 40) / 6; // 0..6.6, vol pendant k < 1
        const fly = k < 1 ? Math.sin(k * Math.PI) : 0;
        rocket.position.y = fly * 35;
        flame.setEnabled(fly > 0.01);
      };
    } else if (key === "trou-noir") {
      const horizon = !locked && has(v, "horizon");
      const owned = v.machines.find((m) => m.key === key)?.owned ?? 0;
      const size = locked ? 1.4 : 1.6 + Math.log2(1 + owned) * 0.6;
      n.position.y = 16;
      part(MeshBuilder.CreateSphere("core", { diameter: size, segments: 24 }, scene), n, locked ? grey : "#050208");
      const disk = part(MeshBuilder.CreateTorus("disk", { diameter: size * 2.2, thickness: size * 0.25, tessellation: 48 }, scene), n, c(horizon ? "#ffe08a" : "#ff7ad9"), locked ? 0 : horizon ? 1 : 0.7);
      disk.rotation.x = 0.35;
      const orbs: Mesh[] = [];
      if (!locked) for (let o = 0; o < 8; o++) orbs.push(part(MeshBuilder.CreateSphere("o", { diameter: 0.3, segments: 6 }, scene), n, "#c77dff", 0.9));
      anim = (t) => {
        disk.rotation.y = t * 0.8;
        orbs.forEach((o, k) => {
          const r = size * (1.6 - ((t * 0.3 + k / 8) % 1) * 1.1);
          const a = t * 2 + k;
          o.position.set(Math.cos(a) * r, Math.sin(a * 0.5) * 0.3, Math.sin(a) * r);
        });
      };
    }

    if (locked) {
      const m = v.machines.find((x) => x.key === key);
      const tex = new DynamicTexture(`idle-lock-${key}`, { width: 256, height: 64 }, scene, false);
      tex.hasAlpha = true;
      const g = tex.getContext() as unknown as CanvasRenderingContext2D;
      g.fillStyle = "rgba(20,10,35,.8)";
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = "#fff";
      g.font = "bold 30px sans-serif";
      g.textAlign = "center";
      g.fillText(`🔒 niveau ${m?.level ?? "?"}`, 128, 43);
      tex.update();
      const signMat = new StandardMaterial(`idle-lockmat-${key}`, scene);
      signMat.diffuseTexture = tex;
      signMat.emissiveColor = new Color3(1, 1, 1);
      signMat.disableLighting = true;
      signMat.useAlphaFromDiffuseTexture = true;
      const sign = MeshBuilder.CreatePlane(`idle-lock-sign-${key}`, { width: 2, height: 0.5 }, scene);
      sign.material = signMat;
      sign.parent = n;
      sign.isPickable = false;
      sign.position.y = key === "trou-noir" ? -1.6 : 3.4;
      sign.billboardMode = Mesh.BILLBOARDMODE_Y;
      sign.metadata = { own: [tex, signMat] };
      noGlow.add(sign);
      applyNoGlow();
    }
    return { n, anim };
  };

  const disposeBuilt = (b: Built) => {
    for (const m of b.n.getChildMeshes()) for (const o of (m.metadata?.own ?? []) as Array<{ dispose(): void }>) o.dispose();
    b.n.dispose(false, false);
  };

  const syncMachines = (v: IdleView) => {
    for (const m of v.machines) {
      const ring = ANNEAUX[m.key];
      if (!ring) continue;
      const locked = v.level < m.level;
      const shown = locked ? 1 : Math.min(m.owned, ring.max);
      const ups = v.upgrades.filter((u) => u.owned).map((u) => u.key).join(",");
      const sig = `${shown}|${locked}|${ups}|${m.key === "trou-noir" ? m.owned : ""}`;
      const cur = built.get(m.key);
      if (cur?.sig === sig) continue;
      for (const b of cur?.items ?? []) disposeBuilt(b);
      const items: Built[] = [];
      for (let i = 0; i < shown; i++) items.push(build(m.key, i, v, locked));
      built.set(m.key, { sig, items });
    }
  };

  // ---------------------------------------------------------------- panneau au-dessus de l'île
  const signTex = new DynamicTexture("idle-sign", { width: 1024, height: 320 }, scene, false);
  signTex.hasAlpha = true;
  const signMat = new StandardMaterial("idle-sign-mat", scene);
  signMat.diffuseTexture = signTex;
  signMat.emissiveColor = new Color3(1, 1, 1);
  signMat.disableLighting = true;
  signMat.useAlphaFromDiffuseTexture = true;
  const sign = MeshBuilder.CreatePlane("idle-sign", { width: 9, height: 2.8 }, scene);
  sign.material = signMat;
  sign.position.set(MARMITE.x, 8.5, MARMITE.z);
  sign.billboardMode = Mesh.BILLBOARDMODE_Y;
  sign.isPickable = false;
  noGlow.add(sign);
  applyNoGlow();
  let signAt = 0;
  const drawSign = (v: IdleView, gloubis: number, heat: number) => {
    const g = signTex.getContext() as unknown as CanvasRenderingContext2D;
    g.clearRect(0, 0, 1024, 320);
    g.fillStyle = "rgba(25,12,45,.78)";
    g.beginPath();
    g.roundRect(8, 8, 1008, 304, 40);
    g.fill();
    g.strokeStyle = "#b06cff";
    g.lineWidth = 8;
    g.stroke();
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.font = "bold 64px sans-serif";
    // Bulle dessinée à la main (l'emoji 🫧 manque dans beaucoup de polices).
    const titre = `Île du Gloubi · niveau ${v.level}`;
    const w = g.measureText(titre).width;
    const bx = 512 - w / 2 - 44, by = 70;
    const grad = g.createRadialGradient(bx - 8, by - 8, 2, bx, by, 28);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.3, "#e3c2ff");
    grad.addColorStop(1, "#7a2fd0");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(bx, by, 26, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.fillText(titre, 512 + 20, 92);
    g.font = "bold 56px sans-serif";
    g.fillStyle = "#e3c2ff";
    g.fillText(`${fmt(gloubis)} / ${fmt(v.capacity)} gloubis`, 512, 178);
    g.font = "48px sans-serif";
    g.fillStyle = "#ffd84d";
    const heatTxt = heat > 0.66 ? "🔥 bouillante" : heat > 0.33 ? "♨️ tiède" : "🧊 froide";
    g.fillText(`+${fmt(v.baseRate * (0.25 + 0.75 * heat))}/s · ${heatTxt}${v.frenzy > 1 ? ` · ${v.frenzy} touilleurs` : ""}`, 512, 262);
    signTex.update();
  };

  // ---------------------------------------------------------------- état et animation
  let view: IdleView | undefined;
  let time = 0;
  let swirl = 0; // > 0 pendant le tourbillon de la vidange (secondes restantes)
  const SWIRL_S = 3;

  const ladleTarget = new Set<string>();

  return {
    update(v) {
      view = v;
      const style = ladleColor(v).join();
      if (style !== ladleStyle) {
        ladleStyle = style;
        ladleHex = ladleColor(v);
        for (const l of ladles.values()) l.n.dispose(false, false);
        ladles.clear();
      }
      pot.scaling.setAll(potScale(v.cuve));
      lid.setEnabled(has(v, "couvercle"));
      lidRim.setEnabled(has(v, "double-couvercle"));
      if (swirl <= 0) syncMachines(v);
    },

    vidange() {
      swirl = SWIRL_S;
    },

    frame(dtMs, heat, fill, gloubis, selfStirring) {
      if (!view) return;
      const dt = dtMs / 1000;
      time += dt;

      // Liquide, débordement, bulles.
      const full = fill >= 0.999;
      liquid.position.y = 0.35 + Math.min(1, fill) * 1.8;
      // La marmite s'évase (2,5 en bas, 3,3 en haut) : le liquide suit sa largeur pour ne pas dépasser.
      const width = (2.5 + 0.8 * ((liquid.position.y - 0.2) / 2) - 0.12) / 3.0;
      liquid.scaling.x = liquid.scaling.z = width;
      for (const d of overflow) {
        d.setEnabled(full);
        if (!full) continue;
        const k = (time * 0.4 + (d.metadata as { t: number }).t) % 1;
        d.position.y = 2.1 - k * 1.6;
        d.scaling.y = 1 + k;
      }
      for (const b of bubbles) {
        b.t += dt * b.speed * (0.3 + heat * 1.5);
        if (b.t >= 1) {
          b.t = 0;
          const a = Math.random() * Math.PI * 2, r = Math.random() * 1.2 * width;
          b.mesh.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
        }
        b.mesh.position.y = liquid.position.y + 0.05;
        b.mesh.scaling.setAll(b.t < 0.9 ? b.t * 1.2 : 0);
        b.mesh.setEnabled(fill > 0.02);
      }

      // Feu et vapeur selon la chaleur : flammes orange et hautes à chaud, petites braises bleutées à froid.
      const hot = new Color3(1, 0.55, 0.1), cold = new Color3(0.3, 0.5, 1);
      flameMat.emissiveColor = Color3.Lerp(cold, hot, heat);
      flameMat.diffuseColor = flameMat.emissiveColor;
      flames.forEach((f, i) => {
        const flick = 0.85 + Math.sin(time * 11 + i * 2.1) * 0.15;
        f.scaling.y = (0.25 + heat * 1.3) * flick;
        f.position.y = 0.1 + f.scaling.y * 0.5;
      });
      steam.emitRate = 1 + heat * 18;

      // Louches : une par joueur qui touille (moi tout de suite, les autres d'après le serveur).
      ladleTarget.clear();
      for (const id of view.stirrers) ladleTarget.add(id);
      if (selfStirring) ladleTarget.add(ctx.selfId);
      for (const id of ladleTarget) {
        let l = ladles.get(id);
        if (!l) {
          l = { n: makeLadle(id), seen: time, phase: Math.random() * Math.PI * 2 };
          ladles.set(id, l);
        }
        l.seen = time;
      }
      let k = 0;
      for (const [id, l] of ladles) {
        if (time - l.seen > 0.8) {
          l.n.dispose(false, false);
          ladles.delete(id);
          continue;
        }
        const a = time * 3 + l.phase + k++ * 1.3;
        l.n.position.set(Math.cos(a) * 0.75, liquid.position.y - 0.1, Math.sin(a) * 0.75);
        l.n.rotation.y = -a;
      }

      // Machines.
      for (const { items } of built.values()) for (const b of items) b.anim(time, dt);

      // Tourbillon de la Grande Vidange : tout est aspiré dans la marmite, puis on reconstruit.
      if (swirl > 0) {
        swirl -= dt;
        const p = 1 - Math.max(0, swirl) / SWIRL_S;
        for (const { items } of built.values()) {
          for (const b of items) {
            const n = b.n as TransformNode & { metadata: { from?: Vector3 } | null };
            if (!n.metadata?.from) n.metadata = { from: n.position.clone() };
            const from = n.metadata.from!;
            const a = p * 10;
            const r = Math.hypot(from.x - MARMITE.x, from.z - MARMITE.z) * (1 - p);
            const base = Math.atan2(from.z - MARMITE.z, from.x - MARMITE.x);
            n.position.set(MARMITE.x + Math.cos(base + a) * r, from.y + Math.sin(p * Math.PI) * 6, MARMITE.z + Math.sin(base + a) * r);
            n.scaling.setAll(Math.max(0.01, 1 - p));
            n.rotation.y += dt * 12;
          }
        }
        pot.rotation.y += dt * 8;
        if (swirl <= 0) {
          pot.rotation.y = 0;
          for (const [, b] of built) for (const it of b.items) disposeBuilt(it);
          built.clear();
          syncMachines(view);
        }
      }

      // Panneau : deux fois par seconde.
      if (time - signAt > 0.5) {
        signAt = time;
        for (const m of noGlow) if (m.isDisposed()) noGlow.delete(m);
        applyNoGlow(); // au cas où le halo est créé après nous
        drawSign(view, gloubis, heat);
      }
    },
  };
}
