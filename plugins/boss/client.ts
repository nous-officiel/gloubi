/**
 * Boss, côté client : les panneaux qui flottent (enseignes, sorties), l'étiquette au-dessus de
 * chaque boss (multiplicateur et ce qu'il dit), le pupitre (maintenir E), le bandeau du combat,
 * les annonces. Le boss lui-même est dessiné par le plugin de son espèce (maestro…).
 */
import { Color3, DynamicTexture, GlowLayer, HemisphericLight, Mesh, MeshBuilder, Quaternion, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type {} from "../combat/types.js";
import type {} from "../son/types.js";
import { affiche } from "./regles.js";
import type {} from "./types.js";

const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

/** Un texte sur un plan toujours tourné vers la caméra. */
interface Panneau {
  mesh: Mesh;
  cle: string;
}

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;

  function panneau(nom: string, texte: string, hauteur: number, couleur: string, fond = ""): Panneau {
    const police = 64;
    const mesure = new DynamicTexture(`${nom}-m`, { width: 16, height: 16 }, scene);
    const c2 = mesure.getContext();
    c2.font = `bold ${police}px system-ui, sans-serif`;
    const largeur = Math.ceil(c2.measureText(texte).width) + 48;
    mesure.dispose();
    const h = police + 40;
    const tex = new DynamicTexture(`${nom}-t`, { width: largeur, height: h }, scene, true);
    tex.hasAlpha = true;
    const c = tex.getContext() as CanvasRenderingContext2D;
    c.clearRect(0, 0, largeur, h);
    if (fond) {
      c.fillStyle = fond;
      const r = 26;
      c.beginPath();
      c.roundRect(4, 4, largeur - 8, h - 8, r);
      c.fill();
    }
    c.font = `bold ${police}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 10;
    c.strokeStyle = fond ? "transparent" : "#000000b0";
    if (!fond) c.strokeText(texte, largeur / 2, h / 2 + 2);
    c.fillStyle = couleur;
    c.fillText(texte, largeur / 2, h / 2 + 2);
    tex.update();
    const mesh = MeshBuilder.CreatePlane(nom, { width: (hauteur * largeur) / h, height: hauteur }, scene);
    const mat = new StandardMaterial(`${nom}-mat`, scene);
    mat.diffuseTexture = tex;
    mat.emissiveColor = Color3.White();
    mat.disableLighting = true;
    mat.useAlphaFromDiffuseTexture = true;
    mat.backFaceCulling = false;
    mesh.material = mat;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    // Hors du halo (plugin ciel) : un texte qui brille devient illisible.
    for (const l of scene.effectLayers) if (l instanceof GlowLayer) l.addExcludedMesh(mesh);
    return { mesh, cle: `${texte}|${hauteur}|${couleur}|${fond}` };
  }
  const jeter = (p?: Panneau) => {
    if (!p) return;
    (p.mesh.material as StandardMaterial | null)?.diffuseTexture?.dispose();
    p.mesh.material?.dispose();
    p.mesh.dispose();
  };

  // --- Panneaux (composant etiquette) --------------------------------------------------------------
  const etiquettes = ctx.component("etiquette");
  const vus = new Map<string, Panneau>();
  etiquettes.onRemove((_e, id) => {
    jeter(vus.get(id));
    vus.delete(id);
  });

  // --- Au-dessus de chaque boss : son multiplicateur, ce qu'il dit -----------------------------------
  const bosses = ctx.component("boss");
  const tetes = new Map<string, { mult?: Panneau; bulle?: Panneau }>();
  bosses.onRemove((_b, id) => {
    const t = tetes.get(id);
    jeter(t?.mult);
    jeter(t?.bulle);
    tetes.delete(id);
  });

  // --- HUD ---------------------------------------------------------------------------------------
  const css = (el: HTMLElement, s: string) => ((el.style.cssText = s), el);
  const bandeau = css(document.createElement("div"), "position:absolute;left:50%;top:14px;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:4px;font:600 15px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;min-width:340px;max-width:460px;text-align:center");
  const titre = document.createElement("div");
  const barre = css(document.createElement("div"), "width:100%;height:12px;border-radius:6px;background:#0009;border:1px solid #ffcc4d88;overflow:hidden");
  const rempli = css(document.createElement("div"), "height:100%;width:100%;background:linear-gradient(90deg,#c0392b,#ffcc4d);transition:width .2s");
  barre.appendChild(rempli);
  const sous = css(document.createElement("div"), "font-weight:400;font-size:13px;opacity:.9");
  bandeau.append(titre, barre, sous);

  const carte = css(document.createElement("div"), "position:absolute;left:50%;bottom:150px;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;padding:10px 16px;border-radius:10px;background:#1a0d14d0;border:1px solid #ffcc4d66;font:500 14px system-ui,sans-serif;color:#fff;min-width:360px;text-align:center");
  const carteTitre = css(document.createElement("div"), "font-weight:700;font-size:16px;color:#ffcc4d");
  const carteMsg = document.createElement("div");
  const jauge = css(document.createElement("div"), "width:100%;height:10px;border-radius:5px;background:#0009;overflow:hidden");
  const jaugeR = css(document.createElement("div"), "height:100%;width:0;background:linear-gradient(90deg,#ffcc4d,#fff2c4)");
  jauge.appendChild(jaugeR);
  const carteInfo = css(document.createElement("div"), "font-size:13px;opacity:.85");
  const carteRecord = css(document.createElement("div"), "font-size:12px;opacity:.7");
  const invite = css(document.createElement("div"), "font-weight:700;color:#fff2c4");
  carte.append(carteTitre, carteMsg, jauge, carteInfo, carteRecord, invite);

  const grand = css(document.createElement("div"), "position:absolute;top:26%;left:50%;transform:translateX(-50%);font:800 36px system-ui,sans-serif;color:#ffcc4d;text-shadow:0 2px 12px #000;opacity:0;transition:opacity .5s;text-align:center;pointer-events:none");
  const fil = css(document.createElement("div"), "position:absolute;left:14px;bottom:70px;display:flex;flex-direction:column;gap:4px;font:500 13px system-ui,sans-serif;color:#fff;max-width:46vw");
  const aide = css(document.createElement("div"), "position:absolute;left:50%;bottom:122px;transform:translateX(-50%);font:600 14px system-ui,sans-serif;color:#3dff7a;text-shadow:0 1px 3px #000;display:none");
  ctx.ui.append(bandeau, carte, grand, fil, aide);
  // Rangés par le plugin ecran : la barre de vie au centre de la barre du haut, l'aide en zone d'action.
  ctx.emit("ecran:placer", { el: bandeau, zone: "evenement" });
  ctx.emit("ecran:placer", { el: aide, zone: "action" });

  let grandFin = 0;
  ctx.onMessage<{ texte: string; sous: string }>("annonce", ({ texte, sous: s }) => {
    grand.textContent = texte;
    if (s) {
      const d = css(document.createElement("div"), "font-size:17px;font-weight:500;color:#fff");
      d.textContent = s;
      grand.appendChild(d);
    }
    grand.style.opacity = "1";
    grandFin = performance.now() + 3500;
    ctx.emit("son:jouer", { son: "bonus", volume: 0.6 });
  });
  ctx.onMessage<{ texte: string }>("nouvelle", ({ texte }) => {
    const n = { texte, icone: "🎼", duree: 8, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    const l = css(document.createElement("div"), "background:#1a0d14c0;border-left:3px solid #ffcc4d;padding:4px 8px;border-radius:4px");
    l.textContent = `🎼 ${texte}`;
    fil.prepend(l);
    while (fil.children.length > 4) fil.lastChild!.remove();
    setTimeout(() => l.remove(), 12000);
  });

  // --- L'éclairage de la salle de concert : le ciel (nuit, brouillard) ne l'atteint pas. ---------------
  const projecteurs = new HemisphericLight("boss-projecteurs", new Vector3(0.2, 1, 0.3), scene);
  projecteurs.diffuse = Color3.FromHexString("#ffe2b0");
  projecteurs.groundColor = Color3.FromHexString("#5a2030");
  projecteurs.specular = Color3.Black();
  projecteurs.intensity = 0;

  // --- Diriger : maintenir E au pupitre ------------------------------------------------------------
  let dirige = false;
  let aPortee = false; // E ne sert qu'au pupitre (d'autres plugins l'utilisent ailleurs)
  const diriger = (oui: boolean) => {
    if (dirige === oui) return;
    dirige = oui;
    ctx.send("diriger", { agite: oui });
  };
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyE" || e.repeat || !aPortee || isTyping()) return;
    diriger(true);
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "KeyE") diriger(false);
  });
  window.addEventListener("blur", () => diriger(false));

  // --- Chaque image ----------------------------------------------------------------------------------
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const q = new Quaternion();
  const haut = new Vector3();
  let derniereCle = "";
  ctx.onFrame((dtMs) => {
    for (const [id, e] of etiquettes.entries()) {
      const t = ctx.component("transform").get(id);
      if (!t) continue;
      const cle = `${e.texte}|${e.taille}|${e.couleur}|`;
      let p = vus.get(id);
      if (!p || p.cle !== cle) {
        jeter(p);
        p = panneau(`etiquette-${id}`, e.texte, e.taille, e.couleur);
        vus.set(id, p);
      }
      p.mesh.position.set(t.x, t.y, t.z);
    }

    for (const [id, b] of bosses.entries()) {
      const p = ctx.pose(id, pose);
      if (!p) continue;
      let t = tetes.get(id);
      if (!t) tetes.set(id, (t = {}));
      const texteMult = b.phase === "vaincu" ? "vaincu" : affiche(b.mult);
      const cleMult = `${texteMult}|1.6|#ffcc4d|`;
      if (!t.mult || t.mult.cle !== cleMult) {
        jeter(t.mult);
        t.mult = panneau(`boss-mult-${id}`, texteMult, 1.6, "#ffcc4d");
      }
      const cleBulle = b.message ? `${b.message}|1.1|#2b1a10|#fff8e8e6` : "";
      if ((t.bulle?.cle ?? "") !== cleBulle) {
        jeter(t.bulle);
        t.bulle = b.message ? panneau(`boss-bulle-${id}`, b.message, 1.1, "#2b1a10", "#fff8e8e6") : undefined;
      }
      // Au-dessus de sa tête, même quand il pend au plafond (on suit son axe).
      q.set(p.qx, p.qy, p.qz, p.qw);
      const up = Vector3.Up().applyRotationQuaternion(q);
      const dessus = up.y < 0 ? -1 : 1;
      haut.set(p.x, p.y + dessus * (b.haut / 2 + 1.4), p.z);
      t.mult.mesh.position.copyFrom(haut);
      if (t.bulle) t.bulle.mesh.position.set(haut.x, haut.y + dessus * 1.5, haut.z);
    }

    // Le bandeau du combat, pour qui est dans une salle.
    const moi = ctx.component("enSalle").get(ctx.selfId);
    const [bossId, b] = (moi && [...bosses.entries()].find(([, x]) => x.salle === moi.salle)) || [];
    // On allume en douceur en entrant dans une salle, on éteint en sortant.
    const voulu = moi ? 0.85 : 0;
    projecteurs.intensity += (voulu - projecteurs.intensity) * Math.min(1, 0.004 * dtMs);
    // Seulement quand ça change : Light.setEnabled repasse sur tous les meshes de la scène, même
    // pour la même valeur (c'était ~1 ms par image pour rien).
    const allumes = projecteurs.intensity > 0.01;
    if (allumes !== projecteurs.isEnabled(false)) projecteurs.setEnabled(allumes);
    if (moi && bossId && b) {
      bandeau.style.display = "flex";
      const v = ctx.component("vie").get(bossId);
      const fantomes = [...ctx.component("enSalle").entries()].filter(([, s]) => s.salle === moi.salle && s.fantome).length;
      const cle = `${b.nom}|${b.mult}|${b.phase}|${v?.pv}|${moi.fantome}|${fantomes}`;
      if (cle !== derniereCle) {
        derniereCle = cle;
        titre.textContent = `${b.nom} · ${affiche(b.mult)}${b.phase === "bis" ? " · bis" : ""}`;
        rempli.style.width = v ? `${(100 * v.pv) / Math.max(1, v.max)}%` : "0%";
        sous.textContent = moi.fantome
          ? "Tu es dans les gradins : ton public encourage les autres. Des miettes magiques peuvent te ramener. Sortie en vert."
          : fantomes > 0
            ? `Le public vous acclame : +${fantomes * 15} % de dégâts`
            : b.phase === "vaincu"
              ? "Le butin est sur scène !"
              : "";
      }
    } else bandeau.style.display = "none";

    // Le pupitre le plus proche, si on est dans le hall (ou presque).
    const soi = ctx.pose(ctx.selfId, pose);
    let proche: { id: string; d: number } | undefined;
    if (soi && !moi) {
      for (const [id] of ctx.component("pupitre").entries()) {
        const t = ctx.component("transform").get(id);
        if (!t) continue;
        const d = Math.hypot(t.x - soi.x, t.z - soi.z);
        if (Math.abs(t.y - soi.y) < 6 && d < 16 && (!proche || d < proche.d)) proche = { id, d };
      }
    }
    const pup = proche && ctx.component("pupitre").get(proche.id);
    if (proche && pup) {
      carte.style.display = "flex";
      ecrit(carteTitre, pup.nom);
      ecrit(carteMsg, pup.message);
      jaugeR.style.width = `${Math.round(pup.jauge * 100)}%`;
      ecrit(carteInfo, `${pup.joueurs} joueur${pup.joueurs > 1 ? "s" : ""} dans le hall → puissance ${affiche(pup.mult)}`);
      ecrit(carteRecord, pup.record);
      const ici = proche.d < pup.rayon;
      ecrit(invite, ici ? (dirige ? "Tu diriges ! Ne lâche pas E…" : "Maintiens E pour diriger l'orchestre") : "");
    } else carte.style.display = "none";
    aPortee = !!proche && !!pup && proche.d < pup.rayon;
    if (!aPortee) diriger(false);

    // Sur une sortie de secours ?
    let surSortie = false;
    if (soi && moi) {
      for (const [id, s] of ctx.component("sortie").entries()) {
        const t = ctx.component("transform").get(id);
        if (s.salle === moi.salle && t && Math.hypot(t.x - soi.x, t.z - soi.z) < s.rayon && Math.abs(t.y - soi.y) < 2) surSortie = true;
      }
    }
    aide.style.display = surSortie ? "block" : "none";
    ecrit(aide, "Sortie de secours : reste dessus 2 s pour quitter la représentation");

    if (grandFin && performance.now() > grandFin) {
      grand.style.opacity = "0";
      grandFin = 0;
    }
  });
}

/** N'écrit le texte que s'il change : le réécrire à chaque image refait la mise en page. */
function ecrit(el: HTMLElement, texte: string) {
  if (el.textContent !== texte) el.textContent = texte;
}
