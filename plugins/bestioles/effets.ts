/**
 * Les effets de la capture, côté client : la matière des bulles de savon (irisée, transparente
 * au centre, brillante sur les bords), des éclats qui jaillissent et retombent, des anneaux qui
 * s'étendent, des mots qui montent au-dessus de l'action (« Parfait ! », « Raté »).
 *
 * Tout est fait de formes simples et d'instances : une volée d'éclats ne coûte qu'un appel de
 * dessin par couleur.
 */
import { Color3, FresnelParameters, type InstancedMesh, type Mesh, MeshBuilder, Quaternion, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { haut, redresse } from "../physics/planete.js";

interface Eclat {
  m: InstancedMesh;
  v: Vector3;
  up: Vector3;
  t: number;
  duree: number;
  taille: number;
  gravite: number;
}

interface Anim {
  t: number;
  duree: number;
  maj: (k: number, dt: number) => void;
  fin: () => void;
}

interface Mot {
  el: HTMLElement;
  pos: Vector3;
  t: number;
  duree: number;
}

export type Projeter = (p: Vector3) => { x: number; y: number; devant: boolean };

export function effets(scene: Scene, calque: HTMLElement, projeter: Projeter) {
  // --- La bulle de savon ---------------------------------------------------------------------------
  const savon = new StandardMaterial("bt-savon", scene);
  savon.diffuseColor = new Color3(0.78, 0.9, 1);
  savon.specularColor = new Color3(1, 1, 1);
  savon.specularPower = 90;
  savon.alpha = 0.4;
  savon.emissiveColor = new Color3(0.05, 0.08, 0.12);
  savon.emissiveFresnelParameters = new FresnelParameters({ bias: 0.1, power: 2.4, leftColor: new Color3(0.85, 0.75, 1), rightColor: Color3.Black() });
  savon.opacityFresnelParameters = new FresnelParameters({ bias: 0.08, power: 2.2, leftColor: Color3.White(), rightColor: new Color3(0.1, 0.1, 0.1) });
  /** Une bulle scellée brille : sa propre matière, plus chaude. */
  const savonOr = savon.clone("bt-savon-or");
  savonOr.emissiveFresnelParameters = new FresnelParameters({ bias: 0.2, power: 1.6, leftColor: new Color3(1, 0.9, 0.5), rightColor: new Color3(0.2, 0.15, 0) });

  function bulle(nom: string, diametre = 1, or = false): Mesh {
    const m = MeshBuilder.CreateSphere(nom, { diameter: diametre, segments: 20 }, scene);
    m.material = or ? savonOr : savon;
    m.isPickable = false;
    m.rotationQuaternion = new Quaternion();
    return m;
  }

  // --- Éclats ----------------------------------------------------------------------------------------
  const sources = new Map<string, Mesh>();
  const source = (couleur: string) => {
    let s = sources.get(couleur);
    if (!s) {
      s = MeshBuilder.CreateSphere(`bt-eclat-${couleur}`, { diameter: 1, segments: 6 }, scene);
      const mat = new StandardMaterial(`bt-eclat-${couleur}`, scene);
      mat.emissiveColor = Color3.FromHexString(couleur);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.disableLighting = true;
      s.material = mat;
      s.isPickable = false;
      s.position.set(0, -20000, 0);
      sources.set(couleur, s);
    }
    return s;
  };
  const eclats: Eclat[] = [];
  const tmpU = { x: 0, y: 0, z: 0 };
  const tmp = new Vector3();
  /**
   * `n` éclats jaillissent de `pos` : `vitesse` (m/s), vers le haut local surtout si `monte` est
   * grand, retombent selon `gravite` (m/s²), rétrécissent en `duree` s.
   */
  function jaillir(pos: Vector3, couleur: string, n: number, o: { vitesse?: number; duree?: number; taille?: number; gravite?: number; monte?: number } = {}) {
    const { vitesse = 4, duree = 0.7, taille = 0.12, gravite = 9, monte = 0.6 } = o;
    haut(pos.x, pos.y, pos.z, tmpU);
    const up = new Vector3(tmpU.x, tmpU.y, tmpU.z);
    const src = source(couleur);
    for (let i = 0; i < n; i++) {
      if (eclats.length > 400) eclats.shift()!.m.dispose();
      const m = src.createInstance("bt-eclat");
      m.isPickable = false;
      m.position.copyFrom(pos);
      // Une direction au hasard, penchée vers le haut.
      const v = new Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (v.lengthSquared() < 1e-4) v.set(0, 1, 0);
      v.normalize().addInPlace(up.scale(monte)).normalize().scaleInPlace(vitesse * (0.5 + Math.random() * 0.7));
      // À sa taille dès sa naissance : né après le passage de `maj` (dans une animation), il serait
      // dessiné une image entière à la taille de sa source, une boule d'un mètre.
      const t = taille * (0.6 + Math.random() * 0.8);
      m.scaling.setAll(t);
      eclats.push({ m, v, up, t: 0, duree: duree * (0.7 + Math.random() * 0.6), taille: t, gravite });
    }
  }

  // --- Anneaux, animations libres ------------------------------------------------------------------
  const anims: Anim[] = [];
  function animer(duree: number, maj: Anim["maj"], fin: Anim["fin"] = () => {}) {
    anims.push({ t: 0, duree, maj, fin });
  }
  function anneau(pos: Vector3, couleur: string, rayon: number, duree = 0.7, epaisseur = 0.08) {
    const mesh = MeshBuilder.CreateTorus("bt-anneau", { diameter: 1, thickness: epaisseur, tessellation: 48 }, scene);
    const mat = new StandardMaterial("bt-anneau", scene);
    mat.emissiveColor = Color3.FromHexString(couleur);
    mat.disableLighting = true;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.position.copyFrom(pos);
    haut(pos.x, pos.y, pos.z, tmpU);
    const q = redresse(tmpU, { x: 0, y: 0, z: 0, w: 1 });
    mesh.rotationQuaternion = new Quaternion(q.x, q.y, q.z, q.w);
    animer(
      duree,
      (k) => {
        const e = 1 - (1 - k) * (1 - k);
        mesh.scaling.set(0.3 + e * rayon * 2, 1, 0.3 + e * rayon * 2);
        mat.alpha = 1 - k;
      },
      () => {
        mesh.dispose();
        mat.dispose();
      },
    );
  }

  // --- Traçantes et éclairs de bouche (les chiens) -----------------------------------------------
  const sourceTrait = MeshBuilder.CreateCylinder("bt-trait", { diameter: 1, height: 1, tessellation: 6 }, scene);
  const matTrait = new StandardMaterial("bt-trait", scene);
  matTrait.emissiveColor = Color3.FromHexString("#ffd98a");
  matTrait.diffuseColor = Color3.Black();
  matTrait.specularColor = Color3.Black();
  matTrait.disableLighting = true;
  matTrait.alpha = 0.85;
  sourceTrait.material = matTrait;
  sourceTrait.isPickable = false;
  sourceTrait.position.set(0, -20000, 0);
  const axeY = new Vector3(0, 1, 0);
  /** Une traçante, de `de` à `a` : un trait de lumière qui file et s'éteint en `duree` s. */
  function trait(de: Vector3, a: Vector3, epaisseur = 0.035, duree = 0.09) {
    const d = a.subtract(de);
    const l = d.length();
    if (l < 0.05) return;
    const m = sourceTrait.createInstance("bt-trait");
    m.isPickable = false;
    m.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(axeY, d.scale(1 / l), m.rotationQuaternion);
    const dir = d.scale(1 / l);
    // Un trait plus court que le chemin, qui avance du canon vers l'impact.
    const long = Math.min(l, 2.5 + l * 0.25);
    animer(
      duree,
      (k) => {
        const tete = Math.min(l, l * k * 1.6 + long * 0.5);
        const queue = Math.max(0, tete - long);
        m.position.copyFrom(de).addInPlace(dir.scale((tete + queue) / 2));
        m.scaling.set(epaisseur * (1 - k * 0.5), Math.max(0.01, tete - queue), epaisseur * (1 - k * 0.5));
      },
      () => m.dispose(),
    );
  }
  /** Un éclair de bouche : une boule de lumière qui gonfle et disparaît, des étincelles. */
  function eclair(pos: Vector3, taille = 0.28) {
    const m = source("#fff1b0").createInstance("bt-eclair");
    m.isPickable = false;
    m.position.copyFrom(pos);
    animer(
      0.06,
      (k) => m.scaling.setAll(taille * (0.6 + k * 0.8) * (1 - k * 0.6)),
      () => m.dispose(),
    );
  }

  // --- Mots qui montent ------------------------------------------------------------------------------
  const mots: Mot[] = [];
  function mot(pos: Vector3, texte: string, classe = "", duree = 1.2) {
    const e = document.createElement("div");
    e.className = `bt-mot ${classe}`;
    e.textContent = texte;
    calque.append(e);
    mots.push({ el: e, pos: pos.clone(), t: 0, duree });
  }

  function maj(dt: number) {
    for (let i = eclats.length - 1; i >= 0; i--) {
      const e = eclats[i]!;
      e.t += dt;
      const k = e.t / e.duree;
      if (k >= 1) {
        e.m.dispose();
        eclats.splice(i, 1);
        continue;
      }
      e.v.subtractInPlace(e.up.scaleToRef(e.gravite * dt, tmp));
      e.v.scaleInPlace(1 - Math.min(0.5, dt * 1.5));
      e.m.position.addInPlace(e.v.scaleToRef(dt, tmp));
      e.m.scaling.setAll(e.taille * (1 - k * k));
    }
    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i]!;
      a.t += dt;
      const k = Math.min(1, a.t / a.duree);
      a.maj(k, dt);
      if (k >= 1) {
        anims.splice(i, 1);
        a.fin();
      }
    }
    for (let i = mots.length - 1; i >= 0; i--) {
      const m = mots[i]!;
      m.t += dt;
      const k = m.t / m.duree;
      if (k >= 1) {
        m.el.remove();
        mots.splice(i, 1);
        continue;
      }
      const s = projeter(m.pos);
      m.el.hidden = !s.devant;
      // Il apparaît en grossissant, monte, puis s'efface.
      const pop = Math.min(1, m.t / 0.12);
      m.el.style.transform = `translate(-50%, calc(-100% - ${k * 46}px)) scale(${0.6 + 0.4 * pop + (k < 0.15 ? 0.15 * Math.sin((k / 0.15) * Math.PI) : 0)})`;
      m.el.style.left = `${s.x}px`;
      m.el.style.top = `${s.y}px`;
      m.el.style.opacity = String(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
    }
  }

  return { savon, savonOr, bulle, jaillir, anneau, animer, mot, maj, trait, eclair };
}

export type Effets = ReturnType<typeof effets>;
