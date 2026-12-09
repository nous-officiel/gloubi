import { Quaternion, TransformNode, Vector3, NullEngine, Scene } from "@babylonjs/core";
import { describe, expect, it } from "vitest";
import { hasRest, restOf } from "./sim.js";

describe("pose de repos d'une articulation", () => {
  const scene = new Scene(new NullEngine());
  const node = (q: Quaternion) => {
    const n = new TransformNode("n", scene);
    n.rotationQuaternion = q;
    return n;
  };

  it("exprime l'orientation de self dans le repère de to", () => {
    const self = node(Quaternion.RotationYawPitchRoll(0.3, -1.1, 2.0));
    const to = node(Quaternion.RotationYawPitchRoll(-0.7, 0.4, 0.9));
    const r = restOf(self, to);
    const rest = new Quaternion(r.rx, r.ry, r.rz, r.rw);
    // Un axe de self, vu depuis to : d'abord dans le monde, puis ramené dans le repère de to.
    for (const axis of [Vector3.Up(), Vector3.Right(), new Vector3(0.2, -0.5, 0.8).normalize()]) {
      const expected = axis.applyRotationQuaternion(self.rotationQuaternion!).applyRotationQuaternion(Quaternion.Inverse(to.rotationQuaternion!));
      const got = axis.applyRotationQuaternion(rest);
      expect(Vector3.Distance(got, expected)).toBeLessThan(1e-6);
    }
    expect(hasRest(r)).toBe(true);
  });

  it("un composant tout neuf (0, 0, 0, 0) n'a pas encore de pose de repos", () => {
    expect(hasRest({ rx: 0, ry: 0, rz: 0, rw: 0 })).toBe(false);
  });
});
