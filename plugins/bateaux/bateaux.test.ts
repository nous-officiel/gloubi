import { FreeCamera, HavokPlugin, NullEngine, PhysicsBody, PhysicsMotionType, Quaternion, Scene, TransformNode, Vector3 } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { altitude, haut, PLANETE_PREVUE as P } from "../physics/planete.js";
import { gravite, makeShape, SANS_PESANTEUR, SUB_STEPS } from "../physics/sim.js";
import type { Conduite } from "../physics/types.js";
import { conducteur } from "./conduite.js";
import { allure, angleAuVent, cap, FACE_AU_VENT, FLOTTE, naviguer, navigue, polaire, type Sorte, vent, VENT_MIN, VITESSE_JET, VITESSE_VOILE } from "./regles.js";

const DT = 1 / 30;
const NORD = { x: P.x, y: P.y + P.rayon, z: P.z };

describe("le vent", () => {
  it("est horizontal partout, et ne tombe jamais", () => {
    for (let i = 0; i < 400; i++) {
      const d = new Vector3(Math.sin(i * 1.3), Math.cos(i * 0.7), Math.sin(i * 2.1 + 1)).normalize();
      const p = { x: P.x + d.x * P.rayon, y: P.y + d.y * P.rayon, z: P.z + d.z * P.rayon };
      const w = vent(p.x, p.y, p.z, i * 9000, { x: 0, y: 0, z: 0 });
      const force = Math.hypot(w.x, w.y, w.z);
      expect(force).toBeGreaterThan(VENT_MIN * 0.89);
      expect(force).toBeLessThanOrEqual(1.0001);
      expect(Math.abs(w.x * d.x + w.y * d.y + w.z * d.z)).toBeLessThan(1e-6);
    }
  });

  it("tourne avec le temps : à l'île, il vient de partout en un quart d'heure", () => {
    const a = vent(NORD.x, NORD.y, NORD.z, 0, { x: 0, y: 0, z: 0 });
    const b = vent(NORD.x, NORD.y, NORD.z, 7 * 60_000, { x: 0, y: 0, z: 0 });
    expect(a.x * b.x + a.z * b.z).toBeLessThan(-0.5);
  });
});

describe("la polaire du voilier", () => {
  it("rien face au vent, le meilleur au travers et au largue, un peu moins vent arrière", () => {
    expect(polaire(0)).toBe(0);
    expect(polaire(FACE_AU_VENT - 0.01)).toBe(0);
    expect(polaire((45 * Math.PI) / 180)).toBeGreaterThan(0.5);
    expect(polaire(Math.PI / 2)).toBe(1);
    expect(polaire(Math.PI)).toBeLessThan(0.8);
    expect(polaire(Math.PI)).toBeGreaterThan(0.6);
    expect(polaire(-Math.PI / 2)).toBe(polaire(Math.PI / 2));
  });

  it("remonter au vent en tirant des bords reste possible (le près avance vraiment vers le vent)", () => {
    const pres = (45 * Math.PI) / 180;
    expect(polaire(pres) * Math.cos(pres)).toBeGreaterThan(0.4);
  });

  it("nomme les allures", () => {
    expect(allure(0.1)).toBe("Face au vent");
    expect(allure(Math.PI / 2)).toBe("Travers");
    expect(allure(-3)).toBe("Vent arrière");
  });

  it("dit de quel côté vient le vent", () => {
    const u = { x: 0, y: 1, z: 0 };
    const nez = { x: 0, y: 0, z: 1 };
    // Le vent souffle vers -x : il vient de +x, la droite d'un bateau qui regarde +z.
    expect(angleAuVent(u, nez, { x: -1, y: 0, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(angleAuVent(u, nez, { x: 1, y: 0, z: 0 })).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(angleAuVent(u, nez, { x: 0, y: 0, z: -1 }))).toBeCloseTo(0);
  });
});

describe("un pas de bateau", () => {
  const u = { x: 0, y: 1, z: 0 };
  const nez = { x: 0, y: 0, z: 1 };
  const aFlot = { x: NORD.x, y: NORD.y + FLOTTE, z: NORD.z };
  const cmd = { barre: 0, gaz: 0, saut: false, voile: false, pose: false };

  it("à flot et immobile, il reste où il est (la portance équilibre la pesanteur)", () => {
    const n = naviguer("jetski", aFlot, nez, u, { x: 0, y: 0, z: 0 }, cmd, DT, 0, navigue());
    expect(n.flotte).toBe(true);
    // physics retire ensuite G × dt.
    expect(n.v.y - 9.81 * DT).toBeCloseTo(0, 5);
  });

  it("le jet-ski accélère, et ne dépasse pas sa pointe", () => {
    let v = { x: 0, y: 0, z: 0 };
    const n = navigue();
    for (let i = 0; i < 30 * 20; i++) {
      naviguer("jetski", aFlot, nez, u, v, { ...cmd, gaz: 1 }, DT, 0, n);
      v = { x: n.v.x, y: 0, z: n.v.z };
      if (i === 30) expect(n.avance).toBeGreaterThan(7);
    }
    expect(n.avance).toBeGreaterThan(VITESSE_JET * 0.97);
    expect(n.avance).toBeLessThanOrEqual(VITESSE_JET);
  });

  it("le voilier voile affalée n'avance qu'à la rame", () => {
    let v = { x: 0, y: 0, z: 0 };
    const n = navigue();
    for (let i = 0; i < 300; i++) {
      naviguer("voilier", aFlot, nez, u, v, { ...cmd, gaz: 1 }, DT, 0, n);
      v = { x: n.v.x, y: 0, z: n.v.z };
    }
    expect(n.avance).toBeGreaterThan(1.5);
    expect(n.avance).toBeLessThan(2);
  });

  it("le bateau d'un autre (commandes inconnues) garde son erre", () => {
    const n = naviguer("jetski", aFlot, nez, u, { x: 0, y: 0, z: 9 }, { ...cmd, inerte: true }, DT, 0, navigue());
    expect(n.avance).toBeCloseTo(9);
  });

  it("un cap qui pointe en l'air donne quand même une horizontale", () => {
    for (const h of [u, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }]) {
      const out = { x: 0, y: 0, z: 0 };
      expect(cap(h, h, out)).toBe(false);
      expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1);
      expect(out.x * h.x + out.y * h.y + out.z * h.z).toBeCloseTo(0);
    }
  });
});

describe("en mer, avec Havok (comme le serveur et la prédiction)", () => {
  let havok: unknown;
  beforeAll(async () => {
    const wasm = await readFile(fileURLToPath(new URL("HavokPhysics.wasm", import.meta.resolve("@babylonjs/havok"))));
    havok = await HavokPhysics({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
  });

  /** La boule d'un joueur embarqué, posée à flot au pôle nord, le nez vers +z. */
  function enMer(sorte: Sorte) {
    const scene = new Scene(new NullEngine());
    new FreeCamera("c", Vector3.Zero(), scene);
    scene.enablePhysics(SANS_PESANTEUR.clone(), new HavokPlugin(false, havok));
    const physics = scene.getPhysicsEngine()! as unknown as { _step(dt: number): void };
    const node = new TransformNode("boule", scene);
    node.position.set(NORD.x, NORD.y + FLOTTE, NORD.z);
    node.rotationQuaternion = Quaternion.Identity();
    const body = new PhysicsBody(node, PhysicsMotionType.DYNAMIC, false, scene);
    body.shape = makeShape({ shape: "sphere", sx: 1.08, sy: 1, sz: 1, mass: 1, friction: 1, restitution: 0.2, lockRotation: false, layers: 1, collidesWith: 0xffffffff, kinematic: false, gravity: 1 }, scene);
    body.setMassProperties({ mass: 1 });
    const etat = { voile: true, barre: 0, gaz: 0, vu: navigue() };
    const conduire = conducteur({
      bord: () => ({ sorte, voile: etat.voile }),
      commande: () => etat,
      vu: (_id, n) => void Object.assign(etat.vu, n),
    });
    const c = { id: "moi", body, dt: DT, saut: false } as Conduite;
    const pas = (n: number, saut = false) => {
      for (let i = 0; i < n; i++) {
        c.saut = saut && i === 0;
        expect(conduire(c)).toBe(true);
        for (let s = 0; s < SUB_STEPS; s++) {
          gravite({ body }, DT / SUB_STEPS);
          physics._step(DT / SUB_STEPS);
        }
      }
    };
    const alt = () => altitude(node.position.x, node.position.y, node.position.z);
    /** Distance au pôle nord, le long de la mer (m). */
    const arc = () => Math.acos(Math.max(-1, Math.min(1, haut(node.position.x, node.position.y, node.position.z, { x: 0, y: 0, z: 0 }).y))) * P.rayon;
    return { node, body, etat, pas, alt, arc };
  }

  it("le jet-ski fait le tour du monde tout droit, à flot, en passant par les antipodes", () => {
    const m = enMer("jetski");
    m.etat.gaz = 1;
    let loin = 0;
    let secondes = 0;
    let haut_ = -Infinity;
    let bas = Infinity;
    // Le tour fait 2 513 m : à 17 m/s, moins de trois minutes.
    for (; secondes < 240; secondes++) {
      for (let i = 0; i < 30; i++) {
        m.pas(1);
        loin = Math.max(loin, m.arc());
      }
      if (secondes > 2) {
        haut_ = Math.max(haut_, m.alt());
        bas = Math.min(bas, m.alt());
      }
      if (loin > Math.PI * P.rayon - 5 && m.arc() < 10) break;
    }
    // Il est passé à moins de 5 m du pôle sud sans changer de cap, et il est revenu.
    expect(loin).toBeGreaterThan(Math.PI * P.rayon - 5);
    expect(m.arc()).toBeLessThan(10);
    expect(secondes).toBeLessThan(170);
    expect(secondes).toBeGreaterThan(140);
    expect(haut_).toBeLessThan(FLOTTE + 0.1);
    expect(bas).toBeGreaterThan(FLOTTE - 0.1);
  });

  it("il tourne à la barre, et revient droit quand on la lâche", () => {
    const m = enMer("jetski");
    m.etat.gaz = 1;
    m.pas(60);
    const avant = new Vector3(0, 0, 1).applyRotationQuaternion(m.node.rotationQuaternion!);
    m.etat.barre = 1;
    m.pas(30);
    const apres = new Vector3(0, 0, 1).applyRotationQuaternion(m.node.rotationQuaternion!);
    // Barre à droite : le nez part vers +x (la droite de qui regarde +z, le haut en +y).
    expect(apres.x - avant.x).toBeGreaterThan(0.5);
    m.etat.barre = 0;
    m.pas(5);
    const w = m.body.getAngularVelocity();
    expect(Math.abs(w.y)).toBeLessThan(0.05);
  });

  it("il saute, puis retombe à flot", () => {
    const m = enMer("jetski");
    m.pas(30);
    m.pas(1, true);
    let top = 0;
    for (let i = 0; i < 20; i++) {
      m.pas(1);
      top = Math.max(top, m.alt());
    }
    expect(top).toBeGreaterThan(FLOTTE + 0.9);
    m.pas(90);
    expect(m.alt()).toBeCloseTo(FLOTTE, 1);
  });

  it("le voilier avance au vent, cale face à lui, et repart en abattant", () => {
    const m = enMer("voilier");
    // On le met vent de travers.
    const p = m.node.position;
    const w = vent(p.x, p.y, p.z, Date.now(), { x: 0, y: 0, z: 0 });
    const lacet = (cible: number) => {
      // Tourne (à la rame) jusqu'à l'angle au vent voulu.
      m.etat.gaz = 1;
      for (let i = 0; i < 600 && Math.abs(Math.abs(m.etat.vu.auVent) - cible) > 0.06; i++) {
        m.etat.barre = Math.abs(m.etat.vu.auVent) > cible ? Math.sign(m.etat.vu.auVent) : -Math.sign(m.etat.vu.auVent);
        m.pas(1);
      }
      m.etat.barre = 0;
      m.etat.gaz = 0;
    };
    expect(Math.hypot(w.x, w.y, w.z)).toBeGreaterThan(0.5);
    m.pas(2);
    lacet(Math.PI / 2);
    m.pas(30 * 12);
    expect(Math.abs(m.etat.vu.auVent)).toBeGreaterThan(1.2);
    expect(m.etat.vu.avance).toBeGreaterThan(VITESSE_VOILE * 0.5);
    lacet(0.1);
    m.pas(30 * 20);
    expect(m.etat.vu.avance).toBeLessThan(0.5);
    lacet(2);
    m.pas(30 * 10);
    expect(m.etat.vu.avance).toBeGreaterThan(VITESSE_VOILE * 0.45);
    expect(m.alt()).toBeCloseTo(FLOTTE, 1);
  });
});

describe("les amarres et le Caillou", () => {
  it("il y a des voiliers et des jet-skis autour de l'île, dans l'eau, pas les uns sur les autres", async () => {
    const { AMARRES, LARGE } = await import("./lieux.js");
    const { hauteur } = await import("../ile-sauvage/terrain.js");
    const ile = AMARRES.filter((a) => !a.caillou);
    expect(ile.filter((a) => a.sorte === "voilier").length).toBeGreaterThanOrEqual(8);
    expect(ile.filter((a) => a.sorte === "jetski").length).toBeGreaterThanOrEqual(8);
    for (const a of ile) {
      // Assez près pour qu'embarquer ne lance pas le chrono du tour du monde, et les pieds dans l'eau.
      expect(Math.hypot(a.x, a.z)).toBeLessThan(LARGE - 20);
      expect(hauteur(a.x, a.z), `${a.sorte} en (${a.x.toFixed(0)}, ${a.z.toFixed(0)})`).toBeLessThan(-0.3);
      for (const b of ile) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5);
    }
    expect(AMARRES.filter((a) => a.caillou).length).toBe(4);
  });

  it("le Caillou est pile aux antipodes, au niveau de la mer", async () => {
    const { auCaillou, DEMI_TOUR } = await import("./lieux.js");
    const c = auCaillou(0, 0, 0);
    expect(altitude(c.x, c.y, c.z)).toBeCloseTo(0, 3);
    expect(haut(c.x, c.y, c.z, { x: 0, y: 0, z: 0 }).y).toBeCloseTo(-1, 5);
    expect(DEMI_TOUR).toBeCloseTo(Math.PI * P.rayon, 3);
    // 14 m plus loin, toujours au ras de l'eau quand on suit la mer.
    const d = auCaillou(14, 0, 0, 0, true);
    expect(altitude(d.x, d.y, d.z)).toBeCloseTo(0, 2);
  });
});
