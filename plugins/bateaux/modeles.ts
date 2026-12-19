/**
 * Les maquettes des bateaux, construites à la main (pas de fichier) : une coque en couples, un
 * pont, un mât, une voile qui a du creux… Chaque pièce est un modèle caché, partagé ; un bateau
 * n'en est que des instances (peu d'appels de dessin, même avec trente bateaux en vue).
 *
 * Repère d'un bateau : l'origine est le centre de la boule du pilote, 0,3 m au-dessus de l'eau
 * (FLOTTE) ; +z vers l'étrave, +y vers le haut, +x à tribord.
 */
import { Color3, Mesh, MeshBuilder, type Scene, StandardMaterial, TransformNode, Vector3, VertexData } from "@babylonjs/core";
import { FLOTTE, type Sorte } from "./regles.js";

/** Ce qu'un bateau affiché a de mobile. */
export interface Maquette {
  racine: TransformNode;
  /** Voilier : la bôme et la voile, qui tournent autour du mât. */
  greement?: TransformNode;
  /** La voile : `scaling.x` = son creux (signe : de quel côté), `scaling.y` = hissée (1) ou ferlée. */
  voile?: TransformNode;
  /** La girouette en tête de mât. */
  girouette?: TransformNode;
  /** Le safran et sa barre (voilier), le guidon (jet-ski) : tournent autour de y. */
  barre?: TransformNode;
  /** Où le pilote pose ses fesses, dans le repère du bateau (droite, haut, avant). */
  siege: Vector3;
  /** Où naît le sillage : à tant de mètres derrière l'origine. */
  poupe: number;
  jeter(): void;
}

/**
 * Les maquettes sont dessinées à l'échelle d'un dériveur et d'un vrai jet-ski, puis agrandies :
 * le piéton est un gros bonhomme tout rond, il lui faut de la place.
 */
export const ECHELLE: Record<Sorte, number> = { voilier: 1.55, jetski: 1.5 };

const BLANC = "#f4f1ea";
const BOIS = "#c99a5b";
const BOIS_SOMBRE = "#6b4a2e";
const SOMBRE = "#2b2f36";
const GRIS = "#8d949c";

interface Couple {
  /** Du tableau arrière (0) à l'étrave (1). */
  z: number;
  /** Demi-largeur au livet, hauteur du livet, profondeur de la quille. */
  demi: number;
  livet: number;
  quille: number;
}

/** Les points d'un couple, de bâbord (-x) à tribord (+x) en passant par la quille. */
function section(c: Couple, n: number, forme: number): Vector3[] {
  const pts: Vector3[] = [];
  for (let k = -n; k <= n; k++) {
    const t = k / n;
    const x = c.demi * Math.sign(t) * Math.abs(t) ** 0.75;
    const y = c.livet + (c.quille - c.livet) * (1 - Math.abs(t) ** forme);
    pts.push(new Vector3(x, y, c.z));
  }
  return pts;
}

export function atelier(scene: Scene) {
  const mats = new Map<string, StandardMaterial>();
  const mat = (couleur: string, brillant = 0.25): StandardMaterial => {
    let m = mats.get(couleur);
    if (!m) {
      m = new StandardMaterial(`bateaux-${couleur}`, scene);
      m.diffuseColor = Color3.FromHexString(couleur);
      m.specularColor = new Color3(brillant, brillant, brillant);
      m.specularPower = 48;
      m.backFaceCulling = false;
      mats.set(couleur, m);
    }
    return m;
  };
  const matVoile = new StandardMaterial("bateaux-voile", scene);
  matVoile.diffuseColor = Color3.White();
  matVoile.specularColor = Color3.Black();
  matVoile.emissiveColor = new Color3(0.22, 0.22, 0.22); // lisible à contre-jour et la nuit
  matVoile.backFaceCulling = false;

  const modeles = new Map<string, Mesh>();
  /** Un modèle caché, fabriqué une fois : `faire` rend ses morceaux, soudés ici. */
  function modele(cle: string, couleur: string, faire: () => Mesh[], plat = true): Mesh {
    let m = modeles.get(cle);
    if (m) return m;
    const morceaux = faire();
    m = morceaux.length === 1 ? morceaux[0]! : Mesh.MergeMeshes(morceaux, true, true)!;
    m.name = `bateaux-modele-${cle}`;
    if (plat) m.convertToFlatShadedMesh();
    m.material = mat(couleur);
    m.isVisible = false; // seules ses instances se voient
    m.isPickable = false;
    modeles.set(cle, m);
    return m;
  }

  const cyl = (d: number, h: number, x: number, y: number, z: number, rx = 0, rz = 0, d2 = d) => {
    const m = MeshBuilder.CreateCylinder("c", { diameterBottom: d, diameterTop: d2, height: h, tessellation: 8 }, scene);
    m.position.set(x, y, z);
    m.rotation.set(rx, 0, rz);
    return m;
  };
  const boite = (sx: number, sy: number, sz: number, x: number, y: number, z: number, ry = 0, rx = 0) => {
    const m = MeshBuilder.CreateBox("b", { width: sx, height: sy, depth: sz }, scene);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    return m;
  };
  const ruban = (chemins: Vector3[][]) => MeshBuilder.CreateRibbon("r", { pathArray: chemins, sideOrientation: Mesh.DOUBLESIDE }, scene);

  /** Les couples d'une coque : `forme(s)` rend sa demi-largeur (0 à 1) à l'abscisse s (0 = arrière, 1 = étrave). */
  function couples(z0: number, z1: number, demi: number, livet: number, quille: number, tableau: number, tonture: number, n = 10): Couple[] {
    const out: Couple[] = [];
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1);
      const large = s < 0.42 ? tableau + (1 - tableau) * Math.sin((s / 0.42) * (Math.PI / 2)) : Math.max(0.03, 1 - ((s - 0.42) / 0.58) ** 1.9);
      const fond = 1 - 0.9 * Math.max(0, (s - 0.5) / 0.5) ** 2 - 0.25 * Math.max(0, (0.2 - s) / 0.2);
      out.push({ z: z0 + (z1 - z0) * s, demi: demi * large, livet: livet + tonture * s * s, quille: livet + (quille - livet) * fond });
    }
    return out;
  }
  /** La carène (bordé et tableau arrière) ; le pont et le liston se font à part, d'une autre couleur. */
  const carene = (c: Couple[], forme: number) => {
    const sections = c.map((k) => section(k, 4, forme));
    const arriere = sections[0]!;
    return [ruban(sections), ruban([arriere, arriere.map((p) => new Vector3(p.x, c[0]!.livet, p.z))])];
  };
  const pont = (c: Couple[], dy: number) => ruban([c.map((k) => new Vector3(-k.demi * 0.97, k.livet + dy, k.z)), c.map((k) => new Vector3(k.demi * 0.97, k.livet + dy, k.z))]);
  const liston = (c: Couple[], haut: number) =>
    [-1, 1].map((cote) => ruban([c.map((k) => new Vector3(cote * (k.demi * 1.03 + 0.01), k.livet + 0.015, k.z)), c.map((k) => new Vector3(cote * (k.demi * 0.99 + 0.01), k.livet - haut, k.z))]));

  // --- Le voilier : un dériveur de 4,4 m -----------------------------------------------------------
  const V = couples(-2, 2.4, 0.85, 0.2, -0.58, 0.72, 0.2);
  const MAT_Z = 0.55;
  const PONT = 0.14;
  const BOME = PONT + 0.85;
  const TETE = 4.7; // hauteur de la voile au-dessus de la bôme
  const BORDURE = 2.35; // longueur de la bôme

  /** La grand-voile, dans le repère du gréement (le mât en x = z = 0, la bôme vers -z), avec son creux vers +x. */
  function voile(teinte: string): Mesh {
    const NA = 9;
    const NB = 5;
    const positions: number[] = [];
    const couleurs: number[] = [];
    const indices: number[] = [];
    const c = Color3.FromHexString(teinte);
    const lisses: number[] = [];
    const point = (a: number, b: number) => {
      const corde = BORDURE * (1 - a) + 0.12;
      // La chute est un peu ronde (une voile à corne, comme sur les dériveurs d'aujourd'hui).
      const rond = 0.22 * Math.sin(Math.PI * a) * b;
      const creux = 0.14 * corde * Math.sin(Math.PI * Math.min(1, b * 1.15)) * (1 - 0.35 * a);
      return [creux, 0.06 + a * TETE, -0.06 - (corde + rond) * b] as const;
    };
    // Une grille lisse d'abord, pour ses normales ; puis chaque panneau reçoit ses propres sommets,
    // pour que les couleurs soient franches (le haut à la couleur du bateau, des laizes en bas).
    const grille: number[] = [];
    const tris: number[] = [];
    for (let i = 0; i <= NA; i++) for (let j = 0; j <= NB; j++) grille.push(...point(i / NA, j / NB));
    for (let i = 0; i < NA; i++) {
      for (let j = 0; j < NB; j++) {
        const k = i * (NB + 1) + j;
        tris.push(k, k + 1, k + NB + 1, k + 1, k + NB + 2, k + NB + 1);
      }
    }
    VertexData.ComputeNormals(grille, tris, lisses);
    const normales: number[] = [];
    for (let i = 0; i < NA; i++) {
      for (let j = 0; j < NB; j++) {
        const colore = i >= NA - 3 && i !== NA - 2;
        const ton = j % 2 === 0 ? 1 : 0.94;
        const base = positions.length / 3;
        for (const [di, dj] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
          const k = (i + di) * (NB + 1) + j + dj;
          positions.push(grille[k * 3]!, grille[k * 3 + 1]!, grille[k * 3 + 2]!);
          normales.push(lisses[k * 3]!, lisses[k * 3 + 1]!, lisses[k * 3 + 2]!);
          couleurs.push(colore ? c.r : ton, colore ? c.g : ton, colore ? c.b : ton * 0.98, 1);
        }
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }
    const m = new Mesh(`bateaux-modele-voile-${teinte}`, scene);
    const d = new VertexData();
    d.positions = positions;
    d.indices = indices;
    d.normals = normales;
    d.colors = couleurs;
    d.applyToMesh(m);
    m.material = matVoile;
    m.isVisible = false;
    m.isPickable = false;
    return m;
  }

  function voilier(nom: string, teinte: string): Maquette {
    const racine = new TransformNode(nom, scene);
    racine.rotationQuaternion = null;
    const inst = (m: Mesh, parent: TransformNode, cle: string) => {
      const i = m.createInstance(`${nom}-${cle}`);
      i.parent = parent;
      i.isPickable = false;
      return i;
    };
    inst(modele("voilier-coque", BLANC, () => carene(V, 2.4)), racine, "coque");
    inst(modele(`voilier-liston-${teinte}`, teinte, () => liston(V, 0.16)), racine, "liston");
    inst(
      modele("voilier-pont", BOIS, () => [
        pont(V, -0.06),
        // Un banc en travers, et le puits de dérive.
        boite(1.3, 0.07, 0.3, 0, PONT + 0.16, -0.35),
        boite(0.1, 0.3, 0.7, 0, PONT + 0.1, 0.05),
      ]),
      racine,
      "pont",
    );
    inst(
      modele("voilier-espars", BOIS_SOMBRE, () => [
        cyl(0.1, 5.9, 0, PONT + 2.95, MAT_Z, 0, 0, 0.06),
        // Les haubans et l'étai, en gros traits.
        cyl(0.025, 4.3, -0.42, PONT + 2.05, MAT_Z - 0.12, 0, -0.2),
        cyl(0.025, 4.3, 0.42, PONT + 2.05, MAT_Z - 0.12, 0, 0.2),
        cyl(0.025, 4.75, 0, PONT + 2.25, MAT_Z + 0.85, 0.37, 0),
      ]),
      racine,
      "espars",
    );

    const greement = new TransformNode(`${nom}-greement`, scene);
    greement.parent = racine;
    greement.position.set(0, BOME, MAT_Z);
    inst(modele("voilier-bome", BOIS_SOMBRE, () => [cyl(0.075, BORDURE + 0.2, 0, 0, -(BORDURE + 0.2) / 2, Math.PI / 2)]), greement, "bome");
    const cleVoile = `voile-${teinte}`;
    let mv = modeles.get(cleVoile);
    if (!mv) modeles.set(cleVoile, (mv = voile(teinte)));
    const v = inst(mv, greement, "voile");

    const girouette = new TransformNode(`${nom}-girouette`, scene);
    girouette.parent = racine;
    girouette.position.set(0, PONT + 5.95, MAT_Z);
    inst(
      modele(`voilier-fanion-${teinte}`, teinte, () => {
        const f = MeshBuilder.CreateDisc("f", { radius: 0.36, tessellation: 3, sideOrientation: Mesh.DOUBLESIDE }, scene);
        // Un triangle debout, la pointe sous le vent (+z de la girouette).
        f.rotation.y = Math.PI / 2;
        f.rotation.x = Math.PI;
        f.scaling.set(1.3, 0.55, 1);
        f.position.set(0, 0, 0.3);
        f.bakeCurrentTransformIntoVertices();
        return [f];
      }, false),
      girouette,
      "fanion",
    );

    const barre = new TransformNode(`${nom}-barre`, scene);
    barre.parent = racine;
    barre.position.set(0, 0, -2.02);
    inst(modele("voilier-safran", BOIS_SOMBRE, () => [boite(0.05, 0.95, 0.34, 0, -0.32, -0.12), cyl(0.05, 1.15, 0, PONT + 0.22, 0.5, Math.PI / 2 - 0.12)]), barre, "safran");

    return { racine, greement, voile: v, girouette, barre, siege: new Vector3(0, 0.02, -1.0), poupe: 2.1, jeter: () => racine.dispose() };
  }

  // --- Le jet-ski ---------------------------------------------------------------------------------
  const J = couples(-1.25, 1.45, 0.54, 0.02, -0.5, 0.8, 0.22, 9);

  function jetski(nom: string, teinte: string): Maquette {
    const racine = new TransformNode(nom, scene);
    racine.rotationQuaternion = null;
    const inst = (m: Mesh, parent: TransformNode, cle: string) => {
      const i = m.createInstance(`${nom}-${cle}`);
      i.parent = parent;
      i.isPickable = false;
      return i;
    };
    inst(modele("jetski-coque", BLANC, () => carene(J, 1.7)), racine, "coque");
    inst(
      modele(`jetski-capot-${teinte}`, teinte, () => {
        const capot = MeshBuilder.CreateSphere("s", { diameterX: 0.86, diameterY: 0.62, diameterZ: 1.9, segments: 5 }, scene);
        capot.position.set(0, 0.12, 0.42);
        return [capot, ...liston(J, 0.12), boite(0.5, 0.06, 0.5, 0, 0.09, -1.0)];
      }),
      racine,
      "capot",
    );
    inst(
      modele("jetski-selle", SOMBRE, () => [
        pont(J, -0.03),
        boite(0.4, 0.26, 1.05, 0, 0.24, -0.5),
        boite(0.36, 0.2, 0.3, 0, 0.3, -0.98, 0, -0.25),
        // La colonne du guidon, et la tuyère.
        cyl(0.11, 0.42, 0, 0.44, 0.22, -0.5),
        cyl(0.2, 0.22, 0, -0.22, -1.28, Math.PI / 2),
      ]),
      racine,
      "selle",
    );
    const barre = new TransformNode(`${nom}-guidon`, scene);
    barre.parent = racine;
    barre.position.set(0, 0.62, 0.1);
    inst(modele("jetski-guidon", GRIS, () => [cyl(0.05, 0.74, 0, 0, 0, 0, Math.PI / 2), boite(0.2, 0.1, 0.08, 0, 0.02, 0.04)]), barre, "guidon");
    return { racine, barre, siege: new Vector3(0, 0.1, -0.5), poupe: 1.35, jeter: () => racine.dispose() };
  }

  return {
    /** Un bateau : sa racine se pose là où est la boule du pilote (ou le `transform` d'un bateau libre). */
    monter(sorte: Sorte, nom: string, teinte: string): Maquette {
      const m = sorte === "voilier" ? voilier(`${nom}-corps`, teinte) : jetski(`${nom}-corps`, teinte);
      // Agrandi autour de sa ligne de flottaison (à FLOTTE sous l'origine), qui ne bouge donc pas.
      const k = ECHELLE[sorte];
      const racine = new TransformNode(nom, scene);
      m.racine.parent = racine;
      m.racine.scaling.setAll(k);
      m.racine.position.y = FLOTTE * (k - 1);
      m.siege.scaleInPlace(k).y += FLOTTE * (k - 1);
      return { ...m, racine, poupe: m.poupe * k, jeter: () => racine.dispose() };
    },
  };
}
