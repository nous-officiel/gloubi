/**
 * Peeps : chaque joueur est une grosse tête qui roule (la sphère physique du joueur),
 * avec un petit corps en pantin (torse, bras, jambes) attaché par des articulations.
 *
 * - La tête, c'est l'entité du joueur : `movement` et `physics` la font rouler.
 * - Chaque membre est une entité à part : `transform` + `body` (capsule) + `joint` + `peepPart`.
 * - Sans le plugin physics : pas de pantin, le client pose le modèle entier sur la tête.
 * - `peep.pantin` à false (un autre plugin affiche le joueur autrement, ex. `pieton` au sol) :
 *   le pantin est rangé (ses membres détruits, le modèle caché) ; la tête reste le corps du
 *   joueur. Remis à true, le pantin est remonté autour de la tête.
 *
 * priority 5 (< 10 de physics) : notre `tick` passe après celui d'avatars (qui fait
 * réapparaître la tête) et avant la simulation, pour replacer le corps au même instant.
 */
import { Vector3 } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { haut } from "../physics/planete.js";
import { capsuleSize, HEAD, LIMB_LAYER, PARTS, pivotIn, placeAround, restPoses, SCALE, upsideDownAt, type Pose } from "./rig.js";
import "./types.js";

/**
 * Au-delà, le corps est loin de la tête : elle a été téléportée (réapparition, salle du boss…).
 * Le torse est à ~0,77 m de la tête et les articulations ne s'étirent pas : 1,5 m ne se voit
 * qu'après une téléportation, même courte (une réapparition près de là où l'on est mort).
 */
const TELEPORT_DISTANCE = 1.5;

export default function setup(ctx: ServerContext) {
  const peeps = ctx.defineComponent("peep", { color: { type: "string", default: "#ffffff" }, pantin: { type: "boolean", default: true } });
  const parts = ctx.defineComponent("peepPart", { owner: "string", part: "string" });
  const rest = restPoses();
  /** joueur -> (nom de partie -> entité) */
  const rigs = new Map<string, Map<string, string>>();

  const write = (id: string, p: Pose) => {
    const t = ctx.component("transform")!.add(id);
    Object.assign(t, { x: p.pos.x, y: p.pos.y, z: p.pos.z, qx: p.rot.x, qy: p.rot.y, qz: p.rot.z, qw: p.rot.w });
  };

  /**
   * Pose tout le pantin tête en bas autour de la position actuelle de la tête (selon le haut local de la planète).
   * `leve` (m) : la tête est posée un peu plus haut. Physics ne reprend la rotation d'un corps qui
   * existe déjà que s'il a bougé : c'est ce qui retourne la tête quand on remonte le pantin.
   */
  const reset = (owner: string, leve = 0) => {
    const t = ctx.component("transform")!.get(owner);
    if (!t) return;
    const head = new Vector3(t.x, t.y, t.z);
    if (leve) head.addInPlace(haut(t.x, t.y, t.z, new Vector3()).scaleInPlace(leve));
    const poses = placeAround(head, upsideDownAt(head), rest);
    write(owner, poses.get("head")!);
    for (const [part, id] of rigs.get(owner) ?? []) write(id, poses.get(part)!);
  };

  /** Crée les membres du pantin (corps + articulations) autour de la tête. */
  const monter = (id: string) => {
    const bodies = ctx.component("body");
    const joints = ctx.component("joint");
    const rig = rigs.get(id);
    if (!bodies || !joints || !rig) return;
    for (const p of PARTS) {
      const e = ctx.world.create();
      rig.set(p.name, e);
      parts.add(e, { owner: id, part: p.name });
      ctx.component("transform")!.add(e);
      const size = capsuleSize(p);
      bodies.add(e, {
        shape: "capsule", sx: size.diameter, sy: size.length, mass: p.mass, friction: 0.8, restitution: 0.1,
        layers: LIMB_LAYER, collidesWith: ~LIMB_LAYER >>> 0,
      });
      const own = pivotIn(rest.get(p.name)!, p.pivot);
      const parent = pivotIn(rest.get(p.parent)!, p.pivot);
      joints.add(e, { to: rig.get(p.parent)!, px: own.x, py: own.y, pz: own.z, tx: parent.x, ty: parent.y, tz: parent.z, swing: p.swing, twist: p.twist });
    }
  };

  /** Détruit les membres (la tête reste). */
  const ranger = (id: string) => {
    const rig = rigs.get(id);
    if (!rig) return;
    for (const [part, e] of rig) {
      if (part === "head") continue;
      ctx.world.destroy(e);
      rig.delete(part);
    }
  };

  ctx.on("player:join", ({ id }) => {
    // avatars a donné une boule colorée : on garde la couleur, on enlève la boule (on affiche le modèle).
    const shapes = ctx.component("shape");
    peeps.add(id, { color: shapes?.get(id)?.color ?? "#ffffff" });
    shapes?.remove(id);

    const bodies = ctx.component("body");
    const joints = ctx.component("joint");
    if (!bodies || !joints) return; // pas de physique : pas de pantin
    bodies.add(id, { shape: "sphere", sx: 2 * HEAD.radius * SCALE, mass: 1, lockRotation: false, friction: 1, restitution: 0.2 });

    rigs.set(id, new Map([["head", id]]));
    monter(id);
    reset(id);
  });

  ctx.on("player:leave", ({ id }) => {
    for (const [part, e] of rigs.get(id) ?? []) if (part !== "head") ctx.world.destroy(e);
    rigs.delete(id);
  });

  ctx.on("tick", () => {
    const transforms = ctx.component("transform")!;
    for (const [owner, rig] of rigs) {
      // Pantin rangé ou remonté à la demande (`peep.pantin`).
      const voulu = peeps.get(owner)?.pantin ?? true;
      if (voulu !== rig.size > 1) {
        if (voulu) {
          monter(owner);
          reset(owner, 0.02);
        } else ranger(owner);
      }
      if (rig.size <= 1) continue;
      const head = transforms.get(owner);
      const torso = transforms.get(rig.get("torso")!);
      if (!head || !torso) continue;
      if (Math.hypot(head.x - torso.x, head.y - torso.y, head.z - torso.z) > TELEPORT_DISTANCE) reset(owner);
    }
  });
}
