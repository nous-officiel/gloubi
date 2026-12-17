/**
 * Côté client de l'archipel : ce qui ne sert qu'à l'œil (le monde lui-même vient du serveur).
 * - le nom de chaque île flotte au-dessus d'elle ;
 * - des cascades tombent des îles dans la mer de nuages ;
 * - des paillettes autour de la couronne, des cristaux célestes et des tremplins ;
 * - un bandeau doré quand quelqu'un accomplit un exploit.
 */
import { Color4, DynamicTexture, GPUParticleSystem, Mesh, MeshBuilder, ParticleSystem, StandardMaterial, Vector3, type Scene } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { CASCADES, ILES, SOMMET, TREMPLINS, type NomIle } from "./lieux.js";
import type { Exploit } from "./server.js";

function tache(scene: Scene, name: string) {
  const size = 64;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.5)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return new Color4(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a);
};

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  const point = tache(scene, "archipel-point");

  // --- Noms des îles. ------------------------------------------------------------------------
  const hauteur: Partial<Record<NomIle, number>> = { tour: SOMMET + 7, celeste: ILES.celeste.y + 10, champignons: 15 };
  for (const [cle, ile] of Object.entries(ILES) as Array<[NomIle, (typeof ILES)[NomIle]]>) {
    if (cle === "place") continue;
    const W = 1024;
    const H = 192;
    const tex = new DynamicTexture(`archipel-nom-${cle}`, { width: W, height: H }, scene, true);
    const g = tex.getContext() as CanvasRenderingContext2D;
    g.clearRect(0, 0, W, H);
    let px = 104;
    do g.font = `bold ${px}px 'Trebuchet MS', 'Segoe UI', sans-serif`;
    while (g.measureText(ile.nom).width > W - 60 && (px -= 4) > 40);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = 18;
    g.strokeStyle = "rgba(20,12,40,0.85)";
    g.strokeText(ile.nom, W / 2, H / 2);
    g.fillStyle = ile.couleur;
    g.fillText(ile.nom, W / 2, H / 2);
    tex.hasAlpha = true;
    tex.update();
    const plan = MeshBuilder.CreatePlane(`archipel-nom-${cle}`, { width: 16, height: 3 }, scene);
    plan.position.set(ile.x, hauteur[cle] ?? ile.y + 8, ile.z);
    plan.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plan.isPickable = false;
    const mat = new StandardMaterial(`archipel-nom-mat-${cle}`, scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.disableLighting = true;
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    plan.material = mat;
  }

  // --- Cascades. -----------------------------------------------------------------------------
  // 3 000 gouttes par cascade : calculées par la carte graphique quand elle le peut. Sur le
  // processeur, elles coûtaient ≈ 2,5 ms par image (voir la trace de perf).
  for (const [i, c] of CASCADES.entries()) {
    const nom = `archipel-cascade-${i}`;
    const eau = GPUParticleSystem.IsSupported ? new GPUParticleSystem(nom, { capacity: 3000 }, scene) : new ParticleSystem(nom, 3000, scene);
    eau.particleTexture = point;
    eau.emitter = new Vector3(c.x, c.y - 0.1, c.z);
    // Une bande de 3 de large, le long du bord.
    eau.minEmitBox = new Vector3(-c.dz * 1.5, 0, c.dx * 1.5);
    eau.maxEmitBox = new Vector3(c.dz * 1.5, 0.1, -c.dx * 1.5);
    eau.direction1 = new Vector3(c.dx * 1.2, 0.3, c.dz * 1.2);
    eau.direction2 = new Vector3(c.dx * 2.2, 0, c.dz * 2.2);
    eau.minEmitPower = 0.8;
    eau.maxEmitPower = 1.4;
    eau.gravity = new Vector3(0, -9.81, 0);
    eau.minLifeTime = 2.6;
    eau.maxLifeTime = 3.2;
    eau.minSize = 0.3;
    eau.maxSize = 0.7;
    eau.emitRate = 1000;
    eau.addColorGradient(0, rgba("#ffffff", 0.9));
    eau.addColorGradient(0.4, rgba(c.couleur, 0.7));
    eau.addColorGradient(1, rgba(c.couleur, 0));
    eau.addSizeGradient(0, 0.5);
    eau.addSizeGradient(0.5, 1);
    eau.addSizeGradient(1, 2.6);
    eau.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    eau.start();
  }

  // --- Paillettes autour de ce qui vaut le voyage. ----------------------------------------
  const paillettes = (name: string, at: Vector3, rayon: number, couleur: string) => {
    const p = new ParticleSystem(name, 120, scene);
    p.particleTexture = point;
    p.emitter = at;
    p.minEmitBox = new Vector3(-rayon, -rayon * 0.5, -rayon);
    p.maxEmitBox = new Vector3(rayon, rayon, rayon);
    p.direction1 = new Vector3(-0.2, 0.4, -0.2);
    p.direction2 = new Vector3(0.2, 1, 0.2);
    p.minEmitPower = 0.3;
    p.maxEmitPower = 0.8;
    p.gravity = Vector3.Zero();
    p.minLifeTime = 1;
    p.maxLifeTime = 2.2;
    p.minSize = 0.08;
    p.maxSize = 0.22;
    p.emitRate = 40;
    p.addColorGradient(0, rgba(couleur, 0));
    p.addColorGradient(0.3, rgba("#ffffff", 1));
    p.addColorGradient(1, rgba(couleur, 0));
    p.blendMode = ParticleSystem.BLENDMODE_ADD;
    p.start();
  };
  paillettes("archipel-couronne", new Vector3(ILES.tour.x, SOMMET + 2, ILES.tour.z), 1.2, "#ffd166");
  paillettes("archipel-celeste", new Vector3(ILES.celeste.x, ILES.celeste.y + 2.5, ILES.celeste.z), 3, "#8be9ff");
  for (const [i, t] of TREMPLINS.entries()) paillettes(`archipel-tremplin-${i}`, new Vector3(t.x, t.y + 0.6, t.z), 0.8, "#fff3b0");

  // --- Bandeau des exploits. ---------------------------------------------------------------
  const pile = document.createElement("div");
  pile.style.cssText = "position:fixed;top:64px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;z-index:20";
  ctx.ui.appendChild(pile);
  ctx.onMessage<Exploit>("exploit", (e) => {
    const sousTexte = e.fois <= 1 ? "Première fois que quelqu'un y arrive !" : `${e.fois}e visite · ${e.premier} y est arrivé en premier`;
    // Rangé par le plugin ecran (notifications à droite) ; sans lui, le bandeau doré d'origine.
    const n = { icone: "🏆", titre: `${e.name} a atteint ${e.lieu} !`, texte: sousTexte, ton: "info" as const, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    const box = document.createElement("div");
    box.style.cssText =
      "padding:10px 22px;border-radius:14px;text-align:center;color:#3b2500;font:600 18px 'Trebuchet MS',system-ui,sans-serif;" +
      "background:linear-gradient(180deg,#fff3b0,#ffd166);box-shadow:0 6px 24px rgba(255,190,60,.55),0 0 0 2px #fff8 inset;" +
      "transition:opacity .6s, transform .6s;opacity:0;transform:translateY(-10px) scale(.96)";
    const titre = document.createElement("div");
    titre.textContent = `🏆 ${e.name} a atteint ${e.lieu} !`;
    const sous = document.createElement("div");
    sous.style.cssText = "font-weight:400;font-size:13px;opacity:.8;margin-top:2px";
    sous.textContent = sousTexte;
    box.append(titre, sous);
    pile.appendChild(box);
    requestAnimationFrame(() => {
      box.style.opacity = "1";
      box.style.transform = "none";
    });
    setTimeout(() => (box.style.opacity = "0"), 5200);
    setTimeout(() => box.remove(), 6000);
  });
}
