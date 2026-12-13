/**
 * Les murs des Limaçons, côté client : on les voit monter rang par rang, se fissurer sous les
 * coups, s'effriter quand leur temps s'achève, et s'écrouler. Et le fantôme de visée (vert : on
 * peut bâtir ; rouge : non), posé exactement là où le serveur posera le mur (murs.ts, `poser`).
 * Enfin la bave : la traînée luisante que laisse un Limaçon, pour le pister.
 *
 * Le serveur ne synchronise que le composant `mur` (qui l'a bâti, quelle moitié du modèle on
 * montre, s'il s'effrite), son `transform`, son `body` (largeur, hauteur) et sa `vie`.
 */
import {
  type AssetContainer,
  Color3,
  type InstancedMesh,
  LoadAssetContainerAsync,
  type Mesh,
  MeshBuilder,
  PBRMaterial,
  Plane,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../combat/types.js";
import type {} from "../physics/types.js";
import { redresse } from "../physics/planete.js";
import urlMur from "./assets/mur.glb?url";
import type { effets } from "./effets.js";
import { EPAISSEUR, fissures, MODELE_MUR, montee, MONTEE_S, orientation, type Pose, RANGS } from "./murs.js";
import "./types.js";

const CSS_MURS = `
.bt-mur-pv { position:absolute; transform:translate(-50%,-100%); width:74px; height:7px; border-radius:4px; background:#0009; border:1px solid #fff5; overflow:hidden; pointer-events:none; }
.bt-mur-pv i { display:block; height:100%; background:#d8dde2; transition:width .12s; }
.bt-mur-pv.bas i { background:#ff8a5a; }
`;

interface Vue {
  racine: TransformNode;
  /** Le modèle (mis à l'échelle du pan) ; un bloc gris tant que le fichier charge. */
  pied?: TransformNode;
  bloc?: Mesh;
  mats: PBRMaterial[];
  montant?: Mesh;
  largeur: number;
  hauteur: number;
  coupe: number;
  par: string;
  /** Né à ce moment (ms, horloge locale) ; -1 : il était déjà là quand on est arrivé. */
  ne: number;
  rangs: number;
  pv: number;
  max: number;
  secousse: number;
  touche: number;
  barre: HTMLElement;
  haut: Vector3;
  droite: Vector3;
  centre: Vector3;
}

export interface OutilsOuvrages {
  sonEn(p: Vector3, son: string, volume?: number, hauteur?: number): void;
  placer(e: HTMLElement, p: Vector3): void;
  calque: HTMLElement;
}

export function ouvrages(ctx: ClientContext, fx: ReturnType<typeof effets>, o: OutilsOuvrages) {
  const { scene } = ctx;
  const style = document.createElement("style");
  style.textContent = CSS_MURS;
  o.calque.append(style);
  ctx.emit("son:definir", { nom: "bt-parpaing", son: [0.9, 0.05, 150, 0.005, 0.02, 0.09, 4, 1.8, -4, 0, 0, 0, 0, 1.6, 0, 0.3, 0, 0.6, 0.02] });
  ctx.emit("son:definir", { nom: "bt-truelle", son: [0.5, 0.1, 900, 0.01, 0.03, 0.05, 4, 0.6, 0, -30, 0, 0, 0, 2.4, 0, 0, 0, 0.5, 0.01] });
  ctx.emit("son:definir", { nom: "bt-eboulis", son: [1.2, 0.1, 70, 0.02, 0.18, 0.45, 4, 2.6, 0, 0, 0, 0, 0, 2.2, 0, 0.5, 0.1, 0.5, 0.08] });

  const vues = new Map<string, Vue>();
  const debut = performance.now();
  let modele: AssetContainer | undefined;
  /** Les mesures du modèle tel qu'il sort du fichier (son centre, ses dimensions). */
  const mesures = { centre: new Vector3(0, 0, 0), l: MODELE_MUR.l, h: MODELE_MUR.h, e: MODELE_MUR.e };

  const matBloc = new StandardMaterial("bt-mur-bloc", scene);
  matBloc.diffuseColor = Color3.FromHexString("#8d9094");
  matBloc.specularColor = Color3.Black();

  /** Habille un pan du vrai modèle (une copie, avec ses matières à elle : chaque mur a ses plans de coupe). */
  function habiller(v: Vue) {
    if (!modele || v.pied) return;
    const entries = modele.instantiateModelsToScene((n) => `${v.racine.name}-${n}`, true, { doNotInstantiate: true });
    const pied = new TransformNode(`${v.racine.name}-pied`, scene);
    pied.parent = v.racine;
    for (const r of entries.rootNodes) r.parent = pied;
    const part = v.coupe ? 0.5 : 1;
    const sx = v.largeur / (mesures.l * part);
    const sy = v.hauteur / mesures.h;
    const sz = EPAISSEUR / mesures.e;
    pied.scaling.set(sx, sy, sz);
    // Coupé : le milieu du modèle vient au bord du pan (côté fente), le reste dépasse et se fait couper.
    pied.position.set(-mesures.centre.x * sx - (v.coupe * v.largeur) / 2, -mesures.centre.y * sy, -mesures.centre.z * sz);
    const meshes = entries.rootNodes.flatMap((r) => r.getChildMeshes());
    for (const m of meshes) {
      m.isPickable = false;
      m.alwaysSelectAsActiveMesh = true;
      if (m.material instanceof PBRMaterial) {
        // Du parpaing : mat, pas de métal (sans reflets d'environnement, le métal rend noir), et un
        // peu de sa propre couleur en lumière, pour qu'il se lise à l'ombre comme de nuit.
        const mat = m.material;
        mat.metallic = 0;
        mat.roughness = 0.92;
        mat.metallicTexture = null;
        mat.emissiveTexture = mat.albedoTexture;
        mat.emissiveColor.set(0.3, 0.3, 0.3);
        mat.directIntensity = 1.5;
        v.mats.push(mat);
      }
    }
    v.pied = pied;
    v.bloc?.dispose();
    v.bloc = undefined;
    (v as { entries?: typeof entries }).entries = entries;
  }

  LoadAssetContainerAsync(urlMur, scene)
    .then((c) => {
      // On mesure le modèle une fois, posé à l'origine.
      const e = c.instantiateModelsToScene((n) => `bt-mur-mesure-${n}`, false, { doNotInstantiate: true });
      const min = new Vector3(Infinity, Infinity, Infinity);
      const max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const r of e.rootNodes) {
        r.computeWorldMatrix(true);
        for (const m of r.getChildMeshes()) {
          m.computeWorldMatrix(true);
          m.refreshBoundingInfo({});
          const b = m.getBoundingInfo().boundingBox;
          min.minimizeInPlace(b.minimumWorld);
          max.maximizeInPlace(b.maximumWorld);
        }
      }
      e.dispose();
      if (Number.isFinite(min.x) && max.x - min.x > 1e-4) {
        mesures.centre.copyFrom(min.add(max).scaleInPlace(0.5));
        mesures.l = max.x - min.x;
        mesures.h = max.y - min.y;
        mesures.e = max.z - min.z;
      }
      modele = c;
      for (const v of vues.values()) habiller(v);
    })
    .catch((err: unknown) => console.warn("[bestioles] modèle du mur illisible, des blocs gris à la place :", err));

  ctx.component("mur").onAdd((m, id) => {
    try {
      const b = ctx.component("body").get(id);
      const t = ctx.component("transform").get(id);
      const largeur = b?.sx ?? 3.2;
      const hauteur = b?.sy ?? 1.92;
      const racine = new TransformNode(`bt-mur-${id}`, scene);
      racine.rotationQuaternion = new Quaternion();
      const bloc = MeshBuilder.CreateBox(`bt-mur-bloc-${id}`, { width: largeur, height: hauteur, depth: EPAISSEUR }, scene);
      bloc.parent = racine;
      bloc.material = matBloc;
      bloc.isPickable = false;
      const barre = document.createElement("div");
      barre.className = "bt-mur-pv";
      barre.append(document.createElement("i"));
      barre.hidden = true;
      o.calque.append(barre);
      const vie = ctx.component("vie").get(id);
      const now = performance.now();
      const v: Vue = {
        racine,
        bloc,
        mats: [],
        largeur,
        hauteur,
        coupe: m.coupe,
        par: m.par,
        // Déjà là quand on arrive (ou qu'on s'en approche) : pas de montée. On le sait mal : on
        // tient pour neufs ceux qui apparaissent une fois le jeu lancé.
        ne: now - debut < 2500 ? -1 : now,
        rangs: 0,
        pv: vie?.pv ?? 0,
        max: vie?.max ?? 0,
        secousse: 0,
        touche: 0,
        barre,
        haut: new Vector3(0, 1, 0),
        droite: new Vector3(1, 0, 0),
        centre: new Vector3(),
      };
      if (m.coupe) {
        // Le montant de la meurtrière : il ferme la tranche du mur coupé.
        const montant = MeshBuilder.CreateBox(`bt-mur-montant-${id}`, { width: 0.07, height: hauteur, depth: EPAISSEUR * 1.06 }, scene);
        montant.parent = racine;
        montant.position.x = (-m.coupe * largeur) / 2;
        montant.material = matBloc;
        montant.isPickable = false;
        v.montant = montant;
      }
      if (t) poserVue(v, t);
      vues.set(id, v);
      habiller(v);
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });

  function poserVue(v: Vue, t: { x: number; y: number; z: number; qx?: number; qy?: number; qz?: number; qw?: number }) {
    v.centre.set(t.x, t.y, t.z);
    v.racine.rotationQuaternion!.set(t.qx ?? 0, t.qy ?? 0, t.qz ?? 0, t.qw ?? 1);
    Vector3.UpReadOnly.rotateByQuaternionToRef(v.racine.rotationQuaternion!, v.haut);
    Vector3.RightReadOnly.rotateByQuaternionToRef(v.racine.rotationQuaternion!, v.droite);
  }

  /** Un point du mur (a : le long, de -1 à 1 ; b : en hauteur, de 0 à 1), sur sa face. */
  const sur = (v: Vue, a: number, b: number) =>
    v.centre
      .add(v.droite.scale((a * v.largeur) / 2))
      .addInPlace(v.haut.scale((b - 0.5) * v.hauteur));

  /** Montre le mur jusqu'à la part `k` de sa hauteur (0 à 1), et coupe la moitié qu'on ne montre pas. */
  function couper(v: Vue, k: number) {
    const niveau = v.centre.add(v.haut.scale((k - 0.5) * v.hauteur + 0.01));
    const plan = k >= 1 ? null : new Plane(v.haut.x, v.haut.y, v.haut.z, -Vector3.Dot(v.haut, niveau));
    let cote: Plane | null = null;
    if (v.coupe) {
      // On cache ce qui dépasse du pan, du côté de la fente.
      const n = v.droite.scale(-v.coupe);
      const bord = v.centre.add(n.scale(v.largeur / 2));
      cote = new Plane(n.x, n.y, n.z, -Vector3.Dot(n, bord));
    }
    for (const m of v.mats) {
      m.clipPlane = plan;
      m.clipPlane2 = cote;
    }
    if (v.bloc) {
      v.bloc.scaling.y = Math.max(0.001, k);
      v.bloc.position.y = (-(1 - k) * v.hauteur) / 2;
    }
    if (v.montant) {
      v.montant.scaling.y = Math.max(0.001, k);
      v.montant.position.y = (-(1 - k) * v.hauteur) / 2;
    }
  }

  function poussiere(v: Vue, rang: number, force = 1) {
    const b = (rang - 0.5) / RANGS;
    for (let i = 0; i < 3; i++) fx.jaillir(sur(v, -0.8 + i * 0.8, b), "#c9c5bd", 2, { vitesse: 1.3 * force, duree: 0.45, taille: 0.1, gravite: 2.5 });
  }

  /** L'écroulement : les rangs tombent un à un dans la poussière. */
  function ecrouler(v: Vue) {
    v.barre.remove();
    const depart = Math.max(1, v.rangs);
    let fait = depart;
    o.sonEn(v.centre, "bt-eboulis", 0.9, v.hauteur < 1.5 ? 1.3 : 1);
    fx.animer(
      0.42,
      (k) => {
        const reste = Math.ceil(depart * (1 - k));
        while (fait > reste) {
          poussiere(v, fait, 2);
          for (let i = 0; i < 2; i++) fx.jaillir(sur(v, Math.random() * 1.8 - 0.9, (fait - 0.5) / RANGS), "#77797d", 2, { vitesse: 3.2, duree: 0.7, taille: 0.15, gravite: 11 });
          fait--;
        }
        couper(v, reste / RANGS - 0.001);
        v.racine.position.copyFrom(v.centre).addInPlace(v.droite.scale(Math.sin(k * 60) * 0.03));
      },
      () => {
        (v as { entries?: { dispose(): void } }).entries?.dispose();
        for (const m of v.mats) m.dispose();
        v.pied?.dispose();
        v.bloc?.dispose();
        v.montant?.dispose();
        v.racine.dispose();
      },
    );
  }

  ctx.component("mur").onRemove((_m, id) => {
    const v = vues.get(id);
    if (!v) return;
    vues.delete(id);
    try {
      ecrouler(v);
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });

  // --- Le fantôme de visée --------------------------------------------------------------------------
  const matFantome = new StandardMaterial("bt-mur-fantome", scene);
  matFantome.diffuseColor = Color3.Black();
  matFantome.specularColor = Color3.Black();
  matFantome.disableLighting = true;
  matFantome.alpha = 0.3;
  matFantome.backFaceCulling = false;
  const fantomes: Mesh[] = [];
  const VERT = Color3.FromHexString("#7dff8a");
  const ROUGE = Color3.FromHexString("#ff5a4a");
  function fantome(poses: readonly Pose[] | undefined, ok: boolean, now: number) {
    const n = poses?.length ?? 0;
    while (fantomes.length < n) {
      const m = MeshBuilder.CreateBox(`bt-mur-fantome-${fantomes.length}`, { size: 1 }, scene);
      m.material = matFantome;
      m.isPickable = false;
      m.rotationQuaternion = new Quaternion();
      m.enableEdgesRendering();
      m.edgesWidth = 5;
      fantomes.push(m);
    }
    const c = ok ? VERT : ROUGE;
    matFantome.emissiveColor = c;
    matFantome.alpha = 0.22 + 0.08 * Math.sin(now / 130);
    fantomes.forEach((m, i) => {
      const p = poses?.[i];
      m.setEnabled(!!p);
      if (!p) return;
      const q = orientation(p.haut, p.cap);
      m.position.set(p.centre.x, p.centre.y, p.centre.z);
      m.rotationQuaternion!.set(q.x, q.y, q.z, q.w);
      m.scaling.set(p.pan.largeur, p.pan.hauteur, EPAISSEUR);
      m.edgesColor.set(c.r, c.g, c.b, 0.95);
    });
  }

  // --- La bave ----------------------------------------------------------------------------------------
  const sourceBave = MeshBuilder.CreateDisc("bt-bave", { radius: 0.5, tessellation: 14 }, scene);
  const matBave = new StandardMaterial("bt-bave", scene);
  matBave.diffuseColor = Color3.FromHexString("#b9c95a");
  matBave.emissiveColor = Color3.FromHexString("#3d4a16");
  matBave.specularColor = new Color3(0.5, 0.5, 0.4);
  matBave.specularPower = 90;
  matBave.alpha = 0.5;
  matBave.backFaceCulling = false;
  matBave.zOffset = -2;
  sourceBave.material = matBave;
  sourceBave.isPickable = false;
  sourceBave.position.set(0, -20000, 0);
  const flaques: Array<{ m: InstancedMesh; fin: number; taille: number }> = [];
  const libres: InstancedMesh[] = [];
  const FLAQUES_MAX = 160;
  const qb = { x: 0, y: 0, z: 0, w: 1 };
  const aPlat = Quaternion.RotationAxis(Vector3.RightReadOnly, Math.PI / 2);
  /** Une flaque de bave au sol (`up` : le haut local), qui sèche en `duree` s. */
  function bave(p: Vector3, up: Vector3, duree: number, taille = 0.34) {
    if (flaques.length >= FLAQUES_MAX) {
      const vieille = flaques.shift()!;
      vieille.m.setEnabled(false);
      libres.push(vieille.m);
    }
    const m = libres.pop() ?? sourceBave.createInstance(`bt-bave-${flaques.length}`);
    m.isPickable = false;
    m.setEnabled(true);
    m.rotationQuaternion ??= new Quaternion();
    redresse(up, qb);
    m.rotationQuaternion.set(qb.x, qb.y, qb.z, qb.w).multiplyInPlace(aPlat);
    m.position.copyFrom(p).addInPlace(up.scale(0.035));
    const t = taille * (0.8 + Math.random() * 0.5);
    m.scaling.set(t, t * (0.7 + Math.random() * 0.4), 1);
    flaques.push({ m, fin: performance.now() + duree * 1000, taille: t });
  }

  return {
    fantome,
    bave,
    /** Le dernier pan qu'a fait bâtir ce joueur, s'il est encore en train de monter : de quoi y envoyer son compagnon. */
    enChantier(par: string, now: number): { de: Vector3; a: Vector3; k: number; haut: Vector3 } | undefined {
      let mieux: Vue | undefined;
      for (const v of vues.values()) if (v.par === par && v.ne > 0 && now - v.ne < (MONTEE_S + 0.35) * 1000 && (!mieux || v.ne > mieux.ne || (v.ne === mieux.ne && v.coupe < mieux.coupe))) mieux = v;
      if (!mieux) return undefined;
      const pied = (a: number) => sur(mieux, a, 0).addInPlace(mieux.haut.scale(0.22));
      return { de: pied(-0.9), a: pied(0.9), k: Math.min(1, (now - mieux.ne) / (MONTEE_S * 1000)), haut: mieux.haut };
    },
    maj(dt: number, now: number) {
      const vies = ctx.component("vie");
      for (const [id, v] of vues) {
        const t = ctx.component("transform").get(id);
        const m = ctx.component("mur").get(id);
        if (t) poserVue(v, t);
        // La montée, rang par rang : un choc sourd et de la poussière à chacun.
        const mo = v.ne < 0 ? { rangs: RANGS, k: 1 } : montee((now - v.ne) / 1000);
        while (v.rangs < mo.rangs) {
          v.rangs++;
          if (v.ne > 0) {
            poussiere(v, v.rangs);
            o.sonEn(v.centre, "bt-parpaing", 0.8, 0.85 + v.rangs * 0.09);
            if (v.rangs === 1) o.sonEn(v.centre, "bt-truelle", 0.6, 1);
            v.secousse = 0.6;
          }
        }
        couper(v, mo.k);
        // Les coups : il tremble, des éclats sautent, sa barre de vie se montre un instant.
        const vie = vies.get(id);
        if (vie) {
          if (vie.pv < v.pv) {
            v.secousse = 1;
            v.touche = now;
            const p = sur(v, Math.random() * 1.6 - 0.8, 0.25 + Math.random() * 0.6);
            fx.jaillir(p, "#8d9094", 5, { vitesse: 3, duree: 0.5, taille: 0.11, gravite: 10 });
            fx.jaillir(p, "#d8d4cc", 3, { vitesse: 1.2, duree: 0.4, taille: 0.09, gravite: 1 });
            o.sonEn(v.centre, "bt-parpaing", 0.55, 1.5 + Math.random() * 0.3);
          }
          v.pv = vie.pv;
          v.max = vie.max;
          // Fissuré : il s'assombrit.
          const f = fissures(vie.pv, vie.max);
          const teinte = f === 0 ? 1 : f === 1 ? 0.78 : 0.56;
          for (const mat of v.mats) mat.albedoColor.set(teinte, teinte * (f === 2 ? 0.92 : 1), teinte * (f === 2 ? 0.9 : 1));
        }
        const montre = v.max > 0 && now - v.touche < 2200 && v.pv < v.max;
        if (montre) {
          const i = v.barre.firstElementChild as HTMLElement;
          i.style.width = `${Math.max(0, Math.min(100, (100 * v.pv) / v.max))}%`;
          v.barre.classList.toggle("bas", v.pv < v.max * 0.33);
          o.placer(v.barre, sur(v, 0, 1).addInPlace(v.haut.scale(0.3)));
        } else v.barre.hidden = true;
        // Il s'effrite : de la poussière coule du sommet, il frémit.
        if (m?.effrite) {
          if (Math.random() < dt * 9) fx.jaillir(sur(v, Math.random() * 1.9 - 0.95, 0.5 + Math.random() * 0.5), "#b9b5ad", 1, { vitesse: 0.4, duree: 0.7, taille: 0.09, gravite: 6 });
          v.secousse = Math.max(v.secousse, 0.25);
        }
        v.secousse = Math.max(0, v.secousse - dt * 5);
        const s = v.secousse * 0.035;
        v.racine.position.copyFrom(v.centre).addInPlace(v.droite.scale(Math.sin(now / 17) * s)).addInPlace(v.haut.scale(Math.cos(now / 23) * s * 0.5));
      }
      // La bave sèche : elle rétrécit sur ses dernières secondes.
      for (let i = flaques.length - 1; i >= 0; i--) {
        const f = flaques[i]!;
        const reste = (f.fin - now) / 1000;
        if (reste <= 0) {
          f.m.setEnabled(false);
          libres.push(f.m);
          flaques.splice(i, 1);
        } else if (reste < 4) {
          const k = reste / 4;
          f.m.scaling.x = f.taille * k;
          f.m.scaling.y = f.taille * k;
        }
      }
    },
  };
}
