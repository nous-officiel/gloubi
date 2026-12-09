/**
 * Maestro Baguette, côté client : son allure. Une baguette de pain debout (9 m), des grignes,
 * de grands yeux, une moustache, un nœud papillon, un gant qui agite un bâton de chef.
 * Au bis, un second visage apparaît en bas, à l'envers. Vaincu, il se couche.
 * La position et l'orientation viennent du serveur (ctx.pose) ; on ne fait qu'habiller.
 */
import { Color3, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode } from "@babylonjs/core";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../boss/types.js";
import type {} from "../son/types.js";

const CROUTE = Color3.FromHexString("#c98a3d");

interface Habit {
  racine: TransformNode;
  corps: TransformNode;
  croute: StandardMaterial;
  bras: TransformNode;
  baton: Mesh;
  visageBas: TransformNode;
  couche: number;
}

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  const mats = new Map<string, StandardMaterial>();
  const mat = (hex: string, glow = 0) => {
    const cle = `${hex}|${glow}`;
    let m = mats.get(cle);
    if (!m) {
      m = new StandardMaterial(`maestro-${cle}`, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.specularColor = new Color3(0.15, 0.15, 0.15);
      if (glow) m.emissiveColor = Color3.FromHexString(hex).scale(glow);
      mats.set(cle, m);
    }
    return m;
  };

  function visage(parent: TransformNode, y: number, nom: string): TransformNode {
    const v = new TransformNode(`${nom}-visage`, scene);
    v.parent = parent;
    v.position.set(0, y, 0);
    const devant = 1.0; // le rayon de la baguette
    for (const s of [-1, 1]) {
      const oeil = MeshBuilder.CreateSphere(`${nom}-oeil`, { diameter: 0.62, segments: 12 }, scene);
      oeil.material = mat("#ffffff", 0.2);
      oeil.parent = v;
      oeil.position.set(0.32 * s, 0.35, devant);
      const pupille = MeshBuilder.CreateSphere(`${nom}-pupille`, { diameter: 0.26, segments: 8 }, scene);
      pupille.material = mat("#111111");
      pupille.parent = oeil;
      pupille.position.set(0.02 * s, 0.03, 0.24);
      const sourcil = MeshBuilder.CreateBox(`${nom}-sourcil`, { width: 0.45, height: 0.09, depth: 0.1 }, scene);
      sourcil.material = mat("#4a2a10");
      sourcil.parent = v;
      sourcil.position.set(0.34 * s, 0.75, devant - 0.02);
      sourcil.rotation.z = -0.25 * s;
      // La moustache, en deux crocs qui remontent.
      const croc = MeshBuilder.CreateCylinder(`${nom}-moustache`, { height: 0.75, diameterTop: 0.05, diameterBottom: 0.2, tessellation: 8 }, scene);
      croc.material = mat("#2b1a10");
      croc.parent = v;
      croc.position.set(0.36 * s, -0.25, devant + 0.05);
      croc.rotation.z = (Math.PI / 2 - 0.35) * s;
    }
    const bouche = MeshBuilder.CreateTorus(`${nom}-bouche`, { diameter: 0.4, thickness: 0.07, tessellation: 16 }, scene);
    bouche.material = mat("#6b1a1a");
    bouche.parent = v;
    bouche.position.set(0, -0.5, devant - 0.04);
    bouche.rotation.x = Math.PI / 2;
    bouche.scaling.y = 0.6;
    return v;
  }

  function habiller(id: string, haut: number): Habit {
    const racine = new TransformNode(`maestro-${id}`, scene);
    racine.rotationQuaternion = new Quaternion();
    const corps = new TransformNode(`maestro-${id}-corps`, scene);
    corps.parent = racine;

    // La baguette : une capsule dorée, un peu aplatie sur les côtés.
    const croute = mat("#c98a3d").clone(`maestro-${id}-croute`) as StandardMaterial;
    const pain = MeshBuilder.CreateCapsule(`maestro-${id}-pain`, { height: haut, radius: 1.05, tessellation: 20, subdivisions: 4 }, scene);
    pain.material = croute;
    pain.parent = corps;
    pain.scaling.x = 0.92;
    // Les grignes : des entailles claires en biais, sur le devant et le dos.
    for (let k = 0; k < 5; k++) {
      for (const face of [1, -1]) {
        const g = MeshBuilder.CreateBox(`maestro-${id}-grigne`, { width: 0.18, height: 1.1, depth: 0.12 }, scene);
        g.material = mat("#f1d39a");
        g.parent = corps;
        const y = -haut / 2 + 1.0 + k * 0.75 - (face > 0 ? 0 : 0.4);
        g.position.set(face > 0 ? -0.35 : 0.1, y, 1.0 * face);
        g.rotation.z = 0.6;
        if (face > 0 && k > 2) g.setEnabled(false); // le devant est libre pour le visage et le nœud
      }
    }
    for (let k = 0; k < 4; k++) {
      const g = MeshBuilder.CreateBox(`maestro-${id}-grigne-dos`, { width: 0.18, height: 1.2, depth: 0.12 }, scene);
      g.material = mat("#f1d39a");
      g.parent = corps;
      g.position.set(0.1, haut / 2 - 3.6 + k * 0.8, -1.0);
      g.rotation.z = 0.6;
    }

    visage(corps, haut / 2 - 1.9, `maestro-${id}`);
    // Le nœud papillon, sous le visage.
    for (const s of [-1, 1]) {
      const aile = MeshBuilder.CreateCylinder(`maestro-${id}-noeud`, { height: 0.6, diameterTop: 0.05, diameterBottom: 0.55, tessellation: 4 }, scene);
      aile.material = mat("#141414");
      aile.parent = corps;
      aile.position.set(0.3 * s, haut / 2 - 3.1, 1.02);
      aile.rotation.z = (-Math.PI / 2) * s;
    }
    const centreNoeud = MeshBuilder.CreateSphere(`maestro-${id}-noeud-c`, { diameter: 0.22 }, scene);
    centreNoeud.material = mat("#141414");
    centreNoeud.parent = corps;
    centreNoeud.position.set(0, haut / 2 - 3.1, 1.08);

    // Le bras droit, le gant blanc et le bâton de chef.
    const bras = new TransformNode(`maestro-${id}-bras`, scene);
    bras.parent = corps;
    bras.position.set(-1.0, haut / 2 - 3.4, 0.2);
    const manche = MeshBuilder.CreateCylinder(`maestro-${id}-manche`, { height: 1.8, diameter: 0.34, tessellation: 10 }, scene);
    manche.material = mat("#141414");
    manche.parent = bras;
    manche.position.set(0, 0, 0.8);
    manche.rotation.x = Math.PI / 2;
    const gant = MeshBuilder.CreateSphere(`maestro-${id}-gant`, { diameter: 0.6, segments: 10 }, scene);
    gant.material = mat("#ffffff", 0.15);
    gant.parent = bras;
    gant.position.set(0, 0, 1.75);
    const baton = MeshBuilder.CreateCylinder(`maestro-${id}-baton`, { height: 1.9, diameterTop: 0.03, diameterBottom: 0.1, tessellation: 8 }, scene);
    baton.material = mat("#fff8e0", 0.6);
    baton.parent = gant;
    baton.position.set(0, 0.85, 0.15);
    baton.rotation.x = 0.3;
    // L'autre bras, plus sage, posé sur le côté.
    const gauche = MeshBuilder.CreateCylinder(`maestro-${id}-bras-g`, { height: 1.6, diameter: 0.3, tessellation: 10 }, scene);
    gauche.material = mat("#141414");
    gauche.parent = corps;
    gauche.position.set(1.15, haut / 2 - 4.2, 0.2);
    gauche.rotation.z = 0.5;
    const gantG = MeshBuilder.CreateSphere(`maestro-${id}-gant-g`, { diameter: 0.5, segments: 8 }, scene);
    gantG.material = mat("#ffffff", 0.15);
    gantG.parent = gauche;
    gantG.position.set(0, -0.85, 0);

    // Le visage du bis, en bas, la tête en bas.
    const visageBas = visage(corps, -haut / 2 + 1.9, `maestro-${id}-bis`);
    visageBas.rotation.z = Math.PI;
    visageBas.setEnabled(false);

    for (const m of racine.getChildMeshes()) m.isPickable = false;
    return { racine, corps, croute, bras, baton, visageBas, couche: 0 };
  }

  const bosses = ctx.component("boss");
  const habits = new Map<string, Habit>();
  const jeter = (id: string) => {
    const h = habits.get(id);
    if (!h) return;
    h.croute.dispose();
    h.racine.dispose(false, false);
    habits.delete(id);
  };
  bosses.onRemove((_b, id) => jeter(id));

  ctx.onMessage<{ boss: string; n: number }>("notes", ({ boss }) => {
    // Un arpège (do, mi, sol) en ZzFX : volume, hasard, fréquence, attaque, tenue, chute, forme.
    [1, 1.26, 1.5].forEach((hauteur, k) =>
      setTimeout(() => {
        try {
          ctx.emit("son:jouer", { son: [0.5, 0, 523, 0.01, 0.08, 0.25, 0], sur: boss, hauteur });
        } catch {
          /* le son est un bonus */
        }
      }, k * 110),
    );
  });

  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const teinte = new Color3();
  let temps = 0;
  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    for (const [id, b] of bosses.entries()) {
      if (b.espece !== "maestro") continue;
      const p = ctx.pose(id, pose);
      if (!p) continue;
      let h = habits.get(id);
      if (!h) habits.set(id, (h = habiller(id, b.haut)));
      h.racine.position.set(p.x, p.y, p.z);
      h.racine.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw);

      // Couché quand il est vaincu (vers l'arrière, doucement).
      const vise = b.phase === "vaincu" ? 1 : 0;
      h.couche += (vise - h.couche) * Math.min(1, dt * 2);
      h.corps.rotation.x = (-Math.PI / 2) * h.couche;
      h.corps.position.y = (-b.haut / 2 + 1.1) * h.couche;
      h.visageBas.setEnabled(b.phase === "bis" || (b.phase === "furioso" && h.visageBas.isEnabled()));

      // Le bâton bat la mesure ; plus vite pendant les tempêtes.
      const vif = b.phase === "danse" || b.phase === "bis" ? 1 : 1.8;
      const mesure = temps * Math.PI * 1.6 * vif;
      h.bras.rotation.x = vise ? 0 : -0.5 + Math.sin(mesure) * 0.7;
      h.bras.rotation.y = vise ? 0 : Math.cos(mesure * 0.5) * 0.5;

      // Chaque coup reçu change sa couleur : la croûte prend la teinte annoncée par le serveur.
      if (b.teinte && b.phase !== "vaincu") {
        teinte.copyFrom(Color3.FromHexString(b.teinte));
        Color3.LerpToRef(CROUTE, teinte, 0.45, h.croute.diffuseColor);
        teinte.scaleToRef(0.12, h.croute.emissiveColor);
      } else {
        h.croute.diffuseColor.copyFrom(CROUTE);
        h.croute.emissiveColor.set(0, 0, 0);
      }
    }
    for (const id of habits.keys()) if (!bosses.get(id)) jeter(id);
  });
}
