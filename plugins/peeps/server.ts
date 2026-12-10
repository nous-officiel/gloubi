/**
 * Peeps : chaque joueur est une grosse tête qui roule (la sphère physique du joueur),
 * avec un petit corps en pantin (torse, bras, jambes) attaché par des articulations.
 *
 * - La tête, c'est l'entité du joueur : `movement` et `physics` la font rouler.
 * - Chaque membre est une entité à part : `transform` + `body` (capsule) + `joint` + `peepPart`.
 * - Sans le plugin physics : pas de pantin, le client pose le modèle entier sur la tête.
 *
 * priority 5 (< 10 de physics) : notre `tick` passe après celui d'avatars (qui fait
 * réapparaître la tête) et avant la simulation, pour replacer le corps au même instant.
 */
import { Vector3 } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import { capsuleSize, HEAD, LIMB_LAYER, PARTS, pivotIn, placeAround, restPoses, SCALE, upsideDownAt, type Pose } from "./rig.js";
import "./types.js";

/**
 * Au-delà, le corps est loin de la tête : elle a été téléportée (réapparition, salle du boss…).
 * Le torse est à ~0,77 m de la tête et les articulations ne s'étirent pas : 1,5 m ne se voit
 * qu'après une téléportation, même courte (une réapparition près de là où l'on est mort).
 */
const TELEPORT_DISTANCE = 1.5;

export default function setup(ctx: ServerContext) {
  const peeps = ctx.defineComponent("peep", { color: { type: "string", default: "#ffffff" } });
  const parts = ctx.defineComponent("peepPart", { owner: "string", part: "string" });
  const rest = restPoses();
  /** joueur -> (nom de partie -> entité) */
  const rigs = new Map<string, Map<string, string>>();

  const write = (id: string, p: Pose) => {
    const t = ctx.component("transform")!.add(id);
    Object.assign(t, { x: p.pos.x, y: p.pos.y, z: p.pos.z, qx: p.rot.x, qy: p.rot.y, qz: p.rot.z, qw: p.rot.w });
  };

  /** Pose tout le pantin tête en bas autour de la position actuelle de la tête (selon le haut local de la planète). */
  const reset = (owner: string) => {
    const t = ctx.component("transform")!.get(owner);
    if (!t) return;
    const head = new Vector3(t.x, t.y, t.z);
    const poses = placeAround(head, upsideDownAt(head), rest);
    write(owner, poses.get("head")!);
    for (const [part, id] of rigs.get(owner) ?? []) write(id, poses.get(part)!);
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

    const rig = new Map<string, string>([["head", id]]);
    rigs.set(id, rig);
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
    reset(id);
  });

  ctx.on("player:leave", ({ id }) => {
    for (const [part, e] of rigs.get(id) ?? []) if (part !== "head") ctx.world.destroy(e);
    rigs.delete(id);
  });

  ctx.on("tick", () => {
    const transforms = ctx.component("transform")!;
    for (const [owner, rig] of rigs) {
      const head = transforms.get(owner);
      const torso = transforms.get(rig.get("torso")!);
      if (!head || !torso) continue;
      if (Math.hypot(head.x - torso.x, head.y - torso.y, head.z - torso.z) > TELEPORT_DISTANCE) reset(owner);
    }
  });
}
