/**
 * Intérieurs : meuble les maisons de l'Île Sauvage avec les modèles du pack Cozy Interiors.
 * À chaque maison que l'île construit ("ile-sauvage:maison"), on pose une cuisine, une table
 * (où l'île met un butin), un coin salon et une chambre (à l'étage s'il y en a un), avec un peu
 * de hasard pour que deux maisons ne se ressemblent pas. Les modèles (assets/*.glb) sont
 * annoncés au client par client.ts sous le nom "cozy/<Nom>" ; leurs tailles sont dans catalogue.ts.
 *
 * Repère d'une maison : origine au centre du rez-de-chaussée, porte vers +z, murs de 0,3 m.
 * Les meubles du pack ont leur pivot en bas au centre et regardent vers -z ; les objets muraux
 * ont leur pivot au dos, sur la face du mur.
 * La maison est donnée sur la carte plate de l'île : chaque meuble est posé sur la planète d'un
 * bloc avec elle (`repere`, physics/planete.ts), comme ses murs.
 */
import { Quaternion } from "@babylonjs/core";
import type { ServerContext } from "@gloubi/server/context";
import type {} from "../ile-sauvage/types.js";
import type {} from "../physics/types.js";
import type {} from "../render/types.js";
import { repere } from "../physics/planete.js";
import { TAILLES, type Modele } from "./catalogue.js";

/** Vers où regarde le devant d'un meuble, dans le repère de la maison. */
type Face = "+z" | "-z" | "+x" | "-x";
const ROT: Record<Face, number> = { "+z": Math.PI, "-z": 0, "-x": Math.PI / 2, "+x": -Math.PI / 2 };

type Maison = { x: number; y: number; z: number; rot: number };

export default function setup(ctx: ServerContext) {
  /** Pose un modèle du pack. `solide` : une boîte de collision à sa taille. `y` : hauteur du pivot. */
  function meuble(m: Maison, nom: Modele, x: number, z: number, face: Face, y = 0, solide = false) {
    const [sx, sy, sz] = TAILLES[nom];
    const c = Math.cos(m.rot);
    const s = Math.sin(m.rot);
    const h = solide ? sy / 2 : 0;
    const q = Quaternion.RotationYawPitchRoll(m.rot + ROT[face], 0, 0);
    const id = ctx.world.create();
    const t = { x: m.x + x * c + z * s, y: m.y + y + h, z: m.z - x * s + z * c, qx: q.x, qy: q.y, qz: q.z, qw: q.w };
    ctx.component("transform")!.add(id, repere(m).versPlanete(t));
    ctx.component("modele")?.add(id, { nom: `cozy/${nom}`, echelle: 1, dy: -h, tourne: 0 });
    if (solide) ctx.component("body")?.add(id, { shape: "box", sx, sy, sz, mass: 0 });
    return id;
  }
  const larg = (nom: Modele) => TAILLES[nom][0];
  const prof = (nom: Modele) => TAILLES[nom][2];

  ctx.on("ile-sauvage:maison", (e) => {
    e.meublee = true;
    // Un hasard propre à chaque maison (le même à chaque démarrage).
    let graine = (Math.floor(e.x * 7919) ^ Math.floor(e.z * 104729)) >>> 0 || 1;
    const alea = () => {
      graine = (graine * 1664525 + 1013904223) >>> 0;
      return graine / 2 ** 32;
    };
    const un = <T>(liste: T[]): T => liste[Math.floor(alea() * liste.length)]!;

    const { w, d } = e;
    const deux = e.etages > 1;
    // Faces intérieures des murs.
    const X0 = -w / 2 + 0.3;
    const X1 = w / 2 - 0.3;
    const Z0 = -d / 2 + 0.15;
    const Z1 = d / 2 - 0.15;
    const m: Maison = e;

    // --- Cuisine : le long du mur du fond, à gauche (sous le palier s'il y a un étage).
    const cuisine: Modele[] = w >= 8 ? ["Kitchen_Fridge_Retro", "Kitchen_RangeCooker", "Kitchen_Base_Sink_1m"] : ["Kitchen_Fridge_Retro", "Kitchen_RangeCooker"];
    let cx = X0 + 0.05;
    for (const nom of cuisine) {
      const x = cx + larg(nom) / 2;
      meuble(m, nom, x, Z0 + prof(nom) / 2, "+z", 0, true);
      if (nom === "Kitchen_RangeCooker") {
        meuble(m, "Kitchen_Kettle", x - 0.25, Z0 + 0.3, "+z", 0.9);
        meuble(m, "Kitchen_WallShelf_Open_0p6m", x, Z0, "+z", 1.8);
      }
      cx += larg(nom);
    }

    // --- La table, deux chaises et un tapis. L'île y pose un butin.
    const tx = deux ? X0 + 2.6 : X0 + 1.45;
    const tz = Math.min(0.4, Z1 - 1.5);
    meuble(m, un(["Decor_Rug_BraidedOval", "Decor_Rug_SmallRect"] as Modele[]), tx, tz, "+z");
    meuble(m, "Kitchen_Table", tx, tz, "+z", 0, true);
    meuble(m, "Kitchen_Chair", tx, tz - 0.62, "+z");
    meuble(m, "Kitchen_Chair", tx + (alea() - 0.5) * 0.4, tz + 0.62, "-z");
    meuble(m, un(["Kitchen_FruitBowl", "Decor_Jug_Tulips", "Living_Candle_Cluster"] as Modele[]), tx - 0.4, tz, "+z", 0.75);
    e.table = { x: tx + 0.3, z: tz, y: 0.8 };

    // --- Coin salon : un fauteuil contre le mur de droite, une lampe, une bibliothèque basse.
    const fauteuil = un(["Living_Armchair_Wingback", "Living_RockingChair", "Bedroom_Armchair_Reading"] as Modele[]);
    meuble(m, fauteuil, X1 - prof(fauteuil) / 2, Z1 - 2, "-x", 0, true);
    meuble(m, "Living_Lamp_Floor", X1 - 0.25, Z1 - 1.25, "-x");
    meuble(m, "Living_Bookcase_Low", 1.4, Z1 - prof("Living_Bookcase_Low") / 2, "-z", 0, true);
    meuble(m, "Decor_Clock_Round", 1.4, Z1, "-z", 1.8);
    meuble(m, "Decor_Doormat", 0, Z1 - 0.3, "-z");
    if (deux) {
      // Pas de lit en bas : un canapé et une table basse au fond à droite.
      const canape: Modele = w >= 8 ? "Living_Sofa_ThreeSeat" : "Living_Sofa_Loveseat";
      const sx = X1 - larg(canape) / 2 - 0.05;
      meuble(m, canape, sx, Z0 + prof(canape) / 2, "+z", 0, true);
      meuble(m, "Decor_Rug_Round", sx, Z0 + prof(canape) + 0.4, "+z");
      meuble(m, "Living_CoffeeTable", sx, Z0 + prof(canape) + 0.55, "+z", 0, true);
    } else {
      meuble(m, un(["Decor_Plant_SnakePlant", "Decor_Plant_Monstera", "Decor_Plant_OliveTree"] as Modele[]), X0 + 0.45, Z1 - 0.45, "+z");
    }

    // --- Chambre : à l'étage s'il y en a un, sinon au fond à droite.
    const y = deux ? e.etage : 0;
    const lit: Modele = d >= 6 || w >= 8 ? "Bedroom_Bed_Double" : "Bedroom_Bed_Single";
    const L = prof(lit);
    const W = larg(lit);
    meuble(m, lit, X1 - L / 2, Z0 + W / 2 + 0.05, "-x", y, true);
    meuble(m, "Decor_Frame_Medium", X1, Z0 + W / 2 + 0.05, "-x", y + 1.45);
    // La table de nuit, sauf si elle gênerait la porte de droite (grandes maisons sans étage).
    if (deux || d <= 6) {
      const tn = Z0 + W + 0.3;
      meuble(m, "Bedroom_BedsideTable_Drawer", X1 - 0.25, tn, "-x", y, true);
      meuble(m, "Bedroom_Lamp_Bedside", X1 - 0.25, tn, "-x", y + 0.58);
    }
    meuble(m, "Decor_Rug_Sheepskin", X1 - 1.2, Z0 + W + 0.7, "+z", y);
    if (deux) {
      meuble(m, "Bedroom_BlanketChest", X1 - L - 0.3, Z0 + W / 2 + 0.05, "-x", y, true);
      meuble(m, "Bedroom_Wardrobe_Double", 0, Z1 - prof("Bedroom_Wardrobe_Double") / 2, "-z", y, true);
      meuble(m, un(["Decor_Plant_Monstera", "Decor_Plant_FernStand", "Decor_Plant_OliveTree"] as Modele[]), X1 - 0.6, Z1 - 0.6, "-z", y);
      meuble(m, "Decor_Rug_Round", 0.6, 0.3, "+z", y);
    } else {
      // Armoire étroite contre le mur de gauche, entre la cuisine et la fenêtre (si elle tient).
      const a: Modele = "Bedroom_Wardrobe_Narrow";
      const z0 = Z0 + 0.75;
      const z1 = -0.65;
      if (z1 - z0 >= larg(a)) meuble(m, a, X0 + prof(a) / 2, (z0 + z1) / 2, "+x", 0, true);
    }
  });
}
