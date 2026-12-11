/**
 * Le Centre spatial gloubique (serveur).
 *  - Une île au nord-est de la Place, avec un pas de tir, une tour, et un pupitre de contrôle.
 *  - On y conçoit une fusée (message `concevoir`), on choisit éventuellement un contrat de mise en
 *    orbite, on lance (`lancer`) : la fusée est achetée (écriture 604/44566/512 dans la compta),
 *    compte à rebours, puis physique.ts la fait voler (pas de 50 ms, accéléré par `warp`).
 *  - Fin du vol : contrat honoré → le client paie (512/706/44571) ; raté → pénalité (6711/512).
 *  - La fusée se voit dans le monde (des `shape`), à l'échelle 1/4, l'altitude comprimée au-delà
 *    de 150 m pour qu'elle reste dans le ciel. Les étages largués retombent, les flammes sont des
 *    entités `tuyere` que client.ts dessine.
 */
import type { GameEvents, ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { COMPTES_A_CREER, type Contrat, contratRempli, ecritureAchat, ecriturePenalite, ecritureVente, type Ecriture, euros, nouveauContrat, prixHT, REGLAGES } from "./contrats.js";
import { comprimer, CONTROLE, DIR, ECHELLE, ECRAN, ILE, MUR, PAD, PASSERELLE, PORTEE_CONTROLE } from "./lieu.js";
import {
  abandonner, bilan, type Conception, distanceSol, type Evenement, LIMITES, longueurEtage, MODELES, moteur, normaliserConception, nouveauVol, orbite, pas, PAS, type Resultat, type Vol,
} from "./physique.js";
import { aLaFin, aLaSauvegarde, auDecollage, type Carnet, type Ecusson, ecussons, fusionner, relireCarnet, type Succes } from "./succes.js";
import type {} from "../chat/server.js";
import type {} from "../progression/types.js";
import "./types.js";

export { REGLAGES };
/** Ce que reçoit un joueur : ses écussons, et ceux qu'il vient de gagner (ids). */
export interface MesSucces {
  ecussons: Ecusson[];
  nouveaux: string[];
}
/** Pour tout le monde : quelqu'un vient de gagner des écussons (`joueur` : son entité, "" s'il est parti). */
export interface FeteSucces {
  joueur: string;
  nom: string;
  succes: Array<{ titre: string; icone: string; rang: string }>;
}
/** L'objectif de la carte (plugin progression) : des contrats honorés, un de plus par prestige. */
export const OBJECTIF = "fusee:contrats";
export const WARPS = [1, 2, 5, 10, 25, 50, 100];
export const COMPTE = 10; // secondes de compte à rebours
const DUREE_FIN = 20; // secondes d'affichage du résultat avant de remettre une fusée sur le pas
const TELEMETRIE = 0.25; // s (réel) entre deux envois de télémétrie
const MAX_TRACE = 2400;
const MAX_PAS_PAR_TICK = 400;
const PORTEE_SERVEUR = PORTEE_CONTROLE + 3; // tolérance réseau

export type EtatMission = "pret" | "compte" | "vol" | "fin";
/** Un point de la télémétrie : ce que voit le centre de contrôle. */
export interface Telemetrie {
  t: number;
  h: number;
  v: number;
  va: number;
  mach: number;
  q: number;
  acc: number;
  gaz: number;
  poussee: number;
  masse: number;
  etage: number;
  ergols: number[];
  phase: string;
  apo: number;
  peri: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sol: number;
  warp: number;
  resultat: Resultat;
}
export interface Records {
  lancements: number;
  orbites: number;
  echecs: number;
  altitudeMax: { valeur: number; nom: string; joueur: string };
  chargeMax: { valeur: number; nom: string; joueur: string };
  chiffre: number;
  depenses: number;
}
export interface Historique {
  nom: string;
  joueur: string;
  resultat: Resultat;
  altitudeMax: number;
  charge: number;
  contrat?: string;
  rempli: boolean;
  date: string;
}
interface Sauvegarde {
  conception: Conception;
  contrats: Contrat[];
  n: number;
  nContrat: number;
  records: Records;
  historique: Historique[];
}

const recordsVides = (): Records => ({
  lancements: 0,
  orbites: 0,
  echecs: 0,
  altitudeMax: { valeur: 0, nom: "", joueur: "" },
  chargeMax: { valeur: 0, nom: "", joueur: "" },
  chiffre: 0,
  depenses: 0,
});

const Etage = z.object({ moteur: z.string().max(30), nombre: z.number(), ergols: z.number(), diametre: z.number() });
export const ConceptionSchema = z.object({
  nom: z.string().max(60),
  etages: z.array(Etage).min(1).max(LIMITES.etages),
  charge: z.number(),
  coiffe: z.boolean(),
  plan: z.object({ altitudeCible: z.number(), vitesseBascule: z.number(), angleBascule: z.number(), limiteG: z.number() }),
});

const aujourdhui = () => new Date().toISOString().slice(0, 10);
const km = (m: number) => `${Math.round(m / 1000).toLocaleString("fr-FR")} km`;
const COULEURS = ["#f2f2f2", "#2b2b30", "#f2f2f2", "#c9c9cf"];
const COULEUR_POUDRE = "#e8dcc0";

/** Une pièce de la fusée dessinée : `s` = position de son centre le long de l'axe (unités, depuis le bas). */
interface Piece {
  id: string;
  etage: number; // -1 : la coiffe ; -2 : la charge utile
  s: number;
}
interface Debris {
  ids: string[];
  pos: Array<{ x: number; y: number; z: number }>;
  vit: Array<{ x: number; y: number; z: number }>;
  spin: number;
  angle: number;
  axe: { x: number; z: number };
  vie: number;
}

export default function setup(ctx: ServerContext) {
  const centres = ctx.defineComponent("centreSpatial", {
    etat: { type: "string", default: "pret" },
    compte: "uint8",
    nom: "string",
    altitude: "float32",
    vitesse: "float32",
    warp: { type: "uint8", default: 1 },
    x: "float32",
    y: "float32",
    z: "float32",
    taille: "float32",
  });
  const tuyeres = ctx.defineComponent("tuyere", { taille: "float32", gaz: "float32", allume: "boolean" });

  const charge = ctx.store.get<Sauvegarde>("etat");
  const sauv: Sauvegarde = {
    conception: normaliserConception(charge?.conception ?? MODELES[0]!),
    contrats: charge?.contrats ?? [],
    n: charge?.n ?? 0,
    nContrat: charge?.nContrat ?? 0,
    records: { ...recordsVides(), ...charge?.records },
    historique: charge?.historique ?? [],
  };
  while (sauv.contrats.length < REGLAGES.offres) sauv.contrats.push(nouveauContrat(++sauv.nContrat));
  const sauver = () => ctx.store.set("etat", sauv);

  let etat: EtatMission = "pret";
  let centre: string | undefined;
  let compte = 0;
  let fin = 0;
  let warp = 1;
  let vol: Vol | undefined;
  let enVol: Conception | undefined; // la conception figée au lancement
  let contrat: Contrat | undefined;
  let payee = false;
  let lanceur = "";
  let lanceurCompte: string | undefined; // à qui vont les succès du vol
  let prixVol = 0; // prix HT (centimes) de la fusée en vol
  let pieces: Piece[] = [];
  let flammes: Array<{ id: string; etage: number; s: number }> = [];
  let debris: Debris[] = [];
  let trace: Telemetrie[] = [];
  let envoiTelemetrie = 0;
  let reste = 0; // secondes de vol pas encore simulées
  let evenementsEnvoyes = 0;
  let etageVu = 0;
  let coiffeVue = true;
  let erreurSignalee = false;
  // Position du bas de la fusée et direction de son axe, dans le monde.
  const base = { x: PAD.x, y: PAD.y, z: PAD.z };
  const axe = { x: 0, y: 1, z: 0 };

  const transforms = () => ctx.component("transform")!;
  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "?";
  const annoncer = (texte: string, type = "info") => ctx.broadcast("annonce", { texte, type });
  const repondre = (id: string, ok: boolean, texte: string) => ctx.sendTo(id, "reponse", { ok, texte });
  /** Les sons se jouent chez les clients (plugin son) : on leur dit lequel, et d'où. */
  const son = (nom: string) => ctx.broadcast("son", { nom, x: base.x, y: base.y, z: base.z });
  const pres = (id: string) => {
    const t = transforms().get(id);
    return !!t && Math.hypot(t.x - CONTROLE.x, t.z - CONTROLE.z) <= PORTEE_SERVEUR && Math.abs(t.y - ILE.y) < 6;
  };

  const enregistrer = (e: Ecriture) => {
    const d: GameEvents["compta:enregistrer"] = {
      auteur: "Centre spatial",
      comptes: COMPTES_A_CREER,
      saisie: { journal: e.journal, date: aujourdhui(), piece: e.piece, libelle: e.libelle, lignes: e.lignes },
    };
    ctx.emit("compta:enregistrer", d);
    if (d.resultat && !d.resultat.ok && !erreurSignalee) {
      erreurSignalee = true;
      ctx.log(`écriture refusée par la compta : ${d.resultat.erreur}`);
    }
    // Pas de plugin compta : on fait comme si c'était passé.
    return d.resultat ?? { ok: true as const, id: "" };
  };

  // ---------------------------------------------------------------- les succès (par compte)
  const cleSucces = (compte: string) => `succes:${compte}`;
  const carnetDe = (compte: string) => relireCarnet(ctx.store.get(cleSucces(compte)));
  const joueurDe = (compte: string) => ctx.world.query("player").find((id) => ctx.compte(id) === compte);
  /** Applique `regle` au carnet du compte, le range, et fête ce qui vient d'être gagné. */
  function noter(compte: string | undefined, nom: string, regle: (c: Carnet) => Succes[]) {
    if (!compte) return;
    const c = carnetDe(compte);
    const nouveaux = regle(c);
    ctx.store.set(cleSucces(compte), c);
    const id = joueurDe(compte);
    if (id) ctx.sendTo(id, "succes", { ecussons: ecussons(c), nouveaux: nouveaux.map((s) => s.id) } satisfies MesSucces);
    if (!nouveaux.length) return;
    const qui = id ? nomDe(id) : nom;
    ctx.broadcast("succes-fete", { joueur: id ?? "", nom: qui, succes: nouveaux.map((s) => ({ titre: s.titre, icone: s.icone, rang: s.rang })) } satisfies FeteSucces);
    for (const s of nouveaux) ctx.emit("chat:annonce", { texte: `🏅 ${qui} décroche l'écusson spatial « ${s.titre} » ${s.icone}` });
  }

  // ---------------------------------------------------------------- état diffusé
  const snapshot = () => ({
    etat,
    compte: Math.ceil(compte),
    warp,
    conception: sauv.conception,
    contrats: sauv.contrats,
    contrat: contrat?.id ?? "",
    payee,
    lanceur,
    records: sauv.records,
    historique: sauv.historique,
    enVol: enVol ?? null,
  });
  const diffuser = () => ctx.broadcast("etat", snapshot());
  const publier = () => {
    const c = centre ? centres.get(centre) : undefined;
    if (!c) return;
    c.etat = etat;
    c.compte = Math.max(0, Math.ceil(compte));
    c.nom = (enVol ?? sauv.conception).nom;
    c.altitude = vol?.altitude ?? 0;
    c.vitesse = vol ? Math.hypot(vol.vx, vol.vy) : 0;
    c.warp = warp;
  };

  // ---------------------------------------------------------------- le décor
  function construire() {
    const t = transforms();
    const put = (p: { x: number; y: number; z: number; kind: string; sx: number; sy: number; sz?: number; color: string; rot?: number; body?: boolean; glow?: number }) => {
      const id = ctx.world.create();
      const r = p.rot ?? 0;
      t.add(id, { x: p.x, y: p.y, z: p.z, qx: 0, qy: Math.sin(r / 2), qz: 0, qw: Math.cos(r / 2) });
      const sz = p.sz ?? p.sx;
      ctx.component("shape")?.add(id, { kind: p.kind, sx: p.sx, sy: p.sy, sz, color: p.color, glow: p.glow ?? 0 });
      if (p.body !== false && (p.kind === "box" || p.kind === "cylinder")) ctx.component("body")?.add(id, { shape: p.kind, sx: p.sx, sy: p.sy, sz, mass: 0 });
      return id;
    };
    const d = ILE.r * 2;
    // L'île : une dalle de béton sur un rocher.
    put({ x: ILE.x, y: ILE.y - 0.5, z: ILE.z, kind: "cylinder", sx: d, sy: 1, color: "#8d8f94" });
    put({ x: ILE.x, y: ILE.y - 1 - ILE.r * 0.3, z: ILE.z, kind: "cone", sx: d * 0.85, sy: ILE.r * 0.6, sz: d, color: "#55505c", body: false });
    put({ x: ILE.x, y: ILE.y - 1 - ILE.r * 0.95, z: ILE.z, kind: "cone", sx: 0, sy: ILE.r * 0.7, sz: d * 0.8, color: "#3d3842", body: false });
    // Bandes jaunes et noires au bord.
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      put({ x: ILE.x + Math.cos(a) * (ILE.r - 0.4), y: 0.02, z: ILE.z + Math.sin(a) * (ILE.r - 0.4), kind: "box", sx: 0.5, sy: 0.04, sz: 2.4, color: i % 2 ? "#1d1d1d" : "#f2c200", rot: -a, body: false });
    }
    // La passerelle depuis la Place.
    const P = PASSERELLE;
    put({ x: P.x, y: -0.2, z: P.z, kind: "box", sx: P.largeur, sy: 0.4, sz: P.longueur, color: "#6d7078", rot: P.rot });
    for (const cote of [-1, 1]) {
      const ox = Math.cos(P.rot) * cote * (P.largeur / 2);
      const oz = -Math.sin(P.rot) * cote * (P.largeur / 2);
      put({ x: P.x + ox, y: 0.45, z: P.z + oz, kind: "box", sx: 0.12, sy: 0.9, sz: P.longueur, color: "#d0d3d8", rot: P.rot });
    }
    // Le pas de tir : socle, carneau, tour de lancement.
    put({ x: PAD.x, y: PAD.y / 2, z: PAD.z, kind: "cylinder", sx: 7, sy: PAD.y, color: "#b9b4aa" });
    put({ x: PAD.x, y: PAD.y + 0.02, z: PAD.z, kind: "cylinder", sx: 2.6, sy: 0.04, color: "#222222", body: false });
    const lat = { x: -DIR.z, z: DIR.x };
    const tour = { x: PAD.x + lat.x * 4.6, z: PAD.z + lat.z * 4.6 };
    const H = 27;
    for (const [a, b] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]] as const) {
      put({ x: tour.x + lat.x * a + DIR.x * b, y: PAD.y + H / 2, z: tour.z + lat.z * a + DIR.z * b, kind: "box", sx: 0.18, sy: H, sz: 0.18, color: "#c0392b", body: false });
    }
    for (let y = 2; y < H; y += 2.5) {
      put({ x: tour.x, y: PAD.y + y, z: tour.z, kind: "box", sx: 1.6, sy: 0.15, sz: 1.6, color: "#a93226", rot: Math.atan2(DIR.x, DIR.z), body: false });
    }
    put({ x: tour.x, y: PAD.y + H + 1, z: tour.z, kind: "sphere", sx: 0.35, sy: 0.35, color: "#ff3030", glow: 1, body: false });
    // La tour arrête les joueurs (une boîte de collision sans forme).
    const coeur = ctx.world.create();
    t.add(coeur, { x: tour.x, y: PAD.y + H / 2, z: tour.z, qx: 0, qy: 0, qz: 0, qw: 1 });
    ctx.component("body")?.add(coeur, { shape: "box", sx: 1.6, sy: H, sz: 1.6, mass: 0 });
    // Réservoirs d'ergols.
    for (const [k, c] of [[-1, "#e9ecef"], [1, "#e9ecef"]] as const) {
      put({ x: PAD.x - lat.x * 6 * k + DIR.x * 4, y: 1.6, z: PAD.z - lat.z * 6 * k + DIR.z * 4, kind: "sphere", sx: 3.2, sy: 3.2, color: c, body: false });
    }
    // Le bâtiment du centre de contrôle et son pupitre.
    // Sur le côté du pupitre, en long : la caméra reste libre derrière le joueur.
    const bat = { x: CONTROLE.x + DIR.x * 0.5 - DIR.z * 3.8, z: CONTROLE.z + DIR.z * 0.5 + DIR.x * 3.8 };
    const long = Math.atan2(DIR.x, DIR.z) + Math.PI / 2;
    put({ x: bat.x, y: 1.6, z: bat.z, kind: "box", sx: 5, sy: 3.2, sz: 2, color: "#eef1f5", rot: long });
    put({ x: bat.x, y: 2.3, z: bat.z, kind: "box", sx: 4.6, sy: 0.7, sz: 2.05, color: "#4ec3ff", glow: 0.6, rot: long, body: false });
    put({ x: bat.x, y: 3.35, z: bat.z, kind: "box", sx: 5.4, sy: 0.3, sz: 2.4, color: "#2c3e50", rot: long, body: false });
    put({ x: CONTROLE.x, y: 0.5, z: CONTROLE.z, kind: "box", sx: 2.4, sy: 1, sz: 0.8, color: "#34495e", rot: Math.atan2(DIR.x, DIR.z) });
    put({ x: CONTROLE.x, y: 1.15, z: CONTROLE.z, kind: "box", sx: 2.2, sy: 0.3, sz: 0.6, color: "#00e5ff", glow: 0.8, rot: Math.atan2(DIR.x, DIR.z), body: false });
    put({ x: CONTROLE.x, y: 1.6, z: CONTROLE.z, kind: "cone", sx: 0.5, sy: 0.6, sz: 0, color: "#ff9f1c", glow: 0.9, body: false }); // un petit repère orange
    // Le support du grand écran (l'écran lui-même est dessiné par client.ts).
    const dos = { x: ECRAN.x + DIR.x * 0.15, z: ECRAN.z + DIR.z * 0.15 };
    put({ x: dos.x, y: ECRAN.y, z: dos.z, kind: "box", sx: ECRAN.largeur + 0.4, sy: ECRAN.hauteur + 0.4, sz: 0.2, color: "#1c1f26", rot: ECRAN.rot, body: false });
    // Sous l'écran, le mur des écussons (dessiné par client.ts : chacun y voit les siens).
    put({ x: dos.x, y: MUR.y, z: dos.z, kind: "box", sx: MUR.largeur + 0.3, sy: MUR.hauteur + 0.3, sz: 0.2, color: "#1c1f26", rot: ECRAN.rot });
    for (const k of [-1, 1]) {
      const px = dos.x + Math.cos(ECRAN.rot) * k * (ECRAN.largeur / 2 - 0.5);
      const pz = dos.z - Math.sin(ECRAN.rot) * k * (ECRAN.largeur / 2 - 0.5);
      put({ x: px, y: (ECRAN.y - ECRAN.hauteur / 2) / 2, z: pz, kind: "box", sx: 0.3, sy: ECRAN.y - ECRAN.hauteur / 2, sz: 0.3, color: "#1c1f26", rot: ECRAN.rot });
    }
  }

  // ---------------------------------------------------------------- la fusée dessinée
  const detruire = (ids: string[]) => {
    for (const id of ids) ctx.world.destroy(id);
  };
  function dessinerFusee(c: Conception) {
    detruire(pieces.map((p) => p.id));
    detruire(flammes.map((f) => f.id));
    pieces = [];
    flammes = [];
    const t = transforms();
    const shapes = ctx.component("shape");
    const ajouter = (etage: number, s: number, shape: { kind: string; sx: number; sy: number; sz: number; color: string; glow?: number }) => {
      const id = ctx.world.create();
      t.add(id, { x: base.x, y: base.y + s, z: base.z });
      shapes?.add(id, { glow: 0, ...shape });
      pieces.push({ id, etage, s });
    };
    let s = 0;
    c.etages.forEach((e, i) => {
      const L = longueurEtage(e) * ECHELLE;
      const d = e.diametre * ECHELLE;
      const m = moteur(e.moteur);
      const tuyere = Math.min(0.9, 0.12 + 0.12 * Math.sqrt(e.diametre));
      // Tuyères (une cloche par étage) puis le réservoir, puis une bague d'interétage.
      ajouter(i, s + tuyere / 2, { kind: "cone", sx: d * 0.75, sy: tuyere, sz: d * 0.3, color: "#3a3a3a" });
      ajouter(i, s + tuyere + (L - tuyere) / 2, { kind: "cylinder", sx: d, sy: L - tuyere, sz: d, color: m.ergols === "solide" ? COULEUR_POUDRE : COULEURS[i % COULEURS.length]!, glow: 0.12 });
      if (i < c.etages.length - 1) ajouter(i, s + L - 0.08, { kind: "cylinder", sx: d * 1.01, sy: 0.16, sz: d * 1.01, color: "#111111" });
      const f = ctx.world.create();
      t.add(f, { x: base.x, y: base.y + s, z: base.z });
      tuyeres.add(f, { taille: d * Math.min(1, 0.5 + 0.05 * e.nombre), gaz: 0, allume: false });
      flammes.push({ id: f, etage: i, s });
      s += L;
    });
    const dh = (c.etages.at(-1)?.diametre ?? 1) * ECHELLE;
    if (c.coiffe) {
      ajouter(-1, s + 1 * ECHELLE, { kind: "cylinder", sx: dh, sy: 2 * ECHELLE, sz: dh, color: "#f7f7f7", glow: 0.12 });
      ajouter(-1, s + 2 * ECHELLE + 0.8 * dh, { kind: "cone", sx: dh, sy: 1.6 * dh, sz: 0, color: "#f7f7f7", glow: 0.12 });
      // Le satellite, caché dans la coiffe jusqu'au largage.
      ajouter(-2, s + 1 * ECHELLE, { kind: "box", sx: dh * 0.6, sy: 1.2 * ECHELLE, sz: dh * 0.6, color: "#d4af37", glow: 0.2 });
    } else {
      ajouter(-2, s + 0.5 * ECHELLE, { kind: "cone", sx: dh, sy: 1 * ECHELLE, sz: 0, color: "#ff6b35" });
    }
    etageVu = 0;
    coiffeVue = c.coiffe;
    Object.assign(base, { x: PAD.x, y: PAD.y, z: PAD.z });
    Object.assign(axe, { x: 0, y: 1, z: 0 });
    placer();
  }

  /** Quaternion qui amène +Y sur l'axe (x, y, z) unitaire. */
  const versAxe = (a: { x: number; y: number; z: number }) => {
    const angle = Math.acos(Math.max(-1, Math.min(1, a.y)));
    const n = Math.hypot(a.z, a.x);
    if (n < 1e-9) return { qx: 0, qy: 0, qz: 0, qw: 1 };
    const s = Math.sin(angle / 2) / n;
    return { qx: a.z * s, qy: 0, qz: -a.x * s, qw: Math.cos(angle / 2) };
  };
  function placer() {
    const t = transforms();
    const q = versAxe(axe);
    const poser = (id: string, s: number) => {
      const tr = t.get(id);
      if (tr) Object.assign(tr, { x: base.x + axe.x * s, y: base.y + axe.y * s, z: base.z + axe.z * s }, q);
    };
    for (const p of pieces) poser(p.id, p.s);
    for (const f of flammes) poser(f.id, f.s);
    // Le milieu de ce qui reste de la fusée, pour la caméra des clients.
    const c = centre ? centres.get(centre) : undefined;
    if (c && pieces.length) {
      const bas = Math.min(...pieces.map((p) => p.s));
      const haut = Math.max(...pieces.map((p) => p.s));
      const m = (bas + haut) / 2;
      c.x = base.x + axe.x * m;
      c.y = base.y + axe.y * m;
      c.z = base.z + axe.z * m;
      c.taille = haut - bas + 1;
    }
  }

  /** Recale la fusée dessinée sur l'état du vol. */
  function suivre(v: Vol) {
    const horizontal = comprimer(distanceSol(v));
    const vertical = comprimer(v.altitude);
    base.x = PAD.x + DIR.x * horizontal;
    base.z = PAD.z + DIR.z * horizontal;
    base.y = PAD.y + vertical;
    const r = Math.hypot(v.x, v.y);
    const ux = v.x / r;
    const uy = v.y / r;
    const haut = v.dx * ux + v.dy * uy;
    const est = v.dx * uy - v.dy * ux;
    const n = Math.hypot(haut, est) || 1;
    axe.x = (DIR.x * est) / n;
    axe.z = (DIR.z * est) / n;
    axe.y = haut / n;
    // Ce qui s'est détaché depuis le dernier pas tombe.
    if (v.etage > etageVu) {
      larguer((p) => p.etage >= 0 && p.etage < v.etage, 1);
      son("separation");
      etageVu = v.etage;
    }
    if (coiffeVue && !v.coiffe) {
      larguer((p) => p.etage === -1, 2);
      coiffeVue = false;
    }
    placer();
    const enCours = etat === "vol" && v.phase !== "termine";
    for (const f of flammes) {
      const tu = tuyeres.get(f.id);
      if (!tu) continue;
      tu.allume = enCours && v.allume && f.etage === v.etage && v.poussee > 0 && !v.vide;
      tu.gaz = tu.allume ? Math.round(v.gaz * 20) / 20 : 0;
    }
  }

  /** Détache des pièces : elles deviennent des débris qui tombent en tournant. */
  function larguer(quoi: (p: Piece) => boolean, ecart: number, explosion = false) {
    const t = transforms();
    const parties = pieces.filter(quoi);
    if (!parties.length) return;
    pieces = pieces.filter((p) => !quoi(p));
    const fl = flammes.filter((f) => parties.some((p) => p.etage === f.etage));
    flammes = flammes.filter((f) => !fl.includes(f));
    detruire(fl.map((f) => f.id));
    const pos = parties.map((p) => {
      const tr = t.get(p.id);
      return { x: tr?.x ?? base.x, y: tr?.y ?? base.y, z: tr?.z ?? base.z };
    });
    const vit = parties.map(() =>
      explosion
        ? { x: (Math.random() - 0.5) * 14, y: Math.random() * 10, z: (Math.random() - 0.5) * 14 }
        : { x: -axe.x * ecart + (Math.random() - 0.5) * ecart, y: -axe.y * ecart - 1, z: -axe.z * ecart + (Math.random() - 0.5) * ecart },
    );
    debris.push({ ids: parties.map((p) => p.id), pos, vit, spin: (Math.random() - 0.5) * (explosion ? 8 : 2), angle: 0, axe: { x: Math.random() - 0.5, z: Math.random() - 0.5 }, vie: 9 });
  }

  function exploser() {
    larguer(() => true, 0, true);
    // Boule de feu : des sphères qui brillent, projetées.
    const t = transforms();
    const ids: string[] = [];
    const pos: Debris["pos"] = [];
    const vit: Debris["vit"] = [];
    for (let i = 0; i < 14; i++) {
      const id = ctx.world.create();
      const taille = 0.6 + Math.random() * 1.6;
      t.add(id, { x: base.x, y: base.y + 2, z: base.z });
      ctx.component("shape")?.add(id, { kind: "sphere", sx: taille, sy: taille, sz: taille, color: i % 3 ? "#ff7a1a" : "#ffd23f", glow: 1 });
      ids.push(id);
      pos.push({ x: base.x, y: base.y + 2, z: base.z });
      vit.push({ x: (Math.random() - 0.5) * 18, y: Math.random() * 14, z: (Math.random() - 0.5) * 18 });
    }
    debris.push({ ids, pos, vit, spin: 0, angle: 0, axe: { x: 1, z: 0 }, vie: 2.2 });
    son("explosion");
    for (const f of flammes) {
      const tu = tuyeres.get(f.id);
      if (tu) tu.allume = false;
    }
  }

  function bougerDebris(dt: number) {
    const t = transforms();
    for (const d of debris) {
      d.vie -= dt;
      d.angle += d.spin * dt;
      const n = Math.hypot(d.axe.x, d.axe.z) || 1;
      const s = Math.sin(d.angle / 2);
      const q = { qx: (d.axe.x / n) * s, qy: 0, qz: (d.axe.z / n) * s, qw: Math.cos(d.angle / 2) };
      d.ids.forEach((id, i) => {
        const p = d.pos[i]!;
        const v = d.vit[i]!;
        v.y -= 9 * dt;
        p.x += v.x * dt;
        p.y += v.y * dt;
        p.z += v.z * dt;
        const tr = t.get(id);
        if (tr) Object.assign(tr, p, q);
      });
      if (d.vie <= 0) detruire(d.ids);
    }
    debris = debris.filter((d) => d.vie > 0);
  }

  // ---------------------------------------------------------------- la mission
  const telemetrie = (v: Vol): Telemetrie => {
    const o = orbite(v.x, v.y, v.vx, v.vy);
    const c = enVol ?? sauv.conception;
    return {
      t: Math.round(v.t * 10) / 10,
      h: Math.round(v.altitude),
      v: Math.round(Math.hypot(v.vx, v.vy) * 10) / 10,
      va: Math.round(v.vitesseAir * 10) / 10,
      mach: Math.round(v.mach * 100) / 100,
      q: Math.round(v.q),
      acc: Math.round((v.acceleration / 9.80665) * 100) / 100,
      gaz: Math.round(v.gaz * 100) / 100,
      poussee: Math.round(v.poussee),
      masse: Math.round(v.masse),
      etage: v.etage,
      ergols: v.ergols.map((e, i) => Math.round((e / (c.etages[i]?.ergols || 1)) * 1000) / 1000),
      phase: v.phase,
      apo: Number.isFinite(o.apogee) ? Math.round(o.apogee) : -1,
      peri: Math.round(o.perigee),
      x: Math.round(v.x),
      y: Math.round(v.y),
      vx: Math.round(v.vx * 10) / 10,
      vy: Math.round(v.vy * 10) / 10,
      sol: Math.round(distanceSol(v)),
      warp,
      resultat: v.resultat,
    };
  };
  const pousserTrace = (p: Telemetrie) => {
    trace.push(p);
    if (trace.length > MAX_TRACE) trace = trace.filter((_, i) => i % 2 === 0 || i === trace.length - 1);
  };
  const envoyerEvenements = (v: Vol) => {
    while (evenementsEnvoyes < v.evenements.length) ctx.broadcast("evenement", v.evenements[evenementsEnvoyes++]);
  };

  function remettreSurLePas() {
    etat = "pret";
    vol = undefined;
    enVol = undefined;
    contrat = undefined;
    payee = false;
    lanceur = "";
    lanceurCompte = undefined;
    warp = 1;
    trace = [];
    evenementsEnvoyes = 0;
    dessinerFusee(sauv.conception);
    publier();
    diffuser();
  }

  function terminerVol(v: Vol, c: Conception) {
    etat = "fin";
    fin = DUREE_FIN;
    envoyerEvenements(v);
    pousserTrace(telemetrie(v));
    ctx.broadcast("telemetrie", trace.at(-1));
    const o = orbite(v.x, v.y, v.vx, v.vy);
    const succes = v.resultat === "orbite";
    if (["explosion", "abandon"].includes(v.resultat)) exploser();
    else if (v.resultat === "crash" || v.resultat === "suborbital") {
      exploser();
    }
    for (const f of flammes) {
      const tu = tuyeres.get(f.id);
      if (tu) tu.allume = false;
    }
    const r = sauv.records;
    if (succes) r.orbites++;
    else r.echecs++;
    if (v.altitudeMax > r.altitudeMax.valeur) r.altitudeMax = { valeur: Math.round(v.altitudeMax), nom: c.nom, joueur: lanceur };
    if (succes && c.charge > r.chargeMax.valeur) r.chargeMax = { valeur: c.charge, nom: c.nom, joueur: lanceur };

    let rempli = false;
    if (contrat) {
      const k = contrat;
      rempli = contratRempli(k, c, v.resultat, o);
      sauv.n++;
      if (rempli) {
        const res = enregistrer(ecritureVente(sauv.n, k));
        r.chiffre += k.prime;
        annoncer(`🛰️ ${k.satellite} est en orbite ! ${k.client} paie ${euros(k.prime)} HT${res.ok ? " (encaissé au 512)" : ""}.`, "succes");
        son("contrat");
      } else {
        const res = enregistrer(ecriturePenalite(sauv.n, k));
        const montant = Math.max(100, Math.round(k.prime * REGLAGES.penalite));
        r.depenses += montant;
        annoncer(`💸 Contrat raté : ${k.client} réclame une pénalité de ${euros(montant)}${res.ok ? " (payée)" : ""}.`, "echec");
      }
      sauv.contrats = sauv.contrats.filter((x) => x.id !== k.id);
      while (sauv.contrats.length < REGLAGES.offres) sauv.contrats.push(nouveauContrat(++sauv.nContrat));
    } else if (succes) {
      annoncer(`🛰️ ${c.nom} est en orbite (${km(o.perigee)} × ${km(o.apogee)}) !`, "succes");
    } else {
      annoncer(`💥 ${c.nom} : ${libelleResultat(v.resultat)}.`, "echec");
    }
    sauv.historique = [
      { nom: c.nom, joueur: lanceur, resultat: v.resultat, altitudeMax: Math.round(v.altitudeMax), charge: c.charge, contrat: contrat ? `${contrat.satellite} (${contrat.client})` : undefined, rempli, date: new Date().toISOString() },
      ...sauv.historique,
    ].slice(0, 12);
    sauver();
    ctx.emit("fusee:resultat", { nom: c.nom, resultat: v.resultat, altitudeMax: v.altitudeMax, charge: c.charge, contrat: contrat?.id, rempli });
    if (rempli) ctx.emit("progression:avance", { id: OBJECTIF, ajoute: 1, par: lanceur });
    const prime = rempli ? (contrat?.prime ?? 0) : 0;
    noter(lanceurCompte, lanceur, (carnet) =>
      aLaFin(carnet, { resultat: v.resultat, altitudeMax: v.altitudeMax, charge: c.charge, perigee: o.perigee, apogee: o.apogee, prix: prixVol, panne: v.pannes.some((n) => n > 0), rempli, prime }, Date.now()),
    );
    publier();
    diffuser();
  }

  // ---------------------------------------------------------------- messages
  ctx.onMessage("concevoir", ConceptionSchema, (id, c) => {
    if (etat !== "pret") return repondre(id, false, "Une fusée est déjà en route : attends la fin du vol.");
    if (!pres(id)) return repondre(id, false, "Approche-toi du pupitre du centre de contrôle.");
    const perdue = payee;
    sauv.conception = normaliserConception(c);
    payee = false;
    sauver();
    dessinerFusee(sauv.conception);
    publier();
    diffuser();
    repondre(id, true, perdue ? "Nouvelle fusée sur le pas de tir. L'ancienne, déjà payée, part à la casse (tant pis)." : `« ${sauv.conception.nom} » est sur le pas de tir.`);
  });

  ctx.onMessage("lancer", z.object({ contrat: z.string().max(20).optional() }), (id, { contrat: cid }) => {
    if (etat !== "pret") return repondre(id, false, "Une fusée est déjà en route.");
    if (!pres(id)) return repondre(id, false, "Approche-toi du pupitre du centre de contrôle.");
    const c = sauv.conception;
    const k = cid ? sauv.contrats.find((x) => x.id === cid) : undefined;
    if (cid && !k) return repondre(id, false, "Ce contrat n'existe plus.");
    if (k && c.charge < k.masse) return repondre(id, false, `${k.satellite} pèse ${k.masse.toLocaleString("fr-FR")} kg : augmente la charge utile.`);
    const b = bilan(c);
    const ht = prixHT(b.prix);
    if (!payee) {
      sauv.n++;
      const res = enregistrer(ecritureAchat(sauv.n, c.nom, ht));
      if (!res.ok) return repondre(id, false, `La compta refuse l'achat de la fusée : ${res.erreur}`);
      payee = true;
      sauv.records.depenses += ht;
    }
    contrat = k;
    prixVol = ht;
    lanceur = nomDe(id);
    lanceurCompte = ctx.compte(id);
    enVol = structuredClone(c);
    etat = "compte";
    compte = COMPTE;
    warp = 1;
    sauv.records.lancements++;
    sauver();
    trace = [];
    evenementsEnvoyes = 0;
    annoncer(`🚀 ${lanceur} lance « ${c.nom} »${k ? ` avec ${k.satellite} pour ${k.client}` : ""} ! Décollage dans ${COMPTE} s.`, "etape");
    repondre(id, true, `Fusée achetée ${euros(ht)} HT (écriture passée en compta). Compte à rebours lancé.`);
    ctx.emit("fusee:lancement", { nom: c.nom, prix: ht, joueur: lanceur, contrat: k?.id });
    publier();
    diffuser();
  });

  ctx.onMessage("abandon", z.object({}).optional(), (id) => {
    if (!pres(id)) return repondre(id, false, "Approche-toi du pupitre du centre de contrôle.");
    if (etat === "compte") {
      etat = "pret";
      contrat = undefined;
      enVol = undefined;
      annoncer(`✋ ${nomDe(id)} interrompt le compte à rebours. La fusée (payée) reste sur le pas de tir.`, "alerte");
      publier();
      diffuser();
      return repondre(id, true, "Compte à rebours interrompu.");
    }
    if (etat === "vol" && vol && enVol) {
      abandonner(vol);
      annoncer(`🧨 ${nomDe(id)} déclenche la sauvegarde en vol !`, "echec");
      noter(ctx.compte(id), nomDe(id), (carnet) => aLaSauvegarde(carnet, Date.now()));
      terminerVol(vol, enVol);
      return repondre(id, true, "Fusée détruite.");
    }
    repondre(id, false, "Rien à interrompre.");
  });

  ctx.onMessage("warp", z.object({ facteur: z.number() }), (id, { facteur }) => {
    if (etat !== "vol") return;
    if (!WARPS.includes(facteur)) return;
    warp = facteur;
    publier();
    ctx.broadcast("warp", { warp, par: nomDe(id) });
  });

  ctx.on("player:join", ({ id, compte }) => {
    ctx.sendTo(id, "succes", { ecussons: ecussons(carnetDe(compte)), nouveaux: [] } satisfies MesSucces);
    ctx.sendTo(id, "etat", snapshot());
    ctx.sendTo(id, "historique-vol", { trace, evenements: vol?.evenements ?? [] });
  });

  // Il jouait en invité, puis se connecte à son compte : les deux carnets n'en font plus qu'un.
  ctx.on("compte:fusion", ({ de, vers }) => {
    ctx.store.set(cleSucces(vers), fusionner(carnetDe(vers), carnetDe(de)));
    ctx.store.delete(cleSucces(de));
  });

  // L'objectif de la carte : le programme spatial compte pour le prestige (les succès, eux, restent).
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: OBJECTIF,
      titre: d.prestige > 0 ? `Honorer ${1 + d.prestige} contrats spatiaux` : "Honorer un contrat spatial",
      detail: "Au Centre spatial (passerelle au nord-est de la Place) : choisis un contrat au pupitre (E) et mets son satellite sur la bonne orbite.",
      cible: 1 + d.prestige,
      unite: "contrats",
      // Une fusée sur son panache, et l'orbite qu'elle vise.
      dessin: "M50 12 Q64 30 60 62 L40 62 Q36 30 50 12 Z M40 50 L28 68 L40 62 M60 50 L72 68 L60 62 M46 34 Q50 30 54 34 Q50 38 46 34 M44 68 L50 88 L56 68 M14 40 Q50 4 86 40",
    });
  });

  ctx.on("world:ready", () => {
    construire();
    centre = ctx.world.create();
    centres.add(centre);
    dessinerFusee(sauv.conception);
    publier();
  });

  // ---------------------------------------------------------------- chaque pas
  ctx.on("tick", ({ dt }) => {
    bougerDebris(dt);
    if (etat === "compte") {
      const avant = Math.ceil(compte);
      compte -= dt;
      if (Math.ceil(compte) !== avant && compte > 0) {
        publier();
        son("bip");
      }
      if (compte <= 0 && enVol) {
        etat = "vol";
        vol = nouveauVol(enVol);
        noter(lanceurCompte, lanceur, (carnet) => auDecollage(carnet, { prix: prixVol }, Date.now()));
        envoiTelemetrie = 0;
        reste = 0;
        son("decollage");
        publier();
        diffuser();
      }
      return;
    }
    if (etat === "vol" && vol && enVol) {
      // Le temps du vol avance de dt × warp, par pas fixes de 50 ms (le reste attend le tick suivant).
      reste = Math.min(reste + dt * warp, MAX_PAS_PAR_TICK * PAS);
      while (reste >= PAS && vol.phase !== "termine") {
        pas(enVol, vol, PAS);
        reste -= PAS;
      }
      suivre(vol);
      envoiTelemetrie -= dt;
      if (envoiTelemetrie <= 0) {
        envoiTelemetrie = TELEMETRIE;
        const p = telemetrie(vol);
        pousserTrace(p);
        ctx.broadcast("telemetrie", p);
        envoyerEvenements(vol);
        publier();
      }
      if (vol.phase === "termine") terminerVol(vol, enVol);
      return;
    }
    if (etat === "fin") {
      fin -= dt;
      if (fin <= 0) remettreSurLePas();
    }
  });
}

export function libelleResultat(r: Resultat | string): string {
  switch (r) {
    case "orbite":
      return "en orbite";
    case "suborbital":
      return "vol suborbital, retombée au sol";
    case "crash":
      return "écrasée au sol";
    case "explosion":
      return "explosion en vol";
    case "clouee":
      return "clouée au sol (pas assez de poussée)";
    case "evasion":
      return "échappe à l'attraction terrestre";
    case "abandon":
      return "détruite par la sauvegarde";
    default:
      return "en vol";
  }
}
export type { Evenement };
