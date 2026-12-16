/**
 * La Bueno Bank : un vrai bâtiment (colonnes, fronton, dôme) sur l'île au sud de la Place, là où
 * était la Fosse à Balles. Dedans, un banquier derrière son guichet et un coffre-fort plein de snacks.
 *
 * - Les euros de la banque de l'entreprise (compte 512 de GloubiCompta) s'y changent en bueno
 *   dollars : 1 B$ = 1 €, passé en compta (6257 Réceptions / 512). Pas d'euros, pas de B$.
 * - Les B$ achètent les snacks du coffre (stock partagé). Il ne se remplit pas tout seul : quelqu'un
 *   doit payer le réassort au guichet, en euros (607 Achats de marchandises / 512).
 * - Coffre vide : le Grand Jeûne. Un cortège manifeste devant la banque (pancartes « COFFRE VIDE
 *   DEPUIS X JOURS », X compté depuis que le coffre s'est vidé dans le jeu), une banderole l'affiche
 *   sur les colonnes, jusqu'au réassort.
 * - Une pétition se signe au pupitre sous le portique (une signature par compte), et s'imprime.
 * - Payer un repas au banquier (5 €, pris à la banque) rapporte 7 B$ (il digère 30 minutes).
 * - Un prêt donne X B$ au joueur, tout de suite, avec un chèque de -X B$.
 *   Encaisser ce chèque retire X B$ de son compte : c'est le remboursement.
 *
 * Ce qui appartient à un joueur (B$, sac, chèques) est rangé sous son compte.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import type {} from "../compta/types.js";
import { ILES } from "../archipel/lieux.js";
import { hauteur, MER, penteBrute } from "../ile-sauvage/terrain.js";
import { planetiser, type Vec } from "../physics/planete.js";
import "./types.js";
import {
  BANQUIER, BATIMENT, CHANTS_JEUNE, COFFRE, type CompteBueno, depuisTexte, digestion, eur, fusionner, GUICHET, joursVide,
  lireCompte, MANIF, ORIGINE, PETITION, PORTEE_COFFRE, PORTEE_GUICHET, PORTEE_PUPITRE, prixDollars, prixReassort, prixRepas,
  PUPITRE, QUETE, REGLES, type Signature, SLOGANS_JEUNE, SNACKS, snack, stockTotal, totalPerdus, bd,
} from "./regles.js";

/** Ce que le client reçoit : son compte, et l'état de la banque. */
export interface VueBueno {
  compte: CompteBueno;
  stock: Record<string, number>;
  /** Solde de la banque de l'entreprise (compte 512), en centimes ; null si la compta n'est pas là. */
  banque: number | null;
  /** Temps (ms) avant que le banquier ait de nouveau faim (pour ce joueur). */
  digestion: number;
}

/** La pétition, telle que le client la reçoit. */
export interface VuePetition {
  signatures: Signature[];
  /** Ce joueur a-t-il signé ? Son mot, s'il en a laissé un. */
  signe: boolean;
  mot: string;
  /** Moment où le coffre s'est vidé (ms), 0 s'il est plein. */
  videDepuis: number;
}
interface SignatureStockee extends Signature {
  compte: string;
}

interface Piece {
  x: number;
  y: number;
  z: number;
  kind?: string;
  sx: number;
  /** Par défaut sx (sphère). */
  sy?: number;
  sz?: number;
  color: string;
  glow?: number;
  /** Debout contre un mur de fond (rotation de 90° autour de x) : un disque ou un anneau. */
  debout?: boolean;
  /** Solide (corps physique immobile) ? Par défaut oui pour box et cylinder. */
  solide?: boolean;
}

const DIT_BONJOUR = [
  "Bienvenue à la Bueno Bank ! Ici, le bueno dollar est roi.",
  "Un petit prêt ? Un petit Bueno ? Approchez du guichet.",
  "Le coffre est plein. Enfin, presque.",
];
const DIT_JEUNE = [
  "Le coffre est vide. Je… je n'ai plus rien à vous vendre.",
  "Vous entendez ces gens dehors ? Ils ont faim. Moi aussi.",
  "J'ai perdu mes snacks partout dans le monde… Aidez-moi à les retrouver ! Onglet Quête.",
  "On en a vu en bas, sur l'Île Sauvage. Ramenez-les-moi, s'il vous plaît.",
  "Je garde un coffre-fort vide. C'est ça, ma vie maintenant.",
  "Signez la pétition, au pupitre sous le portique. Ça ne peut pas faire de mal.",
];

/** Pièces d'un manifestant, relatives au corps, dans son repère (+z = devant). */
const PIECES = [
  { dx: 0, dy: 0.9, dz: 0, shape: { kind: "sphere", sx: 0.5, sy: 0.5, sz: 0.5, color: "#e8c39e" } }, // tête
  { dx: 0.35, dy: 1.0, dz: 0.1, shape: { kind: "box", sx: 0.06, sy: 1.5, sz: 0.06, color: "#7a5230" } }, // manche
  { dx: 0.35, dy: 1.85, dz: 0.1, shape: { kind: "box", sx: 1.1, sy: 0.6, sz: 0.05, color: "#fff7e8" }, pancarte: true }, // panneau
];
const COULEURS_MANIF = ["#f4a23c", "#5b3a24", "#d62828", "#c9a227", "#2c5aa0", "#3a7d44"];
const HAUTEUR = 0.6;
interface Manifestant {
  racine: string;
  pieces: string[];
  theta: number;
  slogan: number;
}

export default function setup(ctx: ServerContext) {
  // ---------------------------------------------------------------- le bâtiment
  /** Pose une pièce en coordonnées locales du bâtiment (origine au sol, au centre ; façade vers +z). */
  function poser(p: Piece): string {
    const id = ctx.world.create();
    const kind = p.kind ?? "box";
    const sz = p.sz ?? p.sx;
    const q = p.debout ? { qx: Math.SQRT1_2, qy: 0, qz: 0, qw: Math.SQRT1_2 } : {};
    ctx.component("transform")!.add(id, { x: ORIGINE.x + p.x, y: ORIGINE.y + p.y, z: ORIGINE.z + p.z, ...q });
    ctx.component("shape")?.add(id, { kind, sx: p.sx, sy: p.sy ?? p.sx, sz, color: p.color, glow: p.glow ?? 0 });
    const solide = p.solide ?? (kind === "box" || kind === "cylinder");
    if (solide && (kind === "box" || kind === "cylinder")) ctx.component("body")?.add(id, { shape: kind, sx: p.sx, sy: p.sy ?? p.sx, sz, mass: 0 });
    return id;
  }
  const deco = (p: Piece) => poser({ ...p, solide: false });

  function batiment() {
    const { L, P, H, mur, porte, porteH, portique } = BATIMENT;
    const PIERRE = "#efe6d2";
    const PIERRE_SOMBRE = "#d8ccb0";
    const OR = "#e0b040";
    const CHOCO = "#5b3a24";

    // Sol : un dallage en damier crème et chocolat (posé sur l'herbe de l'île).
    const nx = 4;
    const nz = 3;
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        deco({ x: -L / 2 + (L / nx) * (i + 0.5), y: 0.03, z: -P / 2 + (P / nz) * (j + 0.5), sx: L / nx, sy: 0.06, sz: P / nz, color: (i + j) % 2 ? "#f6eedb" : "#8a5a33" });
      }
    }

    // Murs (solides). Façade percée d'une porte au milieu.
    poser({ x: 0, y: H / 2, z: -P / 2 + mur / 2, sx: L, sy: H, sz: mur, color: PIERRE }); // fond
    poser({ x: -L / 2 + mur / 2, y: H / 2, z: 0, sx: mur, sy: H, sz: P, color: PIERRE }); // gauche
    poser({ x: L / 2 - mur / 2, y: H / 2, z: 0, sx: mur, sy: H, sz: P, color: PIERRE }); // droite
    const cote = (L - porte) / 2;
    for (const s of [-1, 1]) poser({ x: s * (porte / 2 + cote / 2), y: H / 2, z: P / 2 - mur / 2, sx: cote, sy: H, sz: mur, color: PIERRE });
    poser({ x: 0, y: (porteH + H) / 2, z: P / 2 - mur / 2, sx: porte, sy: H - porteH, sz: mur, color: PIERRE }); // linteau
    // Encadrement doré de la porte.
    for (const s of [-1, 1]) deco({ x: s * (porte / 2 + 0.1), y: porteH / 2, z: P / 2 + 0.02, sx: 0.2, sy: porteH, sz: 0.1, color: OR, glow: 0.2 });
    deco({ x: 0, y: porteH + 0.1, z: P / 2 + 0.02, sx: porte + 0.4, sy: 0.2, sz: 0.1, color: OR, glow: 0.2 });

    // Fenêtres hautes qui luisent (dehors), sur les côtés et en façade.
    for (const z of [-3.5, 0, 3.5]) {
      for (const s of [-1, 1]) deco({ x: s * (L / 2 + 0.03), y: 3.6, z, sx: 0.06, sy: 2.2, sz: 1.4, color: "#ffe9a8", glow: 0.7 });
    }
    for (const x of [-5.5, 5.5]) deco({ x, y: 3.6, z: P / 2 + 0.03, sx: 1.4, sy: 2.2, sz: 0.06, color: "#ffe9a8", glow: 0.7 });

    // Toit plat, corniche, et un dôme doré.
    poser({ x: 0, y: H + 0.2, z: 0, sx: L + 0.6, sy: 0.4, sz: P + 0.6, color: PIERRE_SOMBRE });
    deco({ x: 0, y: H + 0.5, z: 0, sx: L - 1, sy: 0.2, sz: P - 1, color: PIERRE });
    // (le bas du dôme reste caché dans le toit : rien ne dépasse au plafond)
    deco({ x: 0, y: H + 1.0, z: -1, kind: "cylinder", sx: 5.4, sy: 1.6, color: PIERRE_SOMBRE });
    deco({ x: 0, y: H + 2.0, z: -1, kind: "ellipsoid", sx: 5, sy: 3.6, sz: 5, color: "#f4a23c", glow: 0.15 });
    deco({ x: 0, y: H + 4.1, z: -1, kind: "sphere", sx: 0.7, color: OR, glow: 0.8 });

    // Portique : marches, colonnes, entablement et fronton (en gradins).
    const zp = P / 2 + portique / 2;
    poser({ x: 0, y: 0.12, z: zp, sx: L - 1, sy: 0.24, sz: portique, color: PIERRE_SOMBRE });
    poser({ x: 0, y: 0.06, z: P / 2 + portique + 0.5, sx: L - 3, sy: 0.12, sz: 1, color: PIERRE_SOMBRE });
    for (const x of [-6.4, -3.2, 3.2, 6.4]) {
      poser({ x, y: 0.24 + 0.2, z: zp + 0.6, sx: 1.1, sy: 0.4, sz: 1.1, color: PIERRE_SOMBRE }); // base
      poser({ x, y: 0.24 + (H - 0.24) / 2, z: zp + 0.6, kind: "cylinder", sx: 0.8, sy: H - 0.24, color: "#fbf6ea" });
      deco({ x, y: H - 0.15, z: zp + 0.6, sx: 1.1, sy: 0.3, sz: 1.1, color: PIERRE_SOMBRE }); // chapiteau
    }
    poser({ x: 0, y: H + 0.2, z: zp, sx: L - 0.6, sy: 0.4, sz: portique + 0.4, color: PIERRE_SOMBRE });
    deco({ x: 0, y: H + 0.85, z: P / 2 + portique + 0.15, sx: L - 1.4, sy: 0.9, sz: 0.3, color: "#fbf6ea" }); // frise (l'enseigne y est collée côté client)
    for (const [k, w] of [[0, 14], [1, 10], [2, 6], [3, 2.4]] as const) {
      deco({ x: 0, y: H + 1.5 + k * 0.45, z: P / 2 + portique - 0.1, sx: w, sy: 0.45, sz: 0.4, color: k % 2 ? PIERRE : PIERRE_SOMBRE });
    }
    deco({ x: 0, y: H + 2.4, z: P / 2 + portique + 0.15, kind: "sphere", sx: 0.9, sy: 0.9, sz: 0.2, color: "#f4a23c", glow: 0.6 }); // médaillon B$

    // Le guichet : comptoir chocolat et crème, vitre, sonnette.
    poser({ x: 0, y: 0.55, z: -0.6, sx: 8, sy: 1.1, sz: 0.8, color: CHOCO });
    deco({ x: 0, y: 1.12, z: -0.6, sx: 8.2, sy: 0.06, sz: 0.95, color: "#f6eedb" });
    for (const x of [-4, -1.4, 1.4, 4]) deco({ x, y: 1.75, z: -0.85, sx: 0.08, sy: 1.2, sz: 0.08, color: OR });
    deco({ x: 0, y: 2.38, z: -0.85, sx: 8.1, sy: 0.08, sz: 0.1, color: OR }); // barre dorée (pas de vitre : on voit le banquier)
    deco({ x: 0.9, y: 1.2, z: -0.3, kind: "cone", sx: 0.25, sy: 0.15, sz: 0, color: OR, glow: 0.4 }); // sonnette
    deco({ x: -0.9, y: 1.18, z: -0.35, sx: 0.5, sy: 0.04, sz: 0.3, color: "#ffffff" }); // un chèque qui traîne

    // Le coffre-fort : un vieux Fichet chocolat, plaque dorée, poignée chromée, serrure.
    const cx = COFFRE.x - ORIGINE.x;
    const cz = COFFRE.z - ORIGINE.z;
    poser({ x: cx, y: 0.45, z: cz, sx: 1.3, sy: 0.9, sz: 1.05, color: "#3d2a1e" }); // socle
    deco({ x: cx, y: 0.92, z: cz, sx: 1.4, sy: 0.08, sz: 1.12, color: "#111111" }); // moulure
    poser({ x: cx, y: 1.6, z: cz, sx: 1.2, sy: 1.3, sz: 1, color: "#4a3326" }); // corps
    deco({ x: cx, y: 2.29, z: cz, sx: 1.38, sy: 0.1, sz: 1.14, color: "#111111" }); // dessus
    deco({ x: cx, y: 1.55, z: cz + 0.51, sx: 0.85, sy: 1.0, sz: 0.04, color: "#56392a" }); // porte
    deco({ x: cx, y: 2.12, z: cz + 0.52, sx: 0.36, sy: 0.12, sz: 0.03, color: "#c9a227", glow: 0.3 }); // plaque
    deco({ x: cx - 0.15, y: 1.45, z: cz + 0.56, kind: "sphere", sx: 0.12, color: "#d8d8d8" }); // poignée
    deco({ x: cx - 0.15, y: 1.45, z: cz + 0.58, sx: 0.3, sy: 0.05, sz: 0.05, color: "#d8d8d8" });
    deco({ x: cx + 0.25, y: 1.75, z: cz + 0.54, kind: "sphere", sx: 0.16, sy: 0.16, sz: 0.04, color: "#a8893a" }); // serrure
    deco({ x: cx, y: 0.5, z: cz + 0.53, sx: 0.9, sy: 0.5, sz: 0.03, color: "#2b1d14" }); // tiroir du bas
    // Une caisse de snacks à côté du coffre, comme sur la photo.
    deco({ x: cx - 1.3, y: 0.3, z: cz + 0.2, sx: 0.8, sy: 0.6, sz: 0.6, color: "#ffd60a" });
    for (const [i, s] of SNACKS.slice(0, 5).entries()) {
      deco({ x: cx - 1.55 + (i % 3) * 0.25, y: 0.65 + Math.floor(i / 3) * 0.08, z: cz + 0.1 + (i % 2) * 0.2, sx: 0.22, sy: 0.06, sz: 0.12, color: s.couleur });
    }

    // Une grande porte de chambre forte (décor) au fond, au milieu.
    deco({ x: -2.5, y: 2.6, z: -P / 2 + mur + 0.05, kind: "cylinder", sx: 3, sy: 0.12, color: "#9aa0a6", debout: true });
    deco({ x: -2.5, y: 2.6, z: -P / 2 + mur + 0.12, kind: "torus", sx: 1.6, sy: 0.12, color: OR, glow: 0.3, debout: true });

    // Lustre et lumières.
    deco({ x: 0, y: H - 0.8, z: 2, kind: "sphere", sx: 0.6, color: "#fff3c4", glow: 1 });
    deco({ x: 0, y: H - 0.4, z: 2, sx: 0.05, sy: 0.8, sz: 0.05, color: OR });
    const lampe = deco({ x: 0, y: H - 0.8, z: 2, kind: "sphere", sx: 0.01, color: "#fff3c4" });
    ctx.component("lumiere")?.add(lampe, { couleur: "#ffe2a8", portee: 14, intensite: 1.2, nuit: false });
    const lampeCoffre = deco({ x: cx, y: 3.5, z: cz + 1, kind: "sphere", sx: 0.3, color: "#fff3c4", glow: 1 });
    ctx.component("lumiere")?.add(lampeCoffre, { couleur: "#ffd59a", portee: 6, intensite: 0.8, nuit: false });
    for (const x of [-5, 5]) {
      const l = deco({ x, y: 2.4, z: P / 2 + portique + 0.2, kind: "sphere", sx: 0.4, color: "#ffcf70", glow: 1 });
      ctx.component("lumiere")?.add(l, { couleur: "#ffcf70", portee: 9 });
    }

    // Plantes en pot devant l'entrée.
    for (const s of [-1, 1]) {
      deco({ x: s * 7.6, y: 0.35, z: P / 2 + portique + 0.6, kind: "cylinder", sx: 0.8, sy: 0.7, color: "#a0522d" });
      deco({ x: s * 7.6, y: 1.1, z: P / 2 + portique + 0.6, kind: "ellipsoid", sx: 1.2, sy: 1.1, sz: 1.2, color: "#3a7d44" });
    }

    // Le pupitre de la pétition, sous le portique, à gauche de la porte : un registre ouvert et une plume.
    const px = PUPITRE.x - ORIGINE.x;
    const pz = PUPITRE.z - ORIGINE.z;
    poser({ x: px, y: 0.24 + 0.5, z: pz, sx: 0.8, sy: 1.0, sz: 0.5, color: CHOCO });
    deco({ x: px, y: 1.3, z: pz, sx: 1.0, sy: 0.08, sz: 0.7, color: "#8a5a33" });
    deco({ x: px - 0.2, y: 1.35, z: pz + 0.05, sx: 0.4, sy: 0.02, sz: 0.5, color: "#fffdf6" }); // le registre
    deco({ x: px + 0.2, y: 1.35, z: pz + 0.05, sx: 0.4, sy: 0.02, sz: 0.5, color: "#f6eedb" });
    deco({ x: px + 0.35, y: 1.5, z: pz - 0.1, sx: 0.03, sy: 0.35, sz: 0.03, color: "#ffffff" }); // la plume
    deco({ x: px - 0.38, y: 1.4, z: pz - 0.15, kind: "cylinder", sx: 0.12, sy: 0.12, color: "#111111" }); // l'encrier

    // Le banquier : costume chocolat, cravate orange Bueno, lunettes dorées.
    const bx = BANQUIER.x - ORIGINE.x;
    const bz = BANQUIER.z - ORIGINE.z;
    poser({ x: bx, y: 0.75, z: bz, kind: "cylinder", sx: 0.95, sy: 1.5, color: "#4a2f1d" });
    deco({ x: bx, y: 1.75, z: bz, kind: "sphere", sx: 0.6, color: "#f0cfa8" });
    deco({ x: bx, y: 2.03, z: bz, kind: "ellipsoid", sx: 0.62, sy: 0.25, sz: 0.62, color: "#2b2b2b" }); // cheveux
    for (const s of [-1, 1]) deco({ x: bx + s * 0.12, y: 1.8, z: bz + 0.28, kind: "torus", sx: 0.16, sy: 0.04, color: OR });
    deco({ x: bx, y: 1.25, z: bz + 0.47, sx: 0.14, sy: 0.45, sz: 0.04, color: "#f4a23c", glow: 0.2 }); // cravate
    deco({ x: bx, y: 1.4, z: bz + 0.45, sx: 0.4, sy: 0.12, sz: 0.04, color: "#ffffff" }); // col
  }

  const jeuneC = ctx.defineComponent("buenoJeune", { depuis: "float64", signatures: "uint32", quete: "uint16" });
  const snacksPerdusC = ctx.defineComponent("snackPerdu", { cle: "string" });
  const pancartes = ctx.defineComponent("pancarteBueno", { slogan: "string" });
  let jeune: string | undefined;

  ctx.on("world:ready", () => {
    batiment();
    jeune = ctx.world.create();
    jeuneC.add(jeune, { depuis: videDepuis, signatures: petition.length, quete: etatQuete.n });
    if (videDepuis) recruter();
  });

  // ---------------------------------------------------------------- l'argent
  const cle = (compte: string) => `compte:${compte}`;
  const lire = (compte: string) => lireCompte(ctx.store.get(cle(compte)));
  const ecrire = (compte: string, c: CompteBueno) => ctx.store.set(cle(compte), c);

  const stock: Record<string, number> = {};
  const stockLu = ctx.store.get<Record<string, number>>("stock") ?? {};
  for (const s of SNACKS) stock[s.cle] = Math.min(REGLES.stockMax, Math.max(0, Math.floor(stockLu[s.cle] ?? REGLES.stockMax)));
  // Une fois, au premier démarrage avec le Grand Jeûne : le coffre part vide (comme la vraie Bueno Bank).
  // Il ne se re-remplit ensuite qu'avec un réassort ; ce drapeau empêche de le revider à chaque démarrage.
  if (!ctx.store.get<boolean>("videAuDepart")) {
    for (const s of SNACKS) stock[s.cle] = 0;
    ctx.store.set("stock", stock);
    ctx.store.set("videAuDepart", true);
  }
  let numeroCheque = ctx.store.get<number>("cheques") ?? 0;

  /** Solde du compte 512 (centimes), ou null si GloubiCompta n'est pas là. */
  const banque = (): number | null => {
    const d: GameEvents["compta:soldes"] = { comptes: ["512"], soldes: {} };
    ctx.emit("compta:soldes", d);
    return "512" in d.soldes ? d.soldes["512"]! : null;
  };
  /**
   * Paie `centimes` d'euros avec la banque de l'entreprise (6257 Réceptions / 512).
   * Refusé si la banque n'a pas de quoi : renvoie le message d'erreur, ou undefined si c'est payé.
   */
  const payerEuros = (centimes: number, libelle: string, charge = "6257"): string | undefined => {
    const solde = banque();
    if (solde === null) return "Le logiciel de compta n'est pas là : la banque est fermée.";
    if (solde < centimes) return `La banque de l'entreprise (compte 512) n'a que ${eur(solde)} : il faut ${eur(centimes)}. Vendez des gloubi coins !`;
    const d: GameEvents["compta:enregistrer"] = {
      saisie: {
        journal: "OD",
        date: new Date().toISOString().slice(0, 10),
        libelle: libelle.slice(0, 120),
        lignes: [
          { compte: charge, debit: centimes, credit: 0 },
          { compte: "512", debit: 0, credit: centimes },
        ],
      },
      auteur: "Bueno Bank",
    };
    ctx.emit("compta:enregistrer", d);
    if (!d.resultat) return "Le logiciel de compta n'est pas là : la banque est fermée.";
    if (!d.resultat.ok) return `La compta refuse le paiement : ${d.resultat.erreur}`;
    return undefined;
  };

  const nom = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";
  const pres = (id: string, p: { x: number; z: number }, portee: number) => {
    const t = ctx.component("transform")?.get(id);
    return !!t && Math.hypot(t.x - p.x, t.z - p.z) <= portee + 1 && Math.abs(t.y - ORIGINE.y) < 4;
  };
  const vue = (c: CompteBueno): VueBueno => ({ compte: c, stock, banque: banque(), digestion: digestion(c, Date.now()) });
  const envoyer = (id: string, c: CompteBueno) => ctx.sendTo(id, "vue", vue(c));
  const repondre = (id: string, ok: boolean, texte: string) => ctx.sendTo(id, "reponse", { ok, texte });
  const dire = (texte: string) => ctx.broadcast("dit", { texte });

  /** Une opération au guichet : vérifie que le joueur est là, lit son compte, l'écrit si ça a marché. */
  function operation(id: string, ou: "guichet" | "coffre" | "partout", fn: (c: CompteBueno, compte: string) => string | false | void) {
    const compte = ctx.compte(id);
    if (!compte) return;
    const ici = ou === "partout" || (ou === "guichet" ? pres(id, GUICHET, PORTEE_GUICHET) : pres(id, COFFRE, PORTEE_COFFRE) || pres(id, GUICHET, PORTEE_GUICHET));
    if (!ici) return repondre(id, false, "Approche-toi du guichet.");
    const c = lire(compte);
    const r = fn(c, compte);
    if (typeof r === "string") {
      ecrire(compte, c);
      repondre(id, true, r);
    }
    envoyer(id, c);
  }

  ctx.on("player:join", ({ id, compte }) => envoyer(id, lire(compte)));
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = ctx.store.get(cle(de));
    if (a === undefined) return;
    ecrire(vers, fusionner(lireCompte(a), lire(vers)));
    ctx.store.delete(cle(de));
  });

  ctx.onMessage("vue", z.object({}), (from) => {
    const compte = ctx.compte(from);
    if (compte) envoyer(from, lire(compte));
  });

  ctx.onMessage("dollars", z.object({ n: z.number().int() }), (from, { n }) => {
    if (!REGLES.paquets.includes(n)) return;
    operation(from, "guichet", (c) => {
      const prix = prixDollars(n);
      const refus = payerEuros(prix, `Bueno Bank : ${n} bueno dollar${n > 1 ? "s" : ""} pour ${nom(from)}`);
      if (refus) return void repondre(from, false, refus);
      c.centimes += n * 100;
      return `${n} B$ contre ${eur(prix)} de la banque de l'entreprise. Tu as ${bd(c.centimes)}.`;
    });
  });

  ctx.onMessage("snack", z.object({ cle: z.string().max(40) }), (from, { cle: s }) => {
    const def = snack(s);
    if (!def) return;
    operation(from, "coffre", (c) => {
      if ((stock[def.cle] ?? 0) < 1) return void repondre(from, false, `Plus de ${def.nom} dans le coffre. Il faut payer un réassort (en bas de cet onglet).`);
      if (c.centimes < def.prix) return void repondre(from, false, `${def.nom} coûte ${bd(def.prix)} : tu n'as que ${bd(c.centimes)}.`);
      c.centimes -= def.prix;
      c.sac[def.cle] = (c.sac[def.cle] ?? 0) + 1;
      stock[def.cle]!--;
      ctx.store.set("stock", stock);
      ctx.broadcast("stock", stock);
      verifierJeune(from);
      return `${def.emoji} ${def.nom} sorti du coffre (${bd(def.prix)}). Il est dans ton sac.`;
    });
  });

  ctx.onMessage("manger", z.object({ cle: z.string().max(40) }), (from, { cle: s }) => {
    const def = snack(s);
    if (!def) return;
    operation(from, "partout", (c) => {
      if ((c.sac[def.cle] ?? 0) < 1) return;
      if (--c.sac[def.cle]! <= 0) delete c.sac[def.cle];
      c.manges++;
      ctx.broadcast("miam", { nom: nom(from), snack: def.nom, emoji: def.emoji });
      return `${def.emoji} Miam. ${c.manges} snack${c.manges > 1 ? "s" : ""} mangé${c.manges > 1 ? "s" : ""} en tout.`;
    });
  });

  ctx.onMessage("repas", z.object({}), (from) => {
    operation(from, "guichet", (c) => {
      const reste = digestion(c, Date.now());
      if (reste > 0) return void repondre(from, false, `Le banquier digère encore ton dernier repas : reviens dans ${Math.ceil(reste / 60_000)} min.`);
      const prix = prixRepas();
      const refus = payerEuros(prix, `Bueno Bank : repas du banquier offert par ${nom(from)}`);
      if (refus) return void repondre(from, false, refus);
      c.centimes += REGLES.repas.gain;
      c.repasA = Date.now();
      dire(`Miam ! Merci ${nom(from)}, voilà tes ${REGLES.repas.gain / 100} B$.`);
      return `Repas payé au banquier (${eur(prix)}) : +${bd(REGLES.repas.gain)}. Tu as ${bd(c.centimes)}.`;
    });
  });

  ctx.onMessage("pret", z.object({ dollars: z.number().int() }), (from, { dollars }) => {
    if (!REGLES.prets.includes(dollars)) return;
    operation(from, "guichet", (c) => {
      if (c.cheques.length >= REGLES.chequesMax) return void repondre(from, false, `Tu as déjà ${REGLES.chequesMax} chèques en cours : encaisses-en un d'abord.`);
      c.centimes += dollars * 100;
      c.cheques.push({ n: ++numeroCheque, dollars });
      ctx.store.set("cheques", numeroCheque);
      dire(`${nom(from)} emprunte ${dollars} B$. Signez là. Et voilà votre chèque.`);
      return `+${dollars} B$ sur ton compte (${bd(c.centimes)}). Tu reçois le chèque n° ${numeroCheque} de -${dollars} B$.`;
    });
  });

  ctx.onMessage("encaisser", z.object({ n: z.number().int() }), (from, { n }) => {
    operation(from, "guichet", (c) => {
      const i = c.cheques.findIndex((ch) => ch.n === n);
      if (i < 0) return;
      const { dollars } = c.cheques[i]!;
      if (c.centimes < dollars * 100) return void repondre(from, false, `Chèque sans provision : il faut ${dollars} B$ sur ton compte pour l'encaisser (tu as ${bd(c.centimes)}).`);
      c.centimes -= dollars * 100;
      c.cheques.splice(i, 1);
      return `Chèque n° ${n} encaissé : -${dollars} B$. Dette effacée ! Il te reste ${bd(c.centimes)}.`;
    });
  });

  // ---------------------------------------------------------------- le réassort (payé en euros)
  ctx.onMessage("reassort", z.object({}), (from) => {
    operation(from, "coffre", () => {
      const prix = prixReassort(stock);
      if (prix <= 0) return void repondre(from, false, "Le coffre est déjà plein.");
      const refus = payerEuros(prix, `Bueno Bank : réassort du coffre par ${nom(from)}`, "607");
      if (refus) return void repondre(from, false, refus);
      const depuis = videDepuis;
      for (const s of SNACKS) stock[s.cle] = REGLES.stockMax;
      ctx.store.set("stock", stock);
      ctx.broadcast("stock", stock);
      if (depuis) {
        const j = joursVide(depuis, Date.now());
        finJeune();
        annoncer(
          `🍫 ${nom(from)} a rempli le coffre de la Bueno Bank (${eur(prix)}) ! Fin du Grand Jeûne après ${j <= 0 ? "moins d'un jour" : `${j} jour${j > 1 ? "s" : ""}`}. ${petition.length} signature${petition.length > 1 ? "s" : ""} sur la pétition.`,
          "fin",
        );
      } else dire(`Merci ${nom(from)} ! Le coffre est de nouveau plein.`);
      return `Réassort payé (${eur(prix)}, pris à la banque de l'entreprise) : le coffre est plein.`;
    });
  });

  // ---------------------------------------------------------------- le Grand Jeûne
  let videDepuis = ctx.store.get<number>("videDepuis") ?? 0;
  let cortege: Manifestant[] = [];
  const annoncer = (texte: string, type: "debut" | "fin") => ctx.broadcast("annonce", { texte, type });
  const majJeune = () => {
    const e = jeune ? jeuneC.get(jeune) : undefined;
    if (e) Object.assign(e, { depuis: videDepuis, signatures: petition.length, quete: etatQuete.n });
  };
  const slogan = (i: number) => SLOGANS_JEUNE[i % SLOGANS_JEUNE.length]!.replace("{jours}", depuisTexte(joursVide(videDepuis, Date.now())));

  const placer = (m: Manifestant) => {
    const t = ctx.component("transform")!;
    const { centre, rx, rz } = MANIF;
    const x = centre.x + rx * Math.cos(m.theta);
    const z = centre.z + rz * Math.sin(m.theta);
    const angle = Math.atan2(-rx * Math.sin(m.theta), rz * Math.cos(m.theta)); // sens de la marche
    const [s, c] = [Math.sin(angle / 2), Math.cos(angle / 2)];
    const y = ORIGINE.y + HAUTEUR + Math.abs(Math.sin(m.theta * 9)) * 0.12; // on piétine
    const r = t.get(m.racine);
    if (r) Object.assign(r, { x, y, z, qx: 0, qy: s, qz: 0, qw: c });
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    PIECES.forEach((p, i) => {
      const e = t.get(m.pieces[i]!);
      if (e) Object.assign(e, { x: x + p.dx * cos + p.dz * sin, y: y + p.dy, z: z - p.dx * sin + p.dz * cos, qx: 0, qy: s, qz: 0, qw: c });
    });
  };
  function recruter() {
    const t = ctx.component("transform");
    if (!t || cortege.length) return;
    const shapes = ctx.component("shape");
    const n = MANIF.manifestants;
    for (let i = 0; i < n; i++) {
      const creer = (shape: Record<string, unknown>) => {
        const id = ctx.world.create();
        t.add(id, { x: MANIF.centre.x, y: ORIGINE.y + HAUTEUR, z: MANIF.centre.z });
        shapes?.add(id, shape as never);
        return id;
      };
      const racine = creer({ kind: "cylinder", sx: 0.7, sy: 1.2, sz: 0.7, color: COULEURS_MANIF[i % COULEURS_MANIF.length] });
      const pieces = PIECES.map((p) => {
        const id = creer(p.shape);
        if (p.pancarte) pancartes.add(id, { slogan: slogan(i) });
        return id;
      });
      const m = { racine, pieces, theta: (-i * 2 * Math.PI) / n, slogan: i };
      cortege.push(m);
      placer(m);
    }
  }
  const disperser = () => {
    for (const m of cortege) for (const id of [m.racine, ...m.pieces]) ctx.world.destroy(id);
    cortege = [];
  };
  /** Le coffre vient de se vider ? Le Grand Jeûne commence. */
  function verifierJeune(par?: string) {
    if (videDepuis || stockTotal(stock) > 0) return;
    videDepuis = Date.now();
    ctx.store.set("videDepuis", videDepuis);
    majJeune();
    recruter();
    annoncer(
      `📣 Le coffre de la Bueno Bank est VIDE${par ? ` (${nom(par)} a pris le dernier snack)` : ""} ! Grand Jeûne : manif devant la banque. Le banquier a besoin d'aide : retrouvez ses snacks perdus dans le monde. Pétition au pupitre sous le portique.`,
      "debut",
    );
  }
  function finJeune() {
    videDepuis = 0;
    ctx.store.delete("videDepuis");
    majJeune();
    disperser();
    retirerSnacksPerdus();
  }
  // Un coffre resté vide d'une partie à l'autre (ou vidé avant cette version) : le jeûne continue.
  if (!videDepuis && stockTotal(stock) === 0) {
    videDepuis = Date.now();
    ctx.store.set("videDepuis", videDepuis);
  }

  // ---------------------------------------------------------------- la pétition
  const petition: SignatureStockee[] = (ctx.store.get<SignatureStockee[]>("petition") ?? []).filter(
    (s) => s && typeof s.compte === "string" && typeof s.nom === "string",
  );
  const propre = (t: string, max: number) => t.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const vuePetition = (compte: string): VuePetition => {
    const moi = petition.find((s) => s.compte === compte);
    return { signatures: petition.map(({ nom, mot, a }) => ({ nom, mot, a })), signe: !!moi, mot: moi?.mot ?? "", videDepuis };
  };
  const envoyerPetition = (id: string) => {
    const compte = ctx.compte(id);
    if (compte) ctx.sendTo(id, "petition", vuePetition(compte));
  };
  const enregistrerPetition = () => {
    ctx.store.set("petition", petition);
    majJeune();
  };

  ctx.onMessage("petition", z.object({}), (from) => envoyerPetition(from));
  ctx.onMessage("signer", z.object({ mot: z.string().max(400) }), (from, { mot }) => {
    const compte = ctx.compte(from);
    if (!compte) return;
    if (!pres(from, PUPITRE, PORTEE_PUPITRE)) return repondre(from, false, "Approche-toi du pupitre de la pétition.");
    const deja = petition.find((s) => s.compte === compte);
    const texte = propre(mot, PETITION.motMax);
    if (deja) {
      Object.assign(deja, { nom: propre(nom(from), PETITION.nomMax), mot: texte });
      repondre(from, true, "Ta signature est mise à jour.");
    } else {
      if (petition.length >= PETITION.max) return repondre(from, false, "Le registre est plein !");
      petition.push({ compte, nom: propre(nom(from), PETITION.nomMax), mot: texte, a: Date.now() });
      repondre(from, true, `Signé ! Tu es le ${petition.length}${petition.length === 1 ? "er" : "e"} signataire.`);
      ctx.broadcast("signe", { nom: nom(from), n: petition.length });
    }
    enregistrerPetition();
    envoyerPetition(from);
  });
  ctx.onMessage("retirer", z.object({}), (from) => {
    const compte = ctx.compte(from);
    const i = compte ? petition.findIndex((s) => s.compte === compte) : -1;
    if (i < 0) return;
    petition.splice(i, 1);
    enregistrerPetition();
    repondre(from, true, "Signature retirée.");
    envoyerPetition(from);
  });
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = petition.findIndex((s) => s.compte === de);
    if (a < 0) return;
    if (petition.some((s) => s.compte === vers)) petition.splice(a, 1);
    else petition[a]!.compte = vers;
    enregistrerPetition();
  });

  // ---------------------------------------------------------------- la quête des snacks perdus
  const etatQuete = ((): { n: number; par: Record<string, number> } => {
    const q = ctx.store.get<{ n?: unknown; par?: unknown }>("quete");
    const n = typeof q?.n === "number" && q.n >= 0 ? Math.floor(q.n) : 0;
    const par = q?.par && typeof q.par === "object" ? (q.par as Record<string, number>) : {};
    return { n, par };
  })();
  const snacksPerdus = new Map<string, { cle: string; x: number; y: number; z: number; archipel: boolean }>();
  /** Snacks ramassés en attente de réapparition : secondes restantes. */
  const attentes: number[] = [];
  let depuisDebut = 0;
  const hasardQuete = Math.random;

  /** Un rayon de la simulation : ce qu'il touche, ou undefined. */
  const rayon = (from: Vec, to: Vec) => {
    const q: GameEvents["physics:raycast"] = { from, to };
    ctx.emit("physics:raycast", q);
    return q.hit;
  };
  /** Le point de la carte plate (x, y, z) posé sur la planète. */
  const monde = (x: number, y: number, z: number): Vec => planetiser({ x, y, z });

  /** Un endroit libre sur l'Île Sauvage : du sol nu (pas un arbre, un toit, un rocher), hors de l'eau. */
  function placeIle(): Vec | undefined {
    const a = hasardQuete() * Math.PI * 2;
    const d = 15 + Math.sqrt(hasardQuete()) * 260;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const h = hauteur(x, z);
    if (h < 2 || h > 60 || penteBrute(x, z) > 0.55) return undefined;
    const sol = MER + h;
    // Cinq rayons verticaux (le point et autour) : chacun doit tomber sur le terrain, au bon niveau.
    for (const [dx, dz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) {
      const hs = MER + hauteur(x + dx, z + dz);
      const hit = rayon(monde(x + dx, hs + 30, z + dz), monde(x + dx, hs - 3, z + dz));
      if (!hit || hit.id !== "" || Math.abs(hit.distance - 30) > 0.8) return undefined;
    }
    return monde(x, sol + 0.2, z);
  }

  /** Un endroit libre sur une île de l'archipel : un sol plat, rien au-dessus ni autour. */
  function placeArchipel(): Vec | undefined {
    const iles = Object.values(ILES).filter((i) => i !== ILES.banque);
    const ile = iles[Math.floor(hasardQuete() * iles.length)]!;
    const a = hasardQuete() * Math.PI * 2;
    const d = Math.sqrt(hasardQuete()) * (ile.r - 2);
    const x = ile.x + Math.cos(a) * d;
    const z = ile.z + Math.sin(a) * d;
    let sol: number | undefined;
    for (const [dx, dz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) {
      const hit = rayon({ x: x + dx, y: ile.y + 25, z: z + dz }, { x: x + dx, y: ile.y - 4, z: z + dz });
      // Le dessus de l'île (à quelques cm près), pas une table, un mur ou une marche.
      if (!hit || hit.ny < 0.95 || Math.abs(hit.y - ile.y) > 0.6) return undefined;
      if (sol !== undefined && Math.abs(hit.y - sol) > 0.15) return undefined;
      sol ??= hit.y;
    }
    if (sol === undefined || Math.hypot(x - ORIGINE.x, z - ORIGINE.z) < 16) return undefined;
    return { x, y: sol + 0.2, z };
  }

  function poserSnackPerdu(archipel: boolean): boolean {
    for (let essai = 0; essai < 12; essai++) {
      const p = archipel ? placeArchipel() : placeIle();
      if (!p) continue;
      if ([...snacksPerdus.values()].some((s) => Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) < 12)) continue;
      const def = SNACKS[Math.floor(hasardQuete() * SNACKS.length)]!;
      const id = ctx.world.create();
      ctx.component("transform")!.add(id, planetiser({ x: p.x, y: p.y, z: p.z, qx: 0, qy: 0, qz: 0, qw: 1 }, p));
      ctx.component("shape")?.add(id, { kind: "box", sx: 0.55, sy: 0.22, sz: 0.32, color: def.couleur, glow: 0.7 });
      snacksPerdus.set(id, { cle: def.cle, x: p.x, y: p.y, z: p.z, archipel });
      snacksPerdusC.add(id, { cle: def.cle });
      return true;
    }
    return false;
  }
  function retirerSnacksPerdus() {
    for (const id of snacksPerdus.keys()) ctx.world.destroy(id);
    snacksPerdus.clear();
    attentes.length = 0;
  }
  const enregistrerQuete = () => {
    ctx.store.set("quete", etatQuete);
    majJeune();
  };

  /** Le joueur rend ses snacks perdus au banquier. */
  ctx.onMessage("rendre", z.object({}), (from) => {
    operation(from, "guichet", (c) => {
      const n = totalPerdus(c);
      if (n <= 0) return void repondre(from, false, "Tu n'as aucun snack perdu dans les poches. Ils sont un peu partout dans le monde, surtout en bas, sur l'Île Sauvage.");
      if (!videDepuis) return void repondre(from, false, "Le coffre est plein : garde-les pour le prochain Grand Jeûne.");
      const qui = nom(from);
      c.perdus = {};
      c.rendus += n;
      etatQuete.n += n;
      etatQuete.par[qui] = (etatQuete.par[qui] ?? 0) + n;
      if (etatQuete.n < QUETE.objectif) {
        enregistrerQuete();
        dire(`Merci ${qui} ! ${n} snack${n > 1 ? "s" : ""} de plus : ${etatQuete.n} sur ${QUETE.objectif}.`);
        return `Tu rends ${n} snack${n > 1 ? "s" : ""} au banquier. La quête en est à ${etatQuete.n} sur ${QUETE.objectif}.`;
      }
      // Objectif atteint : le coffre est plein, le jeûne s'arrête.
      const j = joursVide(videDepuis, Date.now());
      const meilleurs = Object.entries(etatQuete.par).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(", ");
      for (const s of SNACKS) stock[s.cle] = REGLES.stockMax;
      ctx.store.set("stock", stock);
      ctx.broadcast("stock", stock);
      etatQuete.n = 0;
      etatQuete.par = {};
      ctx.store.set("quete", etatQuete);
      finJeune();
      annoncer(
        `🍫 Les snacks perdus sont retrouvés : le coffre de la Bueno Bank est plein ! Fin du Grand Jeûne après ${j <= 0 ? "moins d'un jour" : `${j} jour${j > 1 ? "s" : ""}`}. Merci à ${meilleurs}.`,
        "fin",
      );
      return `Tu rends ${n} snack${n > 1 ? "s" : ""} au banquier : c'est assez, le coffre est plein !`;
    });
  });

  /** Chaque tick : poser les snacks qui manquent (après quelques secondes, le temps que le monde se construise), et ramasser. */
  let depuisRamasse = 0;
  function tickQuete(dt: number) {
    if (!videDepuis) return;
    depuisDebut += dt;
    if (depuisDebut < 5) return;
    for (let i = attentes.length - 1; i >= 0; i--) if ((attentes[i]! -= dt) <= 0) attentes.splice(i, 1);
    if (snacksPerdus.size + attentes.length < QUETE.enJeu) {
      const surArchipel = [...snacksPerdus.values()].filter((s) => s.archipel).length;
      poserSnackPerdu(surArchipel < QUETE.archipel && hasardQuete() < 0.5);
    }
    depuisRamasse += dt;
    if (depuisRamasse < 0.2 || !snacksPerdus.size) return;
    depuisRamasse = 0;
    const t = ctx.component("transform")!;
    for (const joueur of ctx.world.query("player", "transform")) {
      const p = t.get(joueur);
      if (!p) continue;
      for (const [id, s] of snacksPerdus) {
        const e = t.get(id);
        if (!e || Math.hypot(p.x - e.x, p.y - e.y, p.z - e.z) > QUETE.ramasse) continue;
        const compte = ctx.compte(joueur);
        if (!compte) continue;
        const c = lire(compte);
        c.perdus[s.cle] = (c.perdus[s.cle] ?? 0) + 1;
        ecrire(compte, c);
        ctx.world.destroy(id);
        snacksPerdus.delete(id);
        attentes.push(QUETE.reapparition);
        const def = snack(s.cle)!;
        ctx.sendTo(joueur, "trouve", { texte: `${def.emoji} ${def.nom} perdu retrouvé ! (${totalPerdus(c)} dans tes poches) Rends-les au banquier de la Bueno Bank.` });
        envoyer(joueur, c);
      }
    }
  }

  // ---------------------------------------------------------------- à chaque tick
  let depuisBonjour = 0;
  let depuisChant = 0;
  let depuisSlogans = 0;
  ctx.on("tick", ({ dt }) => {
    depuisBonjour += dt;
    tickQuete(dt);
    if (cortege.length) {
      const dtheta = (MANIF.vitesse * dt) / ((MANIF.rx + MANIF.rz) / 2);
      for (const m of cortege) {
        m.theta += dtheta;
        placer(m);
      }
      depuisChant += dt;
      if (depuisChant >= MANIF.chant) {
        depuisChant = 0;
        ctx.broadcast("chant", { texte: CHANTS_JEUNE[Math.floor(Math.random() * CHANTS_JEUNE.length)]! });
      }
      // Le compteur de jours des pancartes avance (vérifié une fois par minute).
      depuisSlogans += dt;
      if (depuisSlogans >= 60) {
        depuisSlogans = 0;
        for (const m of cortege) {
          const p = pancartes.get(m.pieces[PIECES.findIndex((x) => x.pancarte)]!);
          if (p) p.slogan = slogan(m.slogan);
        }
      }
    }
    if (depuisBonjour >= 45) {
      depuisBonjour = 0;
      const t = ctx.component("transform");
      const quelquUn = ctx.world.query("player", "transform").some((id) => {
        const p = t?.get(id);
        return !!p && Math.hypot(p.x - GUICHET.x, p.z - GUICHET.z) < 10;
      });
      const phrases = videDepuis ? DIT_JEUNE : DIT_BONJOUR;
      if (quelquUn) dire(phrases[Math.floor(Math.random() * phrases.length)]!);
    }
  });
}
