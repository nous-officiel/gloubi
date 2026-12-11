/**
 * Les objectifs dans le ciel : une constellation par objectif, en couronne tout autour de
 * l'horizon (assez haut pour ne pas gêner, on lève la caméra pour les voir).
 *
 * - Chaque objectif est un pictogramme au trait (`dessin`, chemin SVG 100 × 100, étoile sinon).
 *   Ses traits s'allument dans l'ordre avec l'avancement : à 50 %, la moitié du dessin brille.
 * - Le jour : trait bleu nuit et or, comme de la craie sur le ciel. La nuit : or lumineux.
 * - Place fixe (ordre des id), titre dessous. Un éclat quand un objectif tombe.
 * - À 100 % : tout pulse, et un rayon descend du ciel sur l'Île Céleste, là où sort le bouton.
 * - Au-dessus de l'Île Céleste, une petite étoile par prestige (les parties gagnées).
 *
 * Tout est côté client et ne coûte presque rien : une texture par constellation, redessinée
 * seulement quand elle change (avancement, jour/nuit, éclat).
 */
import { Color3, DynamicTexture, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { ILES } from "../archipel/lieux.js";
import type {} from "../ciel/client.js";
import type { Etat, ObjectifVu } from "./types.js";

/** L'étoile des objectifs sans dessin. */
export const ETOILE = "M50 8 L61 38 L93 38 L67 57 L77 89 L50 70 L23 89 L33 57 L7 38 L39 38 Z";

const DISTANCE = 700; // rayon de la couronne (dans le dôme du ciel, qui fait 900)
const HAUTEUR = (30 * Math.PI) / 180; // hauteur du centre des constellations au-dessus de l'horizon
const TAILLE = (17 * Math.PI) / 180; // hauteur apparente d'une constellation (avec son titre)
const TEX_L = 512;
const TEX_H = 640; // le dessin (512 × 512) et son titre dessous
const ECHELLE = 4.4; // 100 unités de dessin → 440 px
const MARGE = (TEX_L - 100 * ECHELLE) / 2;
const VITESSE = 0.6; // part du dessin tracée par seconde quand ça avance

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Trait {
  path: Path2D;
  long: number;
  debut: [number, number];
  fin: [number, number];
}

interface Constellation {
  id: string;
  dessin: string;
  titre: string;
  plan: Mesh;
  tex: DynamicTexture;
  traits: Trait[];
  total: number;
  /** Part tracée affichée, et celle visée. */
  vu: number;
  cible: number;
  fait: boolean;
  eclat: number;
  /** Ce qui a servi au dernier dessin (pour ne redessiner que si ça change). */
  dessine: { vu: number; nuit: number; eclat: number; titre: string; fait: boolean };
}

export function constellations(ctx: ClientContext) {
  const { scene, camera } = ctx;

  // Pour mesurer les traits : un <svg> caché (getTotalLength).
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  ctx.ui.appendChild(svg);

  function traits(d: string): Trait[] {
    const morceaux = d.split(/(?=M)/).map((s) => s.trim()).filter(Boolean);
    const out: Trait[] = [];
    for (const m of morceaux) {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", m);
      svg.appendChild(p);
      try {
        const long = p.getTotalLength();
        if (!(long > 0)) continue;
        const a = p.getPointAtLength(0);
        const b = p.getPointAtLength(long);
        out.push({ path: new Path2D(m), long, debut: [a.x, a.y], fin: [b.x, b.y] });
      } catch {
        // chemin illisible : on l'ignore
      } finally {
        p.remove();
      }
    }
    return out;
  }

  const racine = new TransformNode("progression-ciel", scene);
  const parId = new Map<string, Constellation>();
  let ordre: Constellation[] = [];
  let nuit = 0;
  let nuitCible = 0;
  let complet = false;
  let temps = 0;
  ctx.on("ciel:heure", (h) => {
    nuitCible = h.nuit;
  });

  function creer(o: ObjectifVu): Constellation {
    const tex = new DynamicTexture(`progression-ciel-${o.id}`, { width: TEX_L, height: TEX_H }, scene, true);
    tex.hasAlpha = true;
    const mat = new StandardMaterial(`progression-ciel-${o.id}`, scene);
    mat.disableLighting = true;
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    const plan = MeshBuilder.CreatePlane(`progression-ciel-${o.id}`, { width: 1, height: TEX_H / TEX_L }, scene);
    plan.material = mat;
    plan.parent = racine;
    plan.isPickable = false;
    plan.applyFog = false;
    plan.alwaysSelectAsActiveMesh = true;
    const dessin = o.dessin || ETOILE;
    const t = traits(dessin);
    return {
      id: o.id,
      dessin,
      titre: o.titre,
      plan,
      tex,
      traits: t,
      total: t.reduce((s, x) => s + x.long, 0),
      vu: 0,
      cible: 0,
      fait: false,
      eclat: 0,
      dessine: { vu: -1, nuit: -1, eclat: -1, titre: "", fait: false },
    };
  }

  /** Les places : régulières tout autour, dans l'ordre des id (stable d'une partie à l'autre). */
  function placer() {
    const n = ordre.length;
    if (!n) return;
    const pas = (2 * Math.PI) / n;
    const haut = 2 * DISTANCE * Math.tan(TAILLE / 2);
    // Pas plus large que la place disponible (beaucoup d'objectifs : elles rapetissent).
    const echelle = Math.min(haut * (TEX_L / TEX_H), 0.85 * pas * DISTANCE * Math.cos(HAUTEUR));
    ordre.forEach((c, i) => {
      const a = i * pas;
      const dir = new Vector3(Math.cos(HAUTEUR) * Math.sin(a), Math.sin(HAUTEUR), Math.cos(HAUTEUR) * Math.cos(a));
      c.plan.position.copyFrom(dir.scale(DISTANCE));
      // Tournée vers le centre (on en voit le dos, d'où les deux faces : texte à l'endroit).
      c.plan.rotationQuaternion = Quaternion.FromLookDirectionLH(dir.negate(), Vector3.Up());
      c.plan.scaling.setAll(echelle);
      c.plan.metadata = echelle;
    });
  }

  function dessiner(c: Constellation) {
    const g = c.tex.getContext() as CanvasRenderingContext2D;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, TEX_L, TEX_H);
    g.lineCap = "round";
    g.lineJoin = "round";
    const allume = c.vu * c.total;
    const jour = 1 - nuit;

    const tracer = (largeur: number, couleur: string, parties: "tout" | "allume", flou = 0, flouCouleur = couleur) => {
      g.lineWidth = largeur;
      g.strokeStyle = couleur;
      g.shadowBlur = flou;
      g.shadowColor = flouCouleur;
      let deja = 0;
      for (const t of c.traits) {
        const l = parties === "tout" ? t.long : Math.min(t.long, Math.max(0, allume - deja));
        deja += t.long;
        if (l <= 0) continue;
        g.setLineDash(l >= t.long ? [] : [l, t.long + 10]);
        g.stroke(t.path);
      }
      g.setLineDash([]);
      g.shadowBlur = 0;
    };
    const etoiles = (rayon: number, couleur: string, eteintes: string, flou = 0) => {
      let deja = 0;
      g.shadowColor = couleur;
      for (const t of c.traits) {
        for (const [[x, y], seuil] of [
          [t.debut, deja + 0.001],
          [t.fin, deja + t.long - 0.001],
        ] as const) {
          const on = allume >= seuil;
          g.shadowBlur = on ? flou : 0;
          g.fillStyle = on ? couleur : eteintes;
          g.beginPath();
          g.arc(x, y, on ? rayon : rayon * 0.6, 0, Math.PI * 2);
          g.fill();
        }
        deja += t.long;
      }
      g.shadowBlur = 0;
    };

    g.setTransform(ECHELLE, 0, 0, ECHELLE, MARGE, MARGE);
    // Le jour : craie bleu nuit et or, bien épaisse pour tenir sur le ciel clair.
    if (jour > 0.01) {
      g.globalAlpha = jour;
      tracer(2.4, "rgba(22,32,84,.32)", "tout");
      tracer(5.2, "rgba(16,24,66,.95)", "allume");
      tracer(2.2, c.fait ? "#ffd75e" : "#f0b93c", "allume");
      etoiles(3.2, "#fff2b8", "rgba(22,32,84,.45)");
    }
    // La nuit : or lumineux, avec un halo.
    if (nuit > 0.01) {
      g.globalAlpha = nuit;
      tracer(1.3, "rgba(255,233,168,.22)", "tout");
      tracer(2.6, c.fait ? "#ffe9a8" : "#e8c46a", "allume", 18, "#ffcf5a");
      tracer(0.9, "#fffbea", "allume");
      etoiles(2.6, "#ffffff", "rgba(255,233,168,.35)", 14);
    }
    // L'éclat : quand l'objectif vient de tomber.
    if (c.eclat > 0.01) {
      g.globalAlpha = c.eclat;
      tracer(6, "rgba(255,255,255,.9)", "tout", 40, "#fff3c0");
    }
    g.globalAlpha = 1;

    // Le titre, dessous (deux lignes au plus).
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = "700 40px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    const lignes = couper(g, c.titre, TEX_L - 24).slice(0, 2);
    lignes.forEach((ligne, i) => {
      const y = TEX_L + 26 + i * 46;
      g.lineWidth = 7;
      g.strokeStyle = `rgba(${Math.round(255 * jour)},${Math.round(255 * jour)},${Math.round(255 * jour)},${0.55 - 0.2 * jour})`;
      g.strokeText(ligne, TEX_L / 2, y);
      const fort = c.fait ? 1 : 0.75;
      g.fillStyle = jour > 0.5 ? `rgba(16,24,66,${fort})` : `rgba(255,233,168,${fort})`;
      g.fillText(ligne, TEX_L / 2, y);
    });
    c.tex.update();
    c.dessine = { vu: c.vu, nuit, eclat: c.eclat, titre: c.titre, fait: c.fait };
  }

  function couper(g: CanvasRenderingContext2D, texte: string, largeur: number): string[] {
    const mots = texte.split(/\s+/);
    const lignes: string[] = [];
    let ligne = "";
    for (const m of mots) {
      const essai = ligne ? `${ligne} ${m}` : m;
      if (g.measureText(essai).width > largeur && ligne) {
        lignes.push(ligne);
        ligne = m;
      } else ligne = essai;
    }
    if (ligne) lignes.push(ligne);
    if (lignes.length > 2) lignes[1] = `${lignes[1]!.replace(/\s*\S*$/, "")}…`;
    return lignes;
  }

  // --- À 100 % : le rayon sur l'Île Céleste ; et les étoiles de prestige au-dessus. --------------------
  const ile = ILES.celeste;
  const rayon = MeshBuilder.CreateCylinder("progression-ciel-rayon", { height: 700, diameterTop: 7, diameterBottom: 2.6, tessellation: 24, cap: Mesh.NO_CAP }, scene);
  rayon.position.set(ile.x, ile.y + 350, ile.z);
  const rayonMat = new StandardMaterial("progression-ciel-rayon", scene);
  rayonMat.disableLighting = true;
  rayonMat.emissiveColor = Color3.FromHexString("#ffe9a8");
  rayonMat.alpha = 0;
  rayonMat.alphaMode = 1; // ALPHA_ADD
  rayonMat.backFaceCulling = false;
  rayonMat.fogEnabled = false;
  rayon.material = rayonMat;
  rayon.isPickable = false;
  rayon.isVisible = false;

  const etoile = MeshBuilder.CreateSphere("progression-ciel-prestige", { diameter: 0.9, segments: 8 }, scene);
  const etoileMat = new StandardMaterial("progression-ciel-prestige", scene);
  etoileMat.disableLighting = true;
  etoileMat.emissiveColor = Color3.FromHexString("#fff2b8");
  etoile.material = etoileMat;
  etoile.isPickable = false;
  etoile.isVisible = false;
  etoile.alwaysSelectAsActiveMesh = true;
  etoile.doNotSyncBoundingInfo = true; // toujours dessinée : inutile de recalculer sa boîte quand la couronne tourne
  let prestige = 0;
  const couronne = new TransformNode("progression-ciel-couronne", scene);
  couronne.position.set(ile.x, ile.y + 13, ile.z);
  etoile.parent = couronne;
  function etoilesPrestige(n: number) {
    prestige = Math.min(24, Math.max(0, n));
    etoile.isVisible = prestige > 0;
    if (!prestige) return;
    const mats = new Float32Array(prestige * 16);
    const m = new Matrix();
    for (let i = 0; i < prestige; i++) {
      const a = (i / prestige) * Math.PI * 2;
      const r = prestige === 1 ? 0 : 2.4 + prestige * 0.12;
      Matrix.TranslationToRef(Math.cos(a) * r, Math.sin(i * 1.7) * 0.4, Math.sin(a) * r, m);
      m.copyToArray(mats, i * 16);
    }
    etoile.thinInstanceSetBuffer("matrix", mats, 16, true);
  }

  // --- Mise à jour ---------------------------------------------------------------------------------------
  function etat(e: Etat) {
    const vus = [...e.objectifs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const garde = new Set(vus.map((o) => o.id));
    for (const [id, c] of parId) {
      if (!garde.has(id) || c.dessin !== (vus.find((o) => o.id === id)!.dessin || ETOILE)) {
        c.plan.material?.dispose();
        c.tex.dispose();
        c.plan.dispose();
        parId.delete(id);
      }
    }
    ordre = vus.map((o) => {
      const c = parId.get(o.id) ?? creer(o);
      parId.set(o.id, c);
      c.titre = o.titre;
      c.fait = o.fait;
      c.cible = o.fait ? 1 : o.cible > 0 ? clamp01(o.valeur / o.cible) : 0;
      if (c.cible < c.vu) c.vu = c.cible; // relance : on efface tout de suite
      return c;
    });
    placer();
    complet = e.bouton;
    if (e.prestige !== prestige) etoilesPrestige(e.prestige);
  }

  function eclat(id: string) {
    const c = parId.get(id);
    if (c) c.eclat = 1;
  }

  let budget = 0;
  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    racine.position.copyFrom(camera.globalPosition);
    nuit += (nuitCible - nuit) * Math.min(1, dt * 0.5);

    // Quelques redessins par image au plus (une texture = un envoi à la carte graphique).
    budget = 3;
    const pulse = complet ? 1 + 0.05 * Math.sin(temps * 3) : 1;
    for (const c of ordre) {
      if (c.vu < c.cible) c.vu = Math.min(c.cible, c.vu + VITESSE * dt);
      if (c.eclat > 0) c.eclat = Math.max(0, c.eclat - dt * 0.4);
      const base = (c.plan.metadata as number | undefined) ?? 1;
      c.plan.scaling.setAll(base * pulse * (1 + 0.2 * c.eclat));
      const d = c.dessine;
      const change =
        Math.abs(d.vu - c.vu) > 0.004 || Math.abs(d.nuit - nuit) > 0.04 || Math.abs(d.eclat - c.eclat) > 0.03 || d.titre !== c.titre || d.fait !== c.fait;
      if (change && budget > 0) {
        budget--;
        dessiner(c);
      }
    }

    rayon.isVisible = complet || rayonMat.alpha > 0.01;
    rayonMat.alpha += ((complet ? 0.28 + 0.1 * Math.sin(temps * 2.4) : 0) - rayonMat.alpha) * Math.min(1, dt * 2);
    rayon.rotation.y += dt * 0.4;
    couronne.rotation.y += dt * 0.3;
  });

  return { etat, eclat };
}
