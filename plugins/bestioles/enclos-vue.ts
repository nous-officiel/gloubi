/**
 * L'enclos du Village, côté client : une barrière ronde, son panneau, et dedans les bestioles
 * que TU ne portes pas sur toi (chacun y voit les siennes : c'est du décor, le serveur ne sait
 * que la liste). Tout près, E ouvre le panneau où l'on compose son équipe de trois.
 */
import { Color3, DynamicTexture, type InstancedMesh, MeshBuilder, Quaternion, StandardMaterial, type TransformNode, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { haut, redresse } from "../physics/planete.js";
import { echelleCompagnon } from "./compagnon.js";
import { ENCLOS_PORTEE, ENCLOS_R, pointEnclos } from "./enclos.js";
import { type Collection, EQUIPE_MAX, type Espece, FAMILLES, FLANE, formeDe, niveauLien, PAR_CLE, reserveDe, SAUVAGES } from "./especes.js";
import { anime, type atelier, type Modele } from "./modeles.js";
import { etoiles } from "./roue.js";

const CSS_ENCLOS = `
.bt-enclos-nom { position:absolute; transform:translate(-50%,-100%); padding:4px 12px; border-radius:10px; background:#3a2a12e6; color:#ffe9c2;
  font:700 13px system-ui, sans-serif; white-space:nowrap; pointer-events:none; border:1px solid #e0b26a; }
.bt-enclos-nom kbd { padding:0 5px; border-radius:3px; background:#ffe9c2; color:#3a2a12; font:700 12px ui-monospace, monospace; }
.bt-enclos h3 { margin:14px 0 6px; font-size:15px; color:#2f6b1f; }
.bt-enclos .bt-grille { grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); }
.bt-enclos .vide { display:flex; align-items:center; justify-content:center; min-height:96px; border-style:dashed; color:#8a9585; font-size:13px; text-align:center; }
.bt-enclos button[disabled] { opacity:.5; cursor:default; }
.bt-enclos .rang { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

export interface OutilsEnclos {
  fab: ReturnType<typeof atelier>;
  racine: HTMLElement;
  calque: HTMLElement;
  placer(e: HTMLElement, p: Vector3): void;
  son(s: string, sur?: string, volume?: number, hauteur?: number): void;
  collection(): Collection;
  equipe(): string[];
  liens(): Collection;
  /** Une autre fenêtre du plugin est ouverte (bestiaire, roue, visée) : E ne fait rien. */
  occupe(): boolean;
}

/** Une pensionnaire : elle flâne dans l'enclos (dx, dz depuis son centre, sur la carte). */
interface Pensionnaire {
  e: Espece;
  m: Modele;
  x: number;
  z: number;
  cap: number;
  vitesse: number;
  pause: number;
}

export function enclosVue(ctx: ClientContext, o: OutilsEnclos) {
  const { scene } = ctx;
  const style = el("style");
  style.textContent = CSS_ENCLOS;
  const nom = el("div", "bt-enclos-nom");
  nom.hidden = true;
  o.calque.append(style, nom);
  const fen = el("div", "bt-fen bt-enclos");
  fen.hidden = true;
  o.racine.append(fen);

  const u = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0, w: 1 };
  const centre = pointEnclos(0, 0, new Vector3());
  /** Pose un nœud sur le sol de l'enclos, droit, tourné de `cap` (rad, autour du haut local). */
  const qCap = new Quaternion();
  function poser(n: TransformNode, dx: number, dz: number, dessus: number, cap: number) {
    pointEnclos(dx, dz, n.position, dessus);
    haut(n.position.x, n.position.y, n.position.z, u);
    redresse(u, q);
    n.rotationQuaternion ??= new Quaternion();
    n.rotationQuaternion.set(q.x, q.y, q.z, q.w);
    Quaternion.RotationAxisToRef(Vector3.UpReadOnly, cap, qCap);
    n.rotationQuaternion.multiplyInPlace(qCap);
  }

  // --- Le décor : un sol de paille, des poteaux, deux lisses, un portillon ouvert, un panneau ---------
  const bois = new StandardMaterial("bt-enclos-bois", scene);
  bois.diffuseColor = Color3.FromHexString("#8a5a2e");
  bois.specularColor = Color3.Black();
  const paille = new StandardMaterial("bt-enclos-paille", scene);
  paille.diffuseColor = Color3.FromHexString("#d9c078");
  paille.specularColor = Color3.Black();
  paille.zOffset = -1;
  const sol = MeshBuilder.CreateDisc("bt-enclos-sol", { radius: ENCLOS_R - 0.15, tessellation: 40 }, scene);
  sol.material = paille;
  sol.isPickable = false;
  poser(sol, 0, 0, 0.07, 0);
  sol.rotationQuaternion!.multiplyInPlace(Quaternion.RotationAxis(Vector3.RightReadOnly, Math.PI / 2));
  const poteau = MeshBuilder.CreateCylinder("bt-enclos-poteau", { diameter: 0.2, height: 1.25, tessellation: 8 }, scene);
  poteau.material = bois;
  poteau.isPickable = false;
  poteau.position.set(0, -20000, 0);
  const N = 16;
  const pas = (Math.PI * 2) / N;
  const corde = 2 * ENCLOS_R * Math.sin(pas / 2);
  const lisse = MeshBuilder.CreateBox("bt-enclos-lisse", { width: corde, height: 0.1, depth: 0.06 }, scene);
  lisse.material = bois;
  lisse.isPickable = false;
  lisse.position.set(0, -20000, 0);
  // Le portillon regarde vers la place du Village (elle est du côté +x, -z de l'enclos).
  const PORTE = Math.round((Math.atan2(-19.9, 23.7) / pas + N) % N);
  for (let i = 0; i < N; i++) {
    const a = i * pas;
    const p: InstancedMesh = poteau.createInstance(`bt-enclos-poteau-${i}`);
    p.isPickable = false;
    poser(p, Math.cos(a) * ENCLOS_R, Math.sin(a) * ENCLOS_R, 0.6, 0);
    if (i === PORTE) continue; // entre ce poteau et le suivant : le portillon, ouvert
    const am = a + pas / 2;
    for (const h of [0.5, 0.95]) {
      const l: InstancedMesh = lisse.createInstance(`bt-enclos-lisse-${i}-${h}`);
      l.isPickable = false;
      // La lisse est tangente au cercle : sa largeur (x local) le long de (-sin, cos) sur la carte.
      poser(l, Math.cos(am) * ENCLOS_R * Math.cos(pas / 2), Math.sin(am) * ENCLOS_R * Math.cos(pas / 2), h, -am - Math.PI / 2);
    }
  }
  // Le panneau, à côté du portillon.
  const ap = (PORTE + 1.5) * pas;
  const pied = MeshBuilder.CreateCylinder("bt-enclos-pied", { diameter: 0.14, height: 2.3, tessellation: 8 }, scene);
  pied.material = bois;
  pied.isPickable = false;
  poser(pied, Math.cos(ap) * (ENCLOS_R + 0.9), Math.sin(ap) * (ENCLOS_R + 0.9), 1.15, 0);
  const planche = MeshBuilder.CreatePlane("bt-enclos-planche", { width: 2.2, height: 0.9, sideOrientation: 2 }, scene);
  const matPlanche = new StandardMaterial("bt-enclos-planche", scene);
  try {
    const tex = new DynamicTexture("bt-enclos-texte", { width: 512, height: 210 }, scene, true);
    const g = tex.getContext() as unknown as CanvasRenderingContext2D;
    g.fillStyle = "#a8743a";
    g.fillRect(0, 0, 512, 210);
    g.strokeStyle = "#5a3a18";
    g.lineWidth = 12;
    g.strokeRect(6, 6, 500, 198);
    g.fillStyle = "#fff3d6";
    g.textAlign = "center";
    g.font = "900 84px system-ui, sans-serif";
    g.fillText("ENCLOS", 256, 104);
    g.font = "700 34px system-ui, sans-serif";
    g.fillText("3 sur toi, les autres ici", 256, 164);
    tex.update();
    matPlanche.diffuseTexture = tex;
    matPlanche.emissiveColor = new Color3(0.35, 0.35, 0.35);
  } catch {
    matPlanche.diffuseColor = Color3.FromHexString("#a8743a");
  }
  matPlanche.specularColor = Color3.Black();
  planche.material = matPlanche;
  planche.isPickable = false;
  // Face à ceux qui arrivent de la place.
  poser(planche, Math.cos(ap) * (ENCLOS_R + 0.9), Math.sin(ap) * (ENCLOS_R + 0.9), 1.95, Math.atan2(23.7, -19.9));

  // --- Les pensionnaires ------------------------------------------------------------------------------
  let pensionnaires: Pensionnaire[] = [];
  let cleReserve = "";
  const PENSIONNAIRES_MAX = 8;
  function peupler() {
    const col = o.collection();
    const reserve = reserveDe(col, o.equipe());
    const cle = reserve.map((c) => formeDe(PAR_CLE.get(c)!, col)?.cle).join(",");
    if (cle === cleReserve) return;
    cleReserve = cle;
    for (const p of pensionnaires) o.fab.detruire(p.m);
    pensionnaires = [];
    for (const c of reserve.slice(0, PENSIONNAIRES_MAX)) {
      const e = formeDe(PAR_CLE.get(c)!, col);
      if (!e) continue;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * (ENCLOS_R - 1.6);
      pensionnaires.push({ e, m: o.fab.creer(e.cle), x: Math.cos(a) * r, z: Math.sin(a) * r, cap: Math.random() * 6.28, vitesse: 0, pause: Math.random() * 3 });
    }
  }
  function flaner(p: Pensionnaire, dt: number, t: number) {
    p.pause -= dt;
    if (p.pause <= 0) {
      // Un nouveau cap, ou une pause.
      p.cap += (Math.random() - 0.5) * 2.2;
      p.pause = 1.5 + Math.random() * 3.5;
      p.vitesse = Math.random() < 0.4 ? 0 : 0.25 + Math.random() * 0.35;
    }
    const limite = ENCLOS_R - 1.1 - Math.min(1, p.e.taille * 0.5);
    const x = p.x + Math.sin(p.cap) * p.vitesse * dt;
    const z = p.z + Math.cos(p.cap) * p.vitesse * dt;
    if (Math.hypot(x, z) > limite) p.cap = Math.atan2(-p.x, -p.z) + (Math.random() - 0.5) * 0.8; // la barrière : demi-tour vers le milieu
    else {
      p.x = x;
      p.z = z;
    }
    // Les grosses (le Ronflaon) restent couchées au milieu, les volantes volettent.
    const echelle = echelleCompagnon(p.e.taille) * 0.95;
    const vol = p.e.vol > 0 ? p.e.vol * 0.7 + Math.sin(t * 2 + p.m.phase) * 0.12 : 0;
    poser(p.m.racine, p.x, p.z, vol, p.cap);
    anime(p.m, t, p.e.cle === "ronflaon" ? 3 : FLANE, p.e.cle === "ronflaon" ? 0 : p.vitesse, echelle);
  }

  // --- Le panneau : composer son équipe -------------------------------------------------------------
  let rendu = "";
  function carte(e: Espece, niveau: number, bouton: HTMLButtonElement, note = ""): HTMLElement {
    const c = el("div", "bt-carte");
    const tete = el("div", "bt-tete");
    const blob = el("div", "bt-blob");
    blob.style.background = e.couleur;
    const titre = el("div");
    const fam = el("span", "bt-fam", FAMILLES[e.famille].nom);
    fam.style.background = FAMILLES[e.famille].couleur;
    const et = el("span", "bt-etoiles");
    et.innerHTML = etoiles(niveau);
    const sous = el("div");
    sous.append(fam, document.createTextNode(" "), et);
    titre.append(el("b", "", e.nom), sous);
    tete.append(blob, titre);
    const pv = el("div", "bt-pouvoir");
    pv.append(el("b", "", `${e.pouvoir.nom} `), document.createTextNode(`(${e.pouvoir.recharge} s)`));
    c.append(tete, pv);
    if (note) c.append(el("div", "bt-bonus", note));
    c.append(bouton);
    return c;
  }
  function dessiner() {
    const col = o.collection();
    const eq = o.equipe();
    const liens = o.liens();
    const cle = `${JSON.stringify(col)}|${eq.join(",")}|${JSON.stringify(liens)}`;
    if (cle === rendu) return;
    rendu = cle;
    fen.replaceChildren();
    const fermer = el("button", "bt-fermer", "×");
    fermer.onclick = () => (fen.hidden = true);
    fen.append(fermer, el("h2", "", "L'enclos"), el("div", "sous", `Tu portes ${EQUIPE_MAX} bestioles sur toi (celles de la roue, B maintenu). Les autres t'attendent ici, et tu changes d'équipe quand tu veux en repassant.`));
    const niveau = (base: Espece) => niveauLien(liens[base.cle] ?? 0, !!formeDe(base, col));
    fen.append(el("h3", "", `Sur toi (${eq.length}/${EQUIPE_MAX})`));
    const rang = el("div", "rang");
    for (let i = 0; i < EQUIPE_MAX; i++) {
      const base = eq[i] ? PAR_CLE.get(eq[i]!) : undefined;
      const e = base ? formeDe(base, col) : undefined;
      if (!base || !e) {
        rang.append(el("div", "bt-carte vide", "place libre"));
        continue;
      }
      const b = el("button", "", "Laisser à l'enclos");
      b.onclick = () => {
        ctx.send("equipe", { equipe: eq.filter((c) => c !== base.cle) });
        o.son("fermer", undefined, 0.3, 1.1);
      };
      rang.append(carte(e, niveau(base), b));
    }
    fen.append(rang);
    const reserve = reserveDe(col, eq);
    fen.append(el("h3", "", `À l'enclos (${reserve.length})`));
    if (!reserve.length) {
      const total = SAUVAGES.filter((e) => formeDe(e, col)).length;
      fen.append(el("div", "bt-aide", total <= EQUIPE_MAX ? "Personne pour l'instant : tes prochaines captures viendront ici une fois ton équipe pleine." : "Personne : toute ta ménagerie est sur toi."));
    } else {
      const grille = el("div", "bt-grille");
      for (const cleBase of reserve) {
        const base = PAR_CLE.get(cleBase)!;
        const e = formeDe(base, col)!;
        const plein = eq.length >= EQUIPE_MAX;
        const b = el("button", "", plein ? "Équipe pleine" : "Prendre avec moi");
        b.disabled = plein;
        b.onclick = () => {
          ctx.send("equipe", { equipe: [...eq, base.cle] });
          o.son("declic", undefined, 0.5, 1.2);
        };
        grille.append(carte(e, niveau(base), b, plein ? "Libère d'abord une place." : ""));
      }
      fen.append(grille);
    }
  }

  let pres = false;
  addEventListener("keydown", (ev) => {
    try {
      if (!fen.hidden && (ev.code === "Escape" || ev.code === "KeyE")) {
        fen.hidden = true;
        return;
      }
      if (ev.code !== "KeyE" || ev.repeat || !pres || o.occupe()) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      rendu = "";
      dessiner();
      fen.hidden = false;
      o.son("ouvrir", undefined, 0.35, 1.2);
    } catch (err) {
      console.error("[bestioles]", err);
    }
  });

  const dessus = pointEnclos(0, 0, new Vector3(), 2.6);
  return {
    get ouvert() {
      return !fen.hidden;
    },
    fermer() {
      fen.hidden = true;
    },
    maj(dt: number, t: number) {
      const moi = ctx.pose(ctx.selfId);
      const d = moi ? Math.hypot(moi.x - centre.x, moi.y - centre.y, moi.z - centre.z) : Infinity;
      pres = d < ENCLOS_PORTEE;
      // De loin, rien ne vit ici.
      const visible = d < 110;
      if (visible) peupler();
      for (const p of pensionnaires) {
        p.m.racine.setEnabled(visible);
        if (visible) flaner(p, dt, t);
      }
      if (d < 45 && fen.hidden) {
        const cle = pres ? "pres" : "loin";
        if (nom.dataset.cle !== cle) {
          nom.dataset.cle = cle;
          nom.replaceChildren();
          if (pres) nom.append(el("kbd", "", "E"), document.createTextNode(" L'enclos : composer ton équipe"));
          else nom.textContent = "L'enclos des bestioles";
        }
        o.placer(nom, dessus);
      } else nom.hidden = true;
      if (!fen.hidden) {
        if (!pres) fen.hidden = true;
        else dessiner();
      }
    },
  };
}
