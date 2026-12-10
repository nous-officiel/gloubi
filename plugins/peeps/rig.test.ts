import { Quaternion, Vector3 } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { haut, PLANETE_PREVUE } from "../physics/planete.js";
import { HEAD, PARTS, pivotIn, placeAround, restPoses, SCALE, UPSIDE_DOWN, upsideDownAt } from "./rig.js";

const close = (a: Vector3, b: Vector3) => expect(Vector3.Distance(a, b)).toBeLessThan(1e-5);

describe("pantin des peeps", () => {
  it("chaque partie a un parent défini avant elle", () => {
    const seen = new Set(["head"]);
    for (const p of PARTS) {
      expect(seen.has(p.parent), `${p.name} -> ${p.parent}`).toBe(true);
      seen.add(p.name);
    }
  });

  it("les deux moitiés d'une articulation tombent au même endroit, même tête en bas", () => {
    const rest = restPoses();
    const head = new Vector3(3, 2, -1);
    for (const rot of [Quaternion.Identity(), UPSIDE_DOWN, Quaternion.RotationYawPitchRoll(0.3, 1.2, -0.7)]) {
      const placed = placeAround(head, rot, rest);
      for (const p of PARTS) {
        const toWorld = (part: string) => {
          const pose = placed.get(part)!;
          return pivotIn(rest.get(part)!, p.pivot).applyRotationQuaternionInPlace(pose.rot).addInPlace(pose.pos);
        };
        close(toWorld(p.name), toWorld(p.parent));
      }
    }
  });

  it("la tête est au centre demandé et le corps part du bas de la tête", () => {
    const placed = placeAround(new Vector3(0, 5, 0), UPSIDE_DOWN);
    close(placed.get("head")!.pos, new Vector3(0, 5, 0));
    // Tête en bas : le torse est AU-DESSUS de la tête, à environ un rayon.
    const torso = placed.get("torso")!.pos;
    expect(torso.y).toBeGreaterThan(5 + HEAD.radius * SCALE * 0.9);
  });

  it("au départ, le corps est au-dessus de la tête selon le haut local, même sur le flanc de la planète", () => {
    const p = PLANETE_PREVUE;
    // Au pôle nord, sur l'équateur, et à mi-chemin.
    for (const dir of [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 1, -1).normalize(), new Vector3(-0.3, -0.2, 0.9).normalize()]) {
      const head = dir.scale(p.rayon + 2).addInPlace(new Vector3(p.x, p.y, p.z));
      const up = haut(head.x, head.y, head.z, new Vector3(), p);
      const torso = placeAround(head, upsideDownAt(head, p)).get("torso")!.pos;
      // Le torse s'éloigne de la tête le long du haut local (presque pas de côté).
      const d = torso.subtract(head);
      expect(Vector3.Dot(d, up)).toBeGreaterThan(d.length() * 0.95);
    }
  });
});
