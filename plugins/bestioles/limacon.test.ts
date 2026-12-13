import { describe, expect, it } from "vitest";
import { haut } from "../physics/planete.js";
import { presDeLEnclos, pointEnclos, ENCLOS_R } from "./enclos.js";
import { assainirEquipe, EQUIPE_MAX, equipeDepuisTexte, equipeParDefaut, equipeVersTexte, MACONNE, PAR_CLE, reserveDe } from "./especes.js";
import { chanceDeCapture } from "./lancer.js";
import { composerColimacon, composerLimacon, OS_COLIMACON, OS_LIMACON, truelle } from "./limacon.js";
import { fissures, HAUTEUR, LARGEUR, LARGEUR_MEURTRIERE, montee, MONTEE_S, mureBestiole, mureJoueur, ouvrageDe, plan, poser, RANGS, type Sol } from "./murs.js";
import { REPOS, type Etat } from "./squelette.js";

/** Un coin de l'île, sur la planète : le sol est plat, juste sous le point visé. */
const ICI = { x: 0, y: -150, z: 0 };
const UP = haut(ICI.x, ICI.y, ICI.z, { x: 0, y: 0, z: 0 });
const plat = (de: { x: number; y: number; z: number }, a: { x: number; y: number; z: number }): Sol => ({
  x: (de.x + a.x) / 2,
  y: ICI.y,
  z: (de.z + a.z) / 2,
  nx: UP.x,
  ny: UP.y,
  nz: UP.z,
});
const DEVANT = { x: 0, y: 0, z: 1 };

describe("les murs du Limaçon", () => {
  it("le Limaçon bâtit un mur, à ★★★ un mur à meurtrière, le Colimaçon un bastion", () => {
    expect(ouvrageDe("limacon", 1)).toBe("mur");
    expect(ouvrageDe("limacon", 1.4)).toBe("meurtriere");
    expect(ouvrageDe("colimacon", 1.4)).toBe("bastion");
    expect(plan("mur")).toHaveLength(1);
    expect(plan("mur")[0]!.largeur).toBe(LARGEUR);
    // La meurtrière : deux demi-pans qui laissent une fente au milieu, dans la largeur annoncée.
    const m = plan("meurtriere");
    expect(m).toHaveLength(2);
    expect(m[0]!.coupe * m[1]!.coupe).toBe(-1);
    const bords = m.flatMap((p) => [p.x - p.largeur / 2, p.x + p.largeur / 2]).sort((a, b) => a - b);
    expect(bords[3]! - bords[0]!).toBeCloseTo(LARGEUR_MEURTRIERE, 5);
    expect(bords[2]! - bords[1]!).toBeGreaterThan(0.15);
    // Le bastion : la meurtrière au centre, une aile de chaque côté, repliées vers le bâtisseur.
    const b = plan("bastion");
    expect(b).toHaveLength(4);
    const ailes = b.filter((p) => p.lacet !== 0);
    expect(ailes).toHaveLength(2);
    expect(ailes[0]!.x).toBeCloseTo(-ailes[1]!.x, 5);
    for (const a of ailes) expect(a.z).toBeLessThan(0);
    for (const p of [...plan("mur"), ...m, ...b, ...plan("muret")]) expect(p.pv).toBeGreaterThan(0);
  });

  it("se pose debout sur le sol, face au regard, et refuse le vide ou la pente", () => {
    const poses = poser("mur", ICI, DEVANT, plat);
    expect(Array.isArray(poses)).toBe(true);
    if (!Array.isArray(poses)) return;
    expect(poses).toHaveLength(1);
    // Son centre est à mi-hauteur au-dessus du sol (un peu enfoncé), et il se dresse vers le haut.
    const c = poses[0]!.centre;
    const dessus = (c.x - ICI.x) * UP.x + (c.y - ICI.y) * UP.y + (c.z - ICI.z) * UP.z;
    expect(dessus).toBeGreaterThan(HAUTEUR / 2 - 0.4);
    expect(dessus).toBeLessThan(HAUTEUR / 2);
    expect(poser("mur", ICI, DEVANT, () => undefined)).toEqual({ refus: "sol" });
    expect(poser("mur", ICI, DEVANT, (de, a) => ({ ...plat(de, a), ferme: false }))).toEqual({ refus: "sol" });
    expect(poser("mur", ICI, DEVANT, (de, a) => ({ ...plat(de, a), nx: 1, ny: 0, nz: 0 }))).toEqual({ refus: "pente" });
    // Regard à la verticale : pas de sens où le tourner.
    expect(poser("mur", ICI, UP, plat)).toEqual({ refus: "sol" });
  });

  it("on ne mure personne : ni un joueur, ni une bestiole, mais on bâtit juste devant eux", () => {
    const poses = poser("mur", ICI, DEVANT, plat);
    if (!Array.isArray(poses)) throw new Error("refusé");
    const corps = (x: number, z: number) => ({ x: ICI.x + x, y: ICI.y + 0.9, z: ICI.z + z });
    expect(mureJoueur(poses, corps(0, 0))).toBe(true);
    expect(mureJoueur(poses, corps(1.2, 0.2))).toBe(true);
    expect(mureJoueur(poses, corps(0, 1.5))).toBe(false);
    expect(mureJoueur(poses, corps(LARGEUR / 2 + 1, 0))).toBe(false);
    expect(mureBestiole(poses, { x: ICI.x + 0.5, y: ICI.y, z: ICI.z }, 0.75)).toBe(true);
    expect(mureBestiole(poses, { x: ICI.x, y: ICI.y, z: ICI.z + 1.5 }, 0.75)).toBe(false);
    // Au creux du bastion, celui qui vise n'est pas pris.
    const bastion = poser("bastion", ICI, DEVANT, plat);
    if (!Array.isArray(bastion)) throw new Error("refusé");
    expect(bastion).toHaveLength(4);
    expect(mureJoueur(bastion, corps(0, -2.5))).toBe(false);
  });

  it("monte rang par rang, puis se fissure avant de tomber", () => {
    expect(montee(-1).rangs).toBe(0);
    expect(montee(0).rangs).toBe(1);
    let avant = 0;
    for (let t = 0; t <= MONTEE_S + 0.2; t += 0.02) {
      const { rangs, k } = montee(t);
      expect(rangs).toBeGreaterThanOrEqual(avant);
      expect(k).toBeCloseTo(rangs / RANGS, 6);
      avant = rangs;
    }
    expect(montee(MONTEE_S).rangs).toBe(RANGS);
    expect(montee(60).k).toBe(1);
    expect([fissures(300, 300), fissures(150, 300), fissures(40, 300)]).toEqual([0, 1, 2]);
  });
});

describe("le Limaçon et le Colimaçon", () => {
  const etats = (): Etat[] => {
    const liste: Etat[] = [];
    for (let k = 0; k <= 20; k++) {
      const u = k / 20;
      const t = { t: k * 0.37, pas: k * 0.9 };
      liste.push({ ...REPOS, ...t }, { ...REPOS, ...t, marche: u }, { ...REPOS, ...t, garde: u }, { ...REPOS, ...t, fuite: u });
      liste.push({ ...REPOS, ...t, dort: u }, { ...REPOS, ...t, bulle: u }, { ...REPOS, ...t, marche: u, garde: u, fuite: u, dort: u, bulle: u });
    }
    return liste;
  };

  it("ne nomment que des os de leur modèle, dans des angles possibles", () => {
    for (const e of etats()) {
      for (const [p, os] of [
        [composerLimacon(e), OS_LIMACON],
        [composerColimacon(e), OS_COLIMACON],
      ] as const) {
        for (const [nom, a] of Object.entries(p.os)) {
          expect(os).toHaveProperty(nom);
          for (const v of a as number[]) {
            expect(Number.isFinite(v)).toBe(true);
            expect(Math.abs(v)).toBeLessThan(2.4);
          }
        }
      }
    }
  });

  it("le coup de truelle pique vite et remonte doucement, entre 0 et 1", () => {
    for (let t = 0; t < 2; t += 0.01) {
      expect(truelle(t)).toBeGreaterThanOrEqual(0);
      expect(truelle(t)).toBeLessThanOrEqual(1);
    }
    expect(truelle(0.0625)).toBeCloseTo(1, 5);
  });

  it("le Limaçon ne fuit pas, vit près des lieux habités, et se prend pendant qu'il maçonne", () => {
    const l = PAR_CLE.get("limacon")!;
    const c = PAR_CLE.get("colimacon")!;
    expect(l.fuite).toBe(0);
    expect(l.famille).toBe("garde");
    expect(l.evolution).toBe("colimacon");
    expect(c.de).toBe("limacon");
    expect(chanceDeCapture(l, MACONNE, "touche", 1)).toBeGreaterThan(0.85);
  });
});

describe("l'équipe de trois", () => {
  const c = { bondouille: 2, pelotin: 1, flaquette: 1, canigun: 1, caminigun: 1, limacon: 1 };
  const liens = { bondouille: 20, pelotin: 10, flaquette: 12, canigun: 60, limacon: 30 };

  it("par défaut : le compagnon du moment, puis les liens les plus forts", () => {
    expect(equipeParDefaut(c, liens, "pelotin")).toEqual(["pelotin", "canigun", "limacon"]);
    // Une forme évoluée compte pour sa lignée.
    expect(equipeParDefaut(c, liens, "caminigun")).toEqual(["canigun", "limacon", "bondouille"]);
    expect(equipeParDefaut(c, liens, "")).toEqual(["canigun", "limacon", "bondouille"]);
    expect(equipeParDefaut({ bondouille: 1 }, {}, "")).toEqual(["bondouille"]);
    expect(equipeParDefaut({}, {}, "")).toEqual([]);
  });

  it("une équipe reste saine : trois au plus, sans doublon, que des lignées qu'on possède", () => {
    expect(assainirEquipe(["canigun", "canigun", "zephyrin", "caminigun", "inconnue", 3, "limacon", "pelotin", "bondouille"], c)).toEqual(["canigun", "limacon", "pelotin"]);
    expect(assainirEquipe("canigun", c)).toEqual([]);
    expect(assainirEquipe(["bondouille", "pelotin", "flaquette", "limacon"], c)).toHaveLength(EQUIPE_MAX);
    // Celui dont il ne reste que la forme évoluée garde sa place.
    expect(assainirEquipe(["canigun"], { caminigun: 1 })).toEqual(["canigun"]);
  });

  it("les autres attendent à l'enclos, et l'équipe passe en texte et revient", () => {
    const equipe = ["canigun", "limacon", "pelotin"];
    expect(reserveDe(c, equipe).sort()).toEqual(["bondouille", "flaquette"]);
    expect(equipeDepuisTexte(equipeVersTexte(equipe))).toEqual(equipe);
    expect(equipeDepuisTexte("")).toEqual([]);
    expect(equipeDepuisTexte("canigun,caminigun,truc")).toEqual(["canigun"]);
  });

  it("l'enclos : on compose son équipe à côté, pas depuis l'autre bout de l'île", () => {
    const p = pointEnclos(0, 0, { x: 0, y: 0, z: 0 }, 1);
    expect(presDeLEnclos(p)).toBe(true);
    expect(presDeLEnclos(pointEnclos(ENCLOS_R + 2, 0, { x: 0, y: 0, z: 0 }, 1))).toBe(true);
    expect(presDeLEnclos(pointEnclos(60, 0, { x: 0, y: 0, z: 0 }, 1))).toBe(false);
  });
});
