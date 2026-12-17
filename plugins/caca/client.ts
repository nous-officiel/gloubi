/**
 * Le gros caca, côté client : les mouches qui tournent autour (et autour de ceux qui puent), le
 * fumet vert qui monte, la pancarte du compteur, le bruit quand on marche dedans.
 */
import { Color3, Color4, DynamicTexture, Matrix, Mesh, MeshBuilder, ParticleSystem, StandardMaterial, Vector3, type Scene } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type {} from "../son/types.js";
import { CACA, HAUTEUR, PUANTEUR, RAYON } from "./forme.js";
import { installerChat } from "./minet-client.js";
import "./types.js";

/** Un pet, en paramètres ZzFX : grave, en dents de scie, bruité, qui tremble et retombe. */
const PROUT = [1.4, 0.15, 75, 0.02, 0.22, 0.18, 2, 2.2, -1.5, 0, 0, 0, 0, 0.9, 22, 0, 0, 0.7, 0.05, 0.45];

function tache(scene: Scene) {
  const n = 64;
  const tex = new DynamicTexture("caca-tache", { width: n, height: n }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

/** Un fumet vert qui monte en ondulant, au-dessus de `ou`. */
function fumet(scene: Scene, nom: string, ou: Vector3, rayon: number, debit: number, tex: DynamicTexture) {
  const p = new ParticleSystem(nom, 200, scene);
  p.particleTexture = tex;
  p.emitter = ou;
  p.minEmitBox = new Vector3(-rayon, 0, -rayon);
  p.maxEmitBox = new Vector3(rayon, 0.3, rayon);
  p.direction1 = new Vector3(-0.25, 1, -0.25);
  p.direction2 = new Vector3(0.25, 1, 0.25);
  p.minEmitPower = 0.4;
  p.maxEmitPower = 0.9;
  p.gravity = Vector3.Zero();
  p.minLifeTime = 1.6;
  p.maxLifeTime = 2.8;
  p.minSize = 0.4;
  p.maxSize = 0.9;
  p.emitRate = debit;
  p.addColorGradient(0, new Color4(0.55, 0.8, 0.2, 0));
  p.addColorGradient(0.2, new Color4(0.55, 0.8, 0.2, 0.45));
  p.addColorGradient(1, new Color4(0.4, 0.55, 0.15, 0));
  p.addSizeGradient(0, 0.5);
  p.addSizeGradient(1, 2.2);
  p.minAngularSpeed = -1;
  p.maxAngularSpeed = 1;
  p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  p.start();
  return p;
}

export type Mouche = { mesh: Mesh; r: number; v: number; phase: number; h: number };

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  ctx.emit("son:definir", { nom: "prout", son: PROUT });
  const tex = tache(scene);

  // --- Les mouches. ----------------------------------------------------------------------------
  const noir = new StandardMaterial("caca-mouche", scene);
  noir.diffuseColor = new Color3(0.05, 0.05, 0.06);
  noir.specularColor = new Color3(0.4, 0.5, 0.6);
  const source = MeshBuilder.CreateSphere("caca-mouche", { diameter: 0.07, segments: 4 }, scene);
  source.material = noir;
  source.isPickable = false;
  source.setEnabled(false);
  const mouche = (r: number, h: number): Mouche => {
    const mesh = source.clone("caca-mouche");
    mesh.setEnabled(true);
    mesh.scaling.set(1.3, 0.8, 1);
    return { mesh, r, h, v: (1.6 + Math.random() * 2.4) * (Math.random() < 0.5 ? -1 : 1), phase: Math.random() * 100 };
  };
  const bourdonne = (m: Mouche, cx: number, cy: number, cz: number, temps: number) => {
    const a = m.phase + temps * m.v;
    const r = m.r * (1 + 0.25 * Math.sin(temps * 3.1 + m.phase));
    m.mesh.position.set(
      cx + Math.cos(a) * r + Math.sin(temps * 13 + m.phase) * 0.06,
      cy + m.h + Math.sin(temps * 4.3 + m.phase * 2) * 0.35,
      cz + Math.sin(a) * r + Math.cos(temps * 11 + m.phase) * 0.06,
    );
  };
  const autourDuCaca = Array.from({ length: 12 }, () => mouche(RAYON * (0.6 + Math.random() * 0.8), HAUTEUR * (0.3 + Math.random() * 0.7)));

  // --- Le fumet du caca. ---------------------------------------------------------------------------
  fumet(scene, "caca-fumet", new Vector3(CACA.x, HAUTEUR * 0.55, CACA.z), RAYON * 0.6, 7, tex);

  // --- La pancarte : combien de fois on a marché dedans. -------------------------------------------
  const W = 512;
  const H = 160;
  const texte = new DynamicTexture("caca-pancarte", { width: W, height: H }, scene, true);
  texte.hasAlpha = true;
  const pancarte = MeshBuilder.CreatePlane("caca-pancarte", { width: 3.6, height: 1.125 }, scene);
  pancarte.position.set(CACA.x, HAUTEUR + 1.2, CACA.z);
  pancarte.billboardMode = Mesh.BILLBOARDMODE_ALL;
  pancarte.isPickable = false;
  const matPancarte = new StandardMaterial("caca-pancarte", scene);
  matPancarte.diffuseTexture = texte;
  matPancarte.emissiveColor = Color3.White();
  matPancarte.disableLighting = true;
  matPancarte.useAlphaFromDiffuseTexture = true;
  matPancarte.backFaceCulling = false;
  pancarte.material = matPancarte;
  let affiche = -1;
  const ecrire = (n: number) => {
    affiche = n;
    const g = texte.getContext() as CanvasRenderingContext2D;
    g.clearRect(0, 0, W, H);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.font = "bold 64px 'Trebuchet MS', 'Segoe UI', sans-serif";
    g.lineWidth = 14;
    g.strokeStyle = "rgba(40,20,5,0.9)";
    g.strokeText("GROS CACA", W / 2, 50);
    g.fillStyle = "#ffd166";
    g.fillText("GROS CACA", W / 2, 50);
    g.font = "bold 40px 'Trebuchet MS', 'Segoe UI', sans-serif";
    const ligne = n === 0 ? "personne n'a marché dedans" : n === 1 ? "piétiné 1 fois" : `piétiné ${n} fois`;
    g.lineWidth = 10;
    g.strokeText(ligne, W / 2, 118);
    g.fillStyle = "#c8f08a";
    g.fillText(ligne, W / 2, 118);
    texte.update();
  };
  ecrire(0);

  // --- L'interface : un badge quand on pue, une annonce, des « PROUT ! » qui flottent. ------------
  const style = (el: HTMLElement, css: string) => el.setAttribute("style", css);
  ctx.ui.style.zIndex = "6";
  const badge = document.createElement("div");
  style(badge, "position:absolute;left:50%;top:64px;transform:translateX(-50%);padding:6px 14px;border-radius:999px;background:rgba(60,80,10,.85);color:#eaffc2;font:600 15px system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.35)");
  badge.hidden = true;
  const annonce = document.createElement("div");
  style(annonce, "position:absolute;left:50%;top:104px;transform:translateX(-50%);max-width:80vw;text-align:center;padding:10px 18px;border-radius:12px;background:rgba(70,40,15,.92);color:#fff2d6;font:600 18px system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4)");
  annonce.hidden = true;
  ctx.ui.append(badge, annonce);
  ctx.emit("ecran:placer", { el: badge, zone: "encours", ton: "info" });
  let finAnnonce = 0;
  const annoncer = (t: string) => {
    const n = { texte: t, ton: "info" as const, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = t;
    annonce.hidden = false;
    finAnnonce = performance.now() + 4000;
  };

  /** Un mot qui monte au-dessus d'une entité (`id`, à `haut` m au-dessus) ou d'un point fixe. */
  type Bulle = { el: HTMLElement; id?: string; point?: Vector3; haut: number; fin: number };
  const bulles: Bulle[] = [];
  const bulle = (ou: { id?: string; point?: Vector3 }, texteBulle: string, couleur = "#b6e35a", haut = 1, duree = 1400) => {
    const el = document.createElement("div");
    el.textContent = texteBulle;
    style(el, `position:absolute;transform:translate(-50%,-100%);font:900 26px 'Trebuchet MS',system-ui,sans-serif;color:${couleur};-webkit-text-stroke:2px #3b2410;white-space:nowrap;pointer-events:none`);
    ctx.ui.append(el);
    bulles.push({ el, ...ou, haut, fin: performance.now() + duree });
  };
  const prout = (id: string, texteBulle: string) => bulle({ id }, texteBulle);

  const nom = (id: string) => ctx.component("player").get(id)?.name || "Quelqu'un";

  ctx.onMessage<{ id: string }>("marche", ({ id }) => {
    ctx.emit("son:jouer", { son: "prout", sur: id, volume: 1, hauteur: 0.85 + Math.random() * 0.3 });
    prout(id, "PROUT !");
    if (id === ctx.selfId) annoncer(`💩 Beurk ! Tu as marché dans le caca. Tu pues pendant ${PUANTEUR} s… et ne colle personne, ça se refile !`);
  });
  ctx.onMessage<{ de: string; vers: string }>("contagion", ({ de, vers }) => {
    ctx.emit("son:jouer", { son: "prout", sur: vers, volume: 0.6, hauteur: 1.4 });
    prout(vers, "pfff…");
    if (vers === ctx.selfId) annoncer(`🤢 ${nom(de)} t'a refilé sa puanteur !`);
    else if (de === ctx.selfId) annoncer(`🤢 Tu as refilé ta puanteur à ${nom(vers)} !`);
  });

  // --- Le gros chat et ses crottes (minet-client.ts). --------------------------------------------------
  const minet = installerChat(ctx, { tex, bulle, annoncer, mouche: (r, h) => mouche(r, h), bourdonne });

  // --- Les joueurs qui puent : leurs mouches et leur fumet. ----------------------------------------
  type Puant = { mouches: Mouche[]; fumet: ParticleSystem; ou: Vector3 };
  const puants = new Map<string, Puant>();
  const pues = ctx.component("pue");
  pues.onAdd((_v, id) => {
    if (puants.has(id)) return;
    const ou = new Vector3();
    puants.set(id, { mouches: Array.from({ length: 4 }, () => mouche(0.55 + Math.random() * 0.3, 0.3 + Math.random() * 0.5)), fumet: fumet(scene, `caca-fumet-${id}`, ou, 0.25, 6, tex), ou });
  });
  pues.onRemove((_v, id) => {
    const p = puants.get(id);
    if (!p) return;
    for (const m of p.mouches) m.mesh.dispose();
    p.fumet.stop();
    p.fumet.dispose(false);
    puants.delete(id);
  });

  const projete = new Vector3();
  ctx.onFrame(() => {
    const temps = performance.now() / 1000;
    for (const m of autourDuCaca) bourdonne(m, CACA.x, 0, CACA.z, temps);

    for (const [id, p] of puants) {
      const pose = ctx.pose(id);
      if (!pose) continue;
      p.ou.set(pose.x, pose.y + 0.3, pose.z);
      for (const m of p.mouches) bourdonne(m, pose.x, pose.y, pose.z, temps);
    }

    for (const [, c] of ctx.component("caca").entries()) if (c.marches !== affiche) ecrire(c.marches);
    minet.image(temps);

    const moi = pues.get(ctx.selfId);
    badge.hidden = !moi;
    if (moi) {
      const t = `🤢 Tu pues encore ${Math.ceil(moi.reste)} s`;
      if (badge.textContent !== t) badge.textContent = t;
    }
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !(finAnnonce = 0);

    // Les « PROUT ! » montent au-dessus de la tête de qui les a lâchés.
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const echelle = (ctx.canvas.clientWidth || w) / w;
    const maintenant = performance.now();
    for (let i = bulles.length - 1; i >= 0; i--) {
      const b = bulles[i]!;
      const pose = b.point ?? (b.id ? ctx.pose(b.id) : undefined);
      const reste = (b.fin - maintenant) / 1400;
      if (reste <= 0 || !pose) {
        b.el.remove();
        bulles.splice(i, 1);
        continue;
      }
      Vector3.ProjectToRef(projete.set(pose.x, pose.y + b.haut + (1 - reste) * 1.2, pose.z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h), projete);
      b.el.hidden = projete.z < 0 || projete.z > 1;
      b.el.style.left = `${projete.x * echelle}px`;
      b.el.style.top = `${projete.y * echelle}px`;
      b.el.style.opacity = String(Math.min(1, reste * 2));
    }
  });
}
