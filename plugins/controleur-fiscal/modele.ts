/**
 * Le contrôleur en 3D : le modèle assets/controleur.glb, posé sur l'entité `controleur`,
 * qui joue l'animation du geste choisi par le serveur (gestes.ts), avec un fondu entre deux.
 */
import { LoadAssetContainerAsync, Quaternion, TransformNode, Vector3, type AnimationGroup, type AssetContainer, type InstantiatedEntries } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext } from "@gloubi/client/context";
import url from "./assets/controleur.glb?url";
import { GESTES, type Geste } from "./gestes.js";
import "./types.js";

const FONDU = 0.3; // secondes pour passer d'une animation à l'autre
const LISSAGE = 15; // comme render
/** Le transform du contrôleur est au centre de son corps ; les pieds du modèle sont à son origine. */
const HAUTEUR_CORPS = 0.7;

interface Instance {
  id: string;
  entries: InstantiatedEntries;
  pivot: TransformNode;
  groupes: Map<string, AnimationGroup>;
  actif?: AnimationGroup;
}

/**
 * Les animations du modèle le font avancer (ou décoller) tout seul : c'est le serveur qui le
 * déplace, alors on fige le bassin en x/z (il garde ses mouvements de haut en bas).
 */
function surPlace(c: AssetContainer) {
  for (const g of c.animationGroups) {
    for (const { target, animation } of g.targetedAnimations) {
      if (animation.targetProperty !== "position" || !String((target as { name?: string }).name).endsWith("Hips")) continue;
      const keys = animation.getKeys();
      const debut = keys[0]?.value as Vector3 | undefined;
      if (!debut) continue;
      for (const k of keys) k.value = new Vector3(debut.x, (k.value as Vector3).y, debut.z);
    }
  }
}

export function setupModele(ctx: ClientContext) {
  let container: AssetContainer | undefined;
  LoadAssetContainerAsync(url, ctx.scene)
    .then((c) => {
      for (const g of c.animationGroups) g.stop();
      surPlace(c);
      container = c;
    })
    .catch((err) => console.error("[controleur-fiscal] modèle introuvable :", err));

  let inst: Instance | undefined;
  const cible = new Vector3();
  const rot = new Quaternion();

  function creer(c: AssetContainer, id: string, t: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }): Instance {
    const entries = c.instantiateModelsToScene((n) => `controleur-${n}`, false, { doNotInstantiate: true });
    const pivot = new TransformNode("controleur-pivot", ctx.scene);
    pivot.position.set(t.x, t.y - HAUTEUR_CORPS, t.z);
    pivot.rotationQuaternion = new Quaternion(t.qx, t.qy, t.qz, t.qw);
    for (const r of entries.rootNodes) r.parent = pivot;
    for (const m of pivot.getChildMeshes()) m.alwaysSelectAsActiveMesh = true; // le salto sort de sa boîte englobante
    const groupes = new Map<string, AnimationGroup>();
    for (const g of entries.animationGroups) {
      g.stop();
      groupes.set(g.name.replace(/^controleur-/, ""), g);
    }
    return { id, entries, pivot, groupes };
  }

  function jouer(i: Instance, geste: string, dt: number) {
    const def = GESTES[geste as Geste] ?? GESTES.marche;
    const voulu = i.groupes.get(def.anim);
    if (voulu && voulu !== i.actif) {
      if (!voulu.isPlaying) voulu.start(true, 1, voulu.from, voulu.to);
      if (i.actif === undefined) voulu.weight = 1;
      else if (voulu.weight < 0) voulu.weight = 0;
      i.actif = voulu;
    }
    if (i.actif) i.actif.speedRatio = def.vitesse > 0 ? def.vitesse / def.vitesseAnim : 1;
    // Fondu : l'animation voulue monte, les autres descendent puis s'arrêtent.
    const pas = dt / FONDU;
    for (const g of i.groupes.values()) {
      if (!g.isPlaying) continue;
      if (g === i.actif) g.weight = Math.min(1, Math.max(0, g.weight) + pas);
      else {
        g.weight = Math.max(0, g.weight - pas);
        if (g.weight === 0) g.stop();
      }
    }
  }

  ctx.onFrame((dtMs) => {
    let trouve: [string, { geste: string }] | undefined;
    for (const e of ctx.component("controleur").entries()) {
      trouve = e;
      break;
    }
    const t = trouve ? ctx.component("transform").get(trouve[0]) : undefined;
    if (inst && (!trouve || !t || inst.id !== trouve[0])) {
      inst.entries.dispose();
      inst.pivot.dispose();
      inst = undefined;
    }
    if (!trouve || !t || !container) return;
    inst ??= creer(container, trouve[0], t);

    const k = 1 - Math.exp((-LISSAGE * dtMs) / 1000);
    Vector3.LerpToRef(inst.pivot.position, cible.set(t.x, t.y - HAUTEUR_CORPS, t.z), k, inst.pivot.position);
    Quaternion.SlerpToRef(inst.pivot.rotationQuaternion!, rot.set(t.qx, t.qy, t.qz, t.qw), k, inst.pivot.rotationQuaternion!);
    jouer(inst, trouve[1].geste, dtMs / 1000);
  });
}
