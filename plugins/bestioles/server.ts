/**
 * Les bestioles, côté serveur : le troupeau de l'Île Sauvage, les captures et les pouvoirs.
 *
 *  - Chaque espèce (especes.ts) garde sa population sur l'île, là où elle aime vivre. Une
 *    bestiole flâne, fuit quand on s'approche, s'essouffle, puis reprend. Elle ne bouge que si
 *    un joueur est assez près (sinon elle ne coûte rien).
 *  - Les bestioles se déplacent sur la carte plate de l'île (terrain.ts) ; leur position dans le
 *    monde est posée sur la planète (`surPlanete`), droite selon le haut local.
 *  - Visée (client.ts, règles dans lancer.ts) : C tenu, on vise un point, la bulle part en arc.
 *    Le serveur la fait atterrir au bout de son temps de vol et regarde où est la bestiole à ce
 *    moment-là : plus c'est près de son cœur, plus la capture est sûre. Touchée, elle est prise
 *    dans la bulle, qui se secoue une à trois fois avant de se sceller (ou d'éclater).
 *  - Le Ronflaon : une bulle le retient quelques secondes ; la bulle d'un second joueur le
 *    soulève, et chacun des deux repart avec le sien.
 *  - Une bestiole qui flâne regarde devant elle : approchée par derrière, elle te remarque
 *    deux fois moins tôt.
 *  - Chaque joueur a sa collection (gardée en base, par nom) et une bestiole qui l'accompagne,
 *    dont le pouvoir part avec F.
 *  - On ne porte que trois lignées sur soi (l'équipe, celles de la roue) ; les autres attendent à
 *    l'enclos du Village (enclos.ts), où l'on compose son équipe. Équipe pleine, une capture part
 *    à l'enclos, et on a quelques secondes pour l'échanger sur place.
 *  - Le Limaçon bâtit des murs de parpaings (chantier.ts, murs.ts) : sauvage, pour se cacher ;
 *    compagnon, là où vise son dresseur.
 *  - Deux objectifs de carte (plugin progression) : remplir le bestiaire, et un nombre de
 *    captures. À la relance (prestige), les collections repartent de zéro.
 */
import type { ServerContext } from "@gloubi/server/context";
import type { GameEvents } from "@gloubi/shared";
import { z } from "zod";
import type {} from "../chat/server.js";
import type {} from "../combat/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import { foret, hauteur, LIEUX, MER } from "../ile-sauvage/terrain.js";
import { haut, redresse, surPlanete, versLocal, versMonde, type Vec } from "../physics/planete.js";
import { chantiers } from "./chantier.js";
import { presDeLEnclos } from "./enclos.js";
import { ABRI_K, ouvrageDe, PORTEE_MUR } from "./murs.js";
import {
  assainirEquipe,
  cibleCaptures,
  type Collection,
  DORT,
  EQUIPE_MAX,
  equipeParDefaut,
  equipeVersTexte,
  ENBULLE,
  type Endroit,
  ESPECES,
  type Espece,
  ESSOUFFLEE,
  estNuit,
  FLANE,
  forceDe,
  FUIT,
  GRONDE,
  LIEN_CAPTURE,
  LIEN_POUVOIR,
  lignee,
  MACONNE,
  type Liens,
  liensVersTexte,
  MEUTE_M,
  niveauLien,
  PAR_CLE,
  peutEvoluer,
  rechargeDe,
  relireCollection,
  relireLiens,
  SAUVAGES,
  SONNEE,
  TIRE,
  versTexte,
} from "./especes.js";
import { disperser, rayonSphere, type Salve, salveDe, SAUVAGE } from "./salves.js";
import {
  ATTENTE_RONFLAON,
  chanceDeCapture,
  dureeCapture,
  dureeVol,
  ecartAuCorps,
  ENTRE_LANCERS,
  juger,
  PORTEE_LANCER,
  type Precision,
  secousses,
  SECOUSSE,
  VERDICT,
} from "./lancer.js";
import { instant, type Horloge } from "../ciel/heure.js";
import type {} from "../ciel/types.js";
import "./types.js";

/** Une bestiole ne bouge que si un joueur est à moins de ça (m). */
const ACTIVITE = 160;
/** Rayon de la carte où elles peuvent apparaître (m, autour du pôle). */
const RAYON_ILE = 290;
/** Secondes entre deux apparitions pour une même espèce. */
const RETOUR_S = 25;
/** Durées des pouvoirs (s). */
const CARAPACE_S = 6;
const BERCEUSE_S = 15;
const TREMPEE_S = 8;
/** Le Canigun sauvage : il ne s'éloigne pas plus que ça de son poste (m), et tire à cette distance. */
const TERRITOIRE = 30;
const A_PORTEE = 13;
/** Les cinématiques d'évolution durent tant (s) : pas de pouvoir pendant ce temps. */
const EVOLUTION_S = 4.2;
/** Le Limaçon sauvage : à cette distance devant lui (m) il monte son muret, puis attend avant le suivant (s). */
const MURET_DEVANT = 1.5;
const ENTRE_MURETS = 7;
/** Équipe pleine : après une capture, on a ce temps (s) pour échanger la nouvelle contre une des trois. */
const ECHANGE_S = 15;
/** Passifs. */
const SAUT_RESSORT = 8.6;
const SAUT_NORMAL = 6.5;
const COURSE_LEGERE = 5.5;
const COURSE_NORMALE = 5;

interface Bete {
  id: string;
  e: Espece;
  /** Position sur la carte plate de l'île, et cap (rad, 0 = vers +z). */
  cx: number;
  cz: number;
  cap: number;
  etat: number;
  /** Secondes avant le prochain changement (de cap, d'état). */
  minuteur: number;
  /** Endormie (Berceuse) jusqu'à ce moment (ms). */
  dortJusqua: number;
  /** Prochain clin d'œil (Clignotte en fuite). */
  clin: number;
  /** Prise dans une bulle : qui l'a lancée, quand tombe le verdict, et lequel. */
  bulle?: Bulle;
  /** Sonnée, trempée jusqu'à ce moment (ms). */
  sonneJusqua: number;
  trempeJusqua: number;
  /** Le Canigun : son poste (sur la carte), le joueur qu'il garde à l'œil, ses balles. */
  poste: { x: number; z: number };
  cible?: string;
  tirs: number;
  prochainTir: number;
}

/** Une salve en cours (le pouvoir d'un Canigun ou d'un Caminigun). */
interface Tir {
  par: string;
  espece: string;
  s: Salve;
  /** La visée, tenue à jour par le client pendant le Barrage. */
  dir: Vec;
  reste: number;
  prochaine: number;
  /** Les balles touchées depuis la dernière annonce : on les envoie par paquets. */
  impacts: number[];
}

interface Bulle {
  /** Les lanceurs (deux pour un Ronflaon soulevé à deux). */
  joueurs: string[];
  /** Verdict (ou fin de l'attente du Ronflaon) à ce moment (ms). */
  fin: number;
  reussi: boolean;
  /** Ronflaon : elle attend la bulle d'un second joueur. */
  attente: boolean;
}

/** Une bulle en vol : elle atterrit (côté serveur) à `a` (ms). */
interface Vol {
  par: string;
  impact: Vec;
  a: number;
}

interface Partie {
  especes: string[];
  captures: number;
}

const endroit = (x: number, z: number, nuit: boolean): Endroit => {
  let lieu = Infinity;
  for (const l of LIEUX) lieu = Math.min(lieu, Math.hypot(l.x - x, l.z - z) - l.r);
  const camp = LIEUX.find((l) => l.sorte === "camp");
  return { h: hauteur(x, z), foret: foret(x, z), lieu, camp: camp ? Math.hypot(camp.x - x, camp.z - z) : Infinity, nuit };
};

export default function setup(ctx: ServerContext) {
  const bestioles = ctx.defineComponent("bestiole", { espece: "string", etat: "uint8", trempe: "boolean" });
  const dresseurs = ctx.defineComponent("dresseur", { collection: "string", actif: "string", carapace: "boolean", liens: "string", equipe: "string" });
  const T = () => ctx.component("transform")!;
  /** L'instant du ciel (son horloge peut avoir été avancée : la lune abattue). */
  const instantDuCiel = (now = Date.now()) => {
    let h: Horloge | undefined;
    for (const [, v] of ctx.component("horloge")?.entries() ?? []) h = v;
    return instant(h, now);
  };
  const nomDe = (id: string) => ctx.component("player")?.get(id)?.name ?? "quelqu'un";

  const betes = new Map<string, Bete>();
  /** Collections des joueurs connectés (par id), gardées en base par nom. */
  const collections = new Map<string, Collection>();
  const dernierLancer = new Map<string, number>();
  const vols: Vol[] = [];
  const recharges = new Map<string, number>(); // "id:espèce" -> fin de recharge (ms), chaque bestiole a la sienne
  const carapaces = new Map<string, number>(); // id -> fin (ms)
  const prochaine = new Map<string, number>(); // espèce -> prochaine apparition possible (ms)
  /** Les liens des joueurs connectés (points par lignée), gardés en base par compte. */
  const liens = new Map<string, Liens>();
  const tirs: Tir[] = [];
  /** L'équipe de chaque joueur connecté : trois lignées au plus, gardées en base par compte. */
  const equipes = new Map<string, string[]>();
  /** Une capture partie à l'enclos faute de place : jusqu'à `fin` (ms), on peut l'échanger sur place. */
  const echanges = new Map<string, { espece: string; fin: number }>();
  /** Dernière blessure de chaque joueur (ms) : la Douceur du Pelotin attend 8 s. */
  const blesse = new Map<string, number>();
  let douceur = 0;
  /** Pas de pouvoir jusqu'à ce moment (ms) : sa bestiole est en train d'évoluer. */
  const evolue = new Map<string, number>();
  let partie: Partie = relirePartie(ctx.store.get("partie"));
  let pret = false;

  function relirePartie(brut: unknown): Partie {
    const p = (brut ?? {}) as Partial<Partie>;
    return {
      especes: Array.isArray(p.especes) ? p.especes.filter((c) => typeof c === "string" && PAR_CLE.has(c)) : [],
      captures: typeof p.captures === "number" && p.captures >= 0 ? Math.floor(p.captures) : 0,
    };
  }

  // --- Objectifs de la carte -----------------------------------------------------------------------
  ctx.on("progression:declarer", (d) => {
    d.objectifs.push({
      id: "bestioles:especes",
      titre: "Remplir le bestiaire",
      detail: `Capturer au moins une bestiole de chacune des ${SAUVAGES.length} espèces de l'Île Sauvage (C près d'une bestiole).`,
      cible: SAUVAGES.length,
      unite: "espèces",
      // Une bestiole aux grandes oreilles, vue de face : tête, oreilles, yeux, sourire, pattes.
      dessin:
        "M28 58 Q28 32 50 32 Q72 32 72 58 Q72 80 50 80 Q28 80 28 58 Z M32 42 L22 14 L44 33 M68 42 L78 14 L56 33 M42 54 L42 58 M58 54 L58 58 M43 68 Q50 74 57 68 M36 80 L34 90 M64 80 L66 90",
    });
    d.objectifs.push({
      id: "bestioles:captures",
      titre: "Capturer des bestioles",
      detail: "Sur l'Île Sauvage : approche-toi d'une bestiole et appuie sur C. Essoufflée ou endormie, elle ne s'échappe pas.",
      cible: cibleCaptures(d.prestige),
      unite: "bestioles",
      // Une bulle de capture, avec son reflet et une petite bestiole dedans.
      dessin: "M14 50 Q14 14 50 14 Q86 14 86 50 Q86 86 50 86 Q14 86 14 50 Z M26 36 Q30 26 40 22 M38 62 Q38 46 50 46 Q62 46 62 62 Q62 72 50 72 Q38 72 38 62 Z M44 58 L44 60 M56 58 L56 60",
    });
  });

  // --- Joueurs et collections ----------------------------------------------------------------------
  // Rangées par compte (identifiant stable du cœur) : elles suivent le joueur quand il change de
  // pseudo, et d'une machine à l'autre quand il est connecté.
  const cleBestiaire = (compte: string) => `bestiaire:${compte}`;
  const cleChoix = (compte: string) => `choix:${compte}`;
  const cleLiens = (compte: string) => `lien:${compte}`;
  const cleEquipe = (compte: string) => `equipe:${compte}`;
  /** Anciennes sauvegardes, rangées par pseudo (avant les comptes). */
  const cleAncienne = (nom: string) => `joueur:${nom}`;
  const compteDe = (id: string) => ctx.compte(id) ?? "";
  function majDresseur(id: string) {
    const c = collections.get(id) ?? {};
    const d = dresseurs.get(id);
    if (!d) return;
    d.collection = versTexte(c);
    d.liens = liensVersTexte(liens.get(id) ?? {});
    // L'équipe ne garde que des lignées qu'on a encore ; celle qui accompagne en fait partie.
    const eq = assainirEquipe(equipes.get(id) ?? [], c);
    equipes.set(id, eq);
    d.equipe = equipeVersTexte(eq);
    if (d.actif && (!c[d.actif] || !eq.includes(lignee(d.actif)))) d.actif = "";
  }
  function sauverEquipe(id: string) {
    const compte = compteDe(id);
    if (compte) ctx.store.set(cleEquipe(compte), equipes.get(id) ?? [], { vite: true });
  }
  /** Le niveau de lien d'un joueur avec la lignée d'une espèce (0 à 3). */
  function niveauDe(id: string, cle: string): number {
    const base = lignee(cle);
    const c = collections.get(id) ?? {};
    const e = PAR_CLE.get(base);
    const possede = (c[base] ?? 0) > 0 || (!!e?.evolution && (c[e.evolution] ?? 0) > 0);
    return niveauLien(liens.get(id)?.[base] ?? 0, possede);
  }
  function gagnerLien(id: string, cle: string, points: number) {
    const l = liens.get(id);
    const compte = compteDe(id);
    if (!l) return;
    const base = lignee(cle);
    const avant = niveauDe(id, base);
    l[base] = (l[base] ?? 0) + points;
    majDresseur(id);
    if (compte) ctx.store.set(cleLiens(compte), l, { vite: true });
    const apres = niveauDe(id, base);
    if (apres > avant && avant > 0) ctx.sendTo(id, "lien", { espece: base, niveau: apres });
  }
  function sauverCollection(id: string) {
    const c = collections.get(id);
    const compte = compteDe(id);
    if (c && compte) ctx.store.set(cleBestiaire(compte), c, { vite: true });
  }
  const sauverChoix = (id: string, espece: string) => {
    const compte = compteDe(id);
    if (compte) ctx.store.set(cleChoix(compte), espece, { vite: true });
  };

  ctx.on("player:join", ({ id, name, compte }) => {
    // Un compte sans bestiaire reprend, une seule fois, celui que son pseudo avait avant les comptes.
    if (ctx.store.get(cleBestiaire(compte)) === undefined && ctx.store.get(cleAncienne(name)) !== undefined) {
      ctx.store.set(cleBestiaire(compte), relireCollection(ctx.store.get(cleAncienne(name))));
      ctx.store.set(cleChoix(compte), ctx.store.get<string>(`actif:${name}`) ?? "");
      ctx.store.delete(cleAncienne(name));
      ctx.store.delete(`actif:${name}`);
    }
    const c = relireCollection(ctx.store.get(cleBestiaire(compte)));
    collections.set(id, c);
    const l = relireLiens(ctx.store.get(cleLiens(compte)));
    // Les captures d'avant les liens comptent : chaque bestiole déjà au bestiaire en apporte.
    if (ctx.store.get(cleLiens(compte)) === undefined) for (const [cle, n] of Object.entries(c)) l[lignee(cle)] = (l[lignee(cle)] ?? 0) + n * LIEN_CAPTURE;
    liens.set(id, l);
    const actif = ctx.store.get<string>(cleChoix(compte)) ?? "";
    // Pas encore d'équipe (un compte d'avant la limite de trois) : son compagnon, puis ses liens les plus forts.
    const sauvee = ctx.store.get(cleEquipe(compte));
    const eq = sauvee === undefined ? equipeParDefaut(c, l, c[actif] ? actif : "") : assainirEquipe(sauvee, c);
    equipes.set(id, eq);
    if (sauvee === undefined && eq.length) ctx.store.set(cleEquipe(compte), eq);
    dresseurs.add(id, { collection: versTexte(c), actif: c[actif] && eq.includes(lignee(actif)) ? actif : "", carapace: false, liens: liensVersTexte(l), equipe: equipeVersTexte(eq) });
  });
  // Un invité se connecte à un compte qui existait : ses captures s'ajoutent à celles du compte.
  ctx.on("compte:fusion", ({ de, vers }) => {
    const a = relireCollection(ctx.store.get(cleBestiaire(de)));
    if (Object.keys(a).length > 0) {
      const b = relireCollection(ctx.store.get(cleBestiaire(vers)));
      for (const [espece, n] of Object.entries(a)) b[espece] = (b[espece] ?? 0) + n;
      ctx.store.set(cleBestiaire(vers), b);
      if (!ctx.store.get<string>(cleChoix(vers))) ctx.store.set(cleChoix(vers), ctx.store.get<string>(cleChoix(de)) ?? "");
    }
    const la = relireLiens(ctx.store.get(cleLiens(de)));
    if (Object.keys(la).length > 0) {
      const lb = relireLiens(ctx.store.get(cleLiens(vers)));
      for (const [cle, n] of Object.entries(la)) lb[cle] = (lb[cle] ?? 0) + n;
      ctx.store.set(cleLiens(vers), lb);
    }
    // L'équipe : celle du compte s'il en a une, sinon celle de l'invité.
    if (ctx.store.get(cleEquipe(vers)) === undefined && ctx.store.get(cleEquipe(de)) !== undefined) ctx.store.set(cleEquipe(vers), ctx.store.get(cleEquipe(de)));
    ctx.store.delete(cleEquipe(de));
    ctx.store.delete(cleBestiaire(de));
    ctx.store.delete(cleChoix(de));
    ctx.store.delete(cleLiens(de));
  });
  ctx.on("player:leave", ({ id }) => {
    collections.delete(id);
    liens.delete(id);
    equipes.delete(id);
    echanges.delete(id);
    dernierLancer.delete(id);
    for (const e of ESPECES) recharges.delete(`${id}:${e.cle}`);
    carapaces.delete(id);
    blesse.delete(id);
    evolue.delete(id);
    for (let i = tirs.length - 1; i >= 0; i--) if (tirs[i]!.par === id) tirs.splice(i, 1);
  });

  ctx.onMessage("choisir", z.object({ espece: z.string().max(32) }), (from, { espece }) => {
    const d = dresseurs.get(from);
    const c = collections.get(from);
    if (!d || !c) return;
    if (espece !== "" && !c[espece]) return;
    // On n'appelle que celles qu'on porte sur soi ; les autres sont à l'enclos.
    if (espece !== "" && !(equipes.get(from) ?? []).includes(lignee(espece))) {
      ctx.sendTo(from, "refus", { raison: "enclos" });
      return;
    }
    d.actif = espece;
    sauverChoix(from, espece);
  });

  // --- L'équipe : trois lignées sur soi, les autres à l'enclos du Village ----------------------------
  /** Pose une équipe (déjà jugée saine), range celle qui accompagne si elle n'en est plus. */
  function poserEquipe(id: string, eq: string[]) {
    equipes.set(id, eq);
    sauverEquipe(id);
    majDresseur(id);
    const d = dresseurs.get(id);
    if (d) sauverChoix(id, d.actif);
  }
  // À l'enclos : on compose son équipe comme on veut.
  ctx.onMessage("equipe", z.object({ equipe: z.array(z.string().max(32)).max(EQUIPE_MAX) }), (from, { equipe }) => {
    const c = collections.get(from);
    const moi = T().get(from);
    if (!c || !moi) return;
    if (!presDeLEnclos(moi)) {
      ctx.sendTo(from, "refus", { raison: "loin" });
      return;
    }
    poserEquipe(from, assainirEquipe(equipe, c));
  });
  // Juste après une capture, équipe pleine : la nouvelle prend la place d'une des trois, sur place.
  ctx.onMessage("echanger", z.object({ sort: z.string().max(32) }), (from, { sort }) => {
    const e = echanges.get(from);
    const eq = equipes.get(from);
    const c = collections.get(from);
    if (!e || !eq || !c || Date.now() > e.fin) return;
    const i = eq.indexOf(sort);
    if (i < 0 || eq.includes(e.espece) || !c[e.espece]) return;
    echanges.delete(from);
    const neuve = [...eq];
    neuve[i] = e.espece;
    const d = dresseurs.get(from);
    const accompagnait = !!d?.actif && lignee(d.actif) === sort;
    poserEquipe(from, assainirEquipe(neuve, c));
    // Celle qui part accompagnait : la nouvelle prend aussi sa place à tes côtés.
    if (d && accompagnait) {
      d.actif = e.espece;
      sauverChoix(from, d.actif);
    }
    ctx.sendTo(from, "echange", { entre: e.espece, sort });
  });

  // --- Le troupeau ---------------------------------------------------------------------------------
  const poseTmp = { x: 0, y: 0, z: 0 };
  const u = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0, w: 1 };

  /** Écrit la position de la bestiole dans le monde (sur la planète). */
  function poser(b: Bete) {
    const t = T().get(b.id);
    if (!t) return;
    const sol = Math.max(0, hauteur(b.cx, b.cz));
    surPlanete(b.cx, MER + sol + b.e.vol, b.cz, poseTmp);
    haut(poseTmp.x, poseTmp.y, poseTmp.z, u);
    redresse(u, q);
    // Le cap, autour du haut local : q × (rotation autour de Y).
    const s = Math.sin(b.cap / 2);
    const c = Math.cos(b.cap / 2);
    t.x = poseTmp.x;
    t.y = poseTmp.y;
    t.z = poseTmp.z;
    t.qx = q.x * c - q.z * s;
    t.qy = q.w * s + q.y * c;
    t.qz = q.z * c + q.x * s;
    t.qw = q.w * c - q.y * s;
  }

  function apparaitre(e: Espece, joueurs: Vec[], nuit: boolean): boolean {
    for (let essai = 0; essai < 60; essai++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * RAYON_ILE;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (!e.vit(endroit(x, z, nuit))) continue;
      // Pas sous le nez d'un joueur.
      surPlanete(x, MER + hauteur(x, z), z, poseTmp);
      if (joueurs.some((j) => Math.hypot(j.x - poseTmp.x, j.y - poseTmp.y, j.z - poseTmp.z) < 30)) continue;
      const id = ctx.world.create();
      T().add(id, { x: 0, y: 0, z: 0 });
      bestioles.add(id, { espece: e.cle, etat: e.cle === "ronflaon" ? DORT : FLANE, trempe: false });
      const b: Bete = {
        id,
        e,
        cx: x,
        cz: z,
        cap: Math.random() * Math.PI * 2,
        etat: FLANE,
        minuteur: 1 + Math.random() * 3,
        dortJusqua: 0,
        clin: 0,
        sonneJusqua: 0,
        trempeJusqua: 0,
        poste: { x, z },
        tirs: 0,
        prochainTir: 0,
      };
      if (e.cle === "ronflaon") b.etat = DORT;
      betes.set(id, b);
      poser(b);
      return true;
    }
    return false;
  }

  function retirer(id: string) {
    chantier.raser(id); // les murets d'un Limaçon sauvage tombent avec lui
    betes.delete(id);
    ctx.world.destroy(id);
  }

  /** Les joueurs (position dans le monde). */
  function joueurs(): Array<Vec & { id: string }> {
    const out: Array<Vec & { id: string }> = [];
    for (const [id] of ctx.component("player")!.entries()) {
      const t = T().get(id);
      if (t) out.push({ id, x: t.x, y: t.y, z: t.z });
    }
    return out;
  }

  const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  /** Les murs des Limaçons (chantier.ts) : on ne mure ni joueur ni bestiole. */
  const chantier = chantiers(ctx, {
    joueurs,
    *betes() {
      for (const b of betes.values()) {
        const t = T().get(b.id);
        if (t) yield { id: b.id, x: t.x, y: t.y, z: t.z, taille: b.e.taille };
      }
    },
  });

  let recensement = 0;
  ctx.on("world:ready", () => {
    pret = true;
    const nuit = estNuit(instantDuCiel());
    for (const e of ESPECES) for (let i = 0; i < e.population; i++) apparaitre(e, [], nuit);
    ctx.log(`${betes.size} bestioles sur l'île`);
  });

  const local = { x: 0, y: 0, z: 0 };
  ctx.on("tick", ({ dt }) => {
    if (!pret) return;
    const now = Date.now();
    const js = joueurs();

    // Fin des carapaces.
    for (const [id, fin] of carapaces) {
      if (now < fin) continue;
      carapaces.delete(id);
      const d = dresseurs.get(id);
      if (d) d.carapace = false;
    }

    // Les salves des chiens (Rafale, Barrage), les murs des Limaçons.
    tirer(now);
    chantier.tick(now);
    // Les passifs des compagnons : sauter plus haut, courir plus vite, se soigner doucement.
    passifs(dt, now);

    // Toutes les 2 s : on complète les populations, et les luciolines s'en vont au lever du jour.
    recensement -= dt;
    if (recensement <= 0) {
      recensement = 2;
      const nuit = estNuit(instantDuCiel(now));
      const compte = new Map<string, number>();
      for (const b of [...betes.values()]) {
        if (b.e.cle === "lucioline" && !nuit && !b.bulle && !js.some((j) => distance(j, T().get(b.id) ?? j) < 25)) {
          retirer(b.id);
          continue;
        }
        compte.set(b.e.cle, (compte.get(b.e.cle) ?? 0) + 1);
      }
      for (const e of ESPECES) {
        if ((compte.get(e.cle) ?? 0) >= e.population) continue;
        if (now < (prochaine.get(e.cle) ?? 0)) continue;
        if (apparaitre(e, js, nuit)) prochaine.set(e.cle, now + RETOUR_S * 1000 * (e.rarete === "rare" ? 3 : 1));
      }
    }

    // Les bulles en vol qui arrivent, puis les bulles qui rendent leur verdict.
    for (let i = 0; i < vols.length; ) {
      if (now >= vols[i]!.a) atterrir(vols.splice(i, 1)[0]!, now);
      else i++;
    }
    for (const b of [...betes.values()]) if (b.bulle && now >= b.bulle.fin) verdict(b, now);

    for (const b of betes.values()) {
      const t = T().get(b.id);
      if (!t || b.bulle) continue;
      // Le joueur le plus proche.
      let proche: (Vec & { id: string }) | undefined;
      let d = Infinity;
      for (const j of js) {
        const dj = distance(j, t);
        if (dj < d) {
          d = dj;
          proche = j;
        }
      }
      if (d > ACTIVITE) continue;
      const comp = bestioles.get(b.id);
      if (!comp) continue;

      let vitesse = 0;
      if (b.e.cle === "ronflaon") {
        b.etat = DORT;
      } else if (now < b.dortJusqua) {
        b.etat = DORT;
      } else if (now < b.sonneJusqua) {
        b.etat = SONNEE;
      } else if (b.e.cle === "canigun") {
        vitesse = garder(b, t, proche, d, dt, now);
      } else if (b.e.cle === "limacon") {
        vitesse = maconner(b, t, proche, d, dt, now);
      } else {
        if (b.etat === DORT || b.etat === SONNEE) b.etat = FLANE;
        b.minuteur -= dt;
        if (b.etat === FLANE) {
          vitesse = b.e.flane;
          if (b.minuteur <= 0) {
            b.cap += (Math.random() - 0.5) * 2.4;
            b.minuteur = 1.5 + Math.random() * 3;
            // De temps en temps, une pause.
            if (Math.random() < 0.3) b.minuteur = -(1 + Math.random() * 2);
          }
          if (b.minuteur < 0 && b.minuteur > -10) vitesse = 0;
          // Le Bâillement du Ronflaon : on remarque son dresseur bien moins tôt.
          const mefiance = b.e.mefiance * (proche && accompagne(proche.id, "ronflaon") ? 0.7 : 1);
          if (d < mefiance && proche) {
            // Elle regarde devant elle : approchée par derrière, elle te remarque bien plus tard.
            haut(t.x, t.y, t.z, u);
            versLocal(u, { x: proche.x - t.x, y: proche.y - t.y, z: proche.z - t.z }, local);
            const a = Math.atan2(local.x, local.z) - b.cap;
            const deFace = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.9;
            if (d < mefiance * (deFace ? 1 : 0.5)) {
              b.etat = FUIT;
              b.minuteur = b.e.souffle;
            }
          }
        } else if (b.etat === FUIT) {
          vitesse = b.e.fuite;
          if (proche) {
            // Fuir le joueur le plus proche, sur la carte : sa direction vue d'ici, dans le repère local.
            haut(t.x, t.y, t.z, u);
            versLocal(u, { x: t.x - proche.x, y: t.y - proche.y, z: t.z - proche.z }, local);
            if (Math.hypot(local.x, local.z) > 1e-3) b.cap = Math.atan2(local.x, local.z) + (Math.random() - 0.5) * 0.3;
          }
          if (b.e.cle === "clignotte" && now > b.clin) {
            b.clin = now + 1400 + Math.random() * 800;
            if (Math.random() < 0.6) sauter(b, 5);
          }
          if (b.minuteur <= 0) {
            b.etat = ESSOUFFLEE;
            b.minuteur = b.e.repos;
          }
        } else if (b.etat === ESSOUFFLEE) {
          if (b.minuteur <= 0) {
            b.etat = FLANE;
            b.minuteur = 0.5;
          }
        }
      }
      const trempe = now < b.trempeJusqua;
      if (vitesse > 0) avancer(b, vitesse * dt * (trempe ? 0.5 : 1));
      if (comp.etat !== b.etat) comp.etat = b.etat;
      if (comp.trempe !== trempe) comp.trempe = trempe;
      poser(b);
    }
  });

  /** Un joueur a-t-il cette lignée avec lui ? (« canigun » vaut aussi pour un Caminigun.) */
  const accompagne = (id: string, base: string) => {
    const a = dresseurs.get(id)?.actif;
    return !!a && lignee(a) === base;
  };
  /** Le cap (rad) de la bestiole vers un point du monde. */
  function capVers(b: Bete, t: Vec, p: Vec): number | undefined {
    haut(t.x, t.y, t.z, u);
    versLocal(u, { x: p.x - t.x, y: p.y - t.y, z: p.z - t.z }, local);
    return Math.hypot(local.x, local.z) > 1e-3 ? Math.atan2(local.x, local.z) : undefined;
  }

  /**
   * Le Canigun garde son camp. Il flâne autour de son poste ; un joueur approche : il se campe et
   * gronde (un avertissement d'une seconde), le charge s'il est loin, puis tire une courte rafale.
   * Ensuite il recharge, assis (« essoufflé ») : c'est le moment de le mettre en bulle. Il ne
   * s'éloigne jamais beaucoup de son poste.
   */
  function garder(b: Bete, t: Vec, proche: (Vec & { id: string }) | undefined, d: number, dt: number, now: number): number {
    if (b.etat === DORT || b.etat === SONNEE || b.etat === FUIT) {
      b.etat = proche && d < b.e.mefiance ? GRONDE : FLANE;
      b.minuteur = 0.5;
      b.cible = proche?.id;
    }
    b.minuteur -= dt;
    const loinDuPoste = Math.hypot(b.cx - b.poste.x, b.cz - b.poste.z);
    const cible = b.cible ? T().get(b.cible) : undefined;
    const dc = cible ? distance(cible, t) : Infinity;
    if (b.etat === FLANE) {
      let vitesse = b.e.flane;
      if (b.minuteur <= 0) {
        b.cap += (Math.random() - 0.5) * 2.4;
        b.minuteur = 1.5 + Math.random() * 3;
        if (Math.random() < 0.35) b.minuteur = -(1 + Math.random() * 2.5);
      }
      if (b.minuteur < 0 && b.minuteur > -10) vitesse = 0;
      // Trop loin de son poste : il y retourne.
      if (loinDuPoste > 12) b.cap = Math.atan2(b.poste.x - b.cx, b.poste.z - b.cz);
      const mefiance = b.e.mefiance * (proche && accompagne(proche.id, "ronflaon") ? 0.7 : 1);
      if (proche && d < mefiance) {
        b.etat = GRONDE;
        b.cible = proche.id;
        b.minuteur = 1.1;
        return 0;
      }
      return vitesse;
    }
    if (b.etat === GRONDE) {
      if (!cible || dc > b.e.mefiance + 10 || loinDuPoste > TERRITOIRE + 8) {
        // Parti, ou trop loin : il retourne à son poste.
        b.etat = FLANE;
        b.cible = undefined;
        b.minuteur = 1;
        return 0;
      }
      const cap = capVers(b, t, cible);
      if (cap !== undefined) b.cap = cap;
      if (b.minuteur <= 0 && dc < A_PORTEE) {
        b.etat = TIRE;
        b.tirs = SAUVAGE.balles;
        b.prochainTir = now;
        return 0;
      }
      // Trop loin pour tirer : il charge (sans quitter son territoire).
      return dc > A_PORTEE - 2 && loinDuPoste < TERRITOIRE ? b.e.fuite : 0;
    }
    if (b.etat === TIRE) {
      if (!cible) {
        b.etat = ESSOUFFLEE;
        b.minuteur = b.e.repos;
        return 0;
      }
      const cap = capVers(b, t, cible);
      if (cap !== undefined) b.cap = cap;
      while (b.tirs > 0 && now >= b.prochainTir) {
        b.tirs--;
        b.prochainTir += SAUVAGE.cadence * 1000;
        tirSauvage(b, t, cible);
      }
      if (b.tirs <= 0) {
        b.etat = ESSOUFFLEE;
        b.minuteur = b.e.repos;
      }
      return 0;
    }
    if (b.etat === ESSOUFFLEE && b.minuteur <= 0) {
      b.etat = cible && dc < b.e.mefiance ? GRONDE : FLANE;
      b.minuteur = 0.7;
    }
    return 0;
  }

  /**
   * Le Limaçon sauvage ne fuit pas : il maçonne. Un joueur approche : il se tourne vers lui et
   * monte un muret entre eux, à petits coups de tête (occupé, il ne voit plus rien : c'est le
   * moment de le mettre en bulle). Puis il se tasse derrière. Le muret arrête l'arc des bulles : il
   * faut le contourner (il en montera un autre, un peu plus tard), lober de près, ou venir à deux.
   */
  function maconner(b: Bete, t: Vec, proche: (Vec & { id: string }) | undefined, d: number, dt: number, now: number): number {
    if (b.etat === DORT || b.etat === SONNEE || b.etat === ESSOUFFLEE) {
      b.etat = FLANE;
      b.minuteur = 1;
    }
    b.minuteur -= dt;
    const mefiance = b.e.mefiance * (proche && accompagne(proche.id, "ronflaon") ? 0.7 : 1);
    if (b.etat === FLANE) {
      let vitesse = b.e.flane;
      if (b.minuteur <= 0) {
        b.cap += (Math.random() - 0.5) * 1.6;
        b.minuteur = 2.5 + Math.random() * 4;
        if (Math.random() < 0.35) b.minuteur = -(1.5 + Math.random() * 3);
      }
      if (b.minuteur < 0 && b.minuteur > -10) vitesse = 0;
      if (proche && d < mefiance) {
        // Comme les autres, il regarde devant lui : par derrière, on l'approche de bien plus près.
        const cap = capVers(b, t, proche);
        const a = (cap ?? b.cap) - b.cap;
        const deFace = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.9;
        if (d < mefiance * (deFace ? 1 : 0.5)) {
          b.cible = proche.id;
          if (cap !== undefined) b.cap = cap;
          if (now >= b.prochainTir) {
            b.etat = MACONNE;
            b.minuteur = b.e.repos;
          } else {
            b.etat = FUIT;
            b.minuteur = 0.6;
          }
          return 0;
        }
      }
      return vitesse;
    }
    const cible = b.cible ? T().get(b.cible) : undefined;
    if (b.etat === MACONNE) {
      const cap = cible ? capVers(b, t, cible) : undefined;
      if (cap !== undefined) b.cap = tournerVers(b.cap, cap, dt * 2.5);
      if (b.minuteur > 0) return 0;
      // Le muret, devant lui, face à celui qui approche.
      haut(t.x, t.y, t.z, u);
      const up = { ...u };
      const devant = versMonde(up, Math.sin(b.cap), Math.cos(b.cap), { x: 0, y: 0, z: 0 });
      const au = { x: t.x + devant.x * MURET_DEVANT, y: t.y + devant.y * MURET_DEVANT + up.y * 0.2, z: t.z + devant.z * MURET_DEVANT };
      // (Vu du Limaçon, le bâtisseur regarde vers le joueur : le mur est en travers.)
      chantier.batir(b.id, "muret", au, devant, now);
      b.prochainTir = now + ENTRE_MURETS * 1000;
      b.etat = FUIT;
      b.minuteur = 2;
      return 0;
    }
    if (b.etat === FUIT && b.minuteur <= 0) {
      // Tassé derrière son muret. Le joueur est parti : il repart. Il a tourné autour : un autre muret.
      const dc = cible ? distance(cible, t) : Infinity;
      const suivi = proche && d < mefiance + 3 ? proche : undefined;
      if (!suivi && dc > mefiance + 3) {
        b.etat = FLANE;
        b.cible = undefined;
        b.minuteur = 1.5;
      } else if (now >= b.prochainTir) {
        // Son muret tient encore et le joueur est toujours derrière : il ne bouge pas.
        const vers = suivi ?? cible;
        const cap = vers ? capVers(b, t, vers) : undefined;
        const ecart = cap === undefined ? 0 : Math.abs(Math.atan2(Math.sin(cap - b.cap), Math.cos(cap - b.cap)));
        if (chantier.nombre(b.id) > 0 && ecart < 1) b.minuteur = 0.4;
        else {
          b.cible = suivi?.id ?? b.cible;
          b.etat = MACONNE;
          b.minuteur = b.e.repos;
        }
      } else b.minuteur = 0.4;
    }
    return 0;
  }
  /** Tourner un cap vers un autre, au plus `max` rad, par le plus court. */
  function tournerVers(de: number, vers: number, max: number): number {
    const d = Math.atan2(Math.sin(vers - de), Math.cos(vers - de));
    return de + Math.max(-max, Math.min(max, d));
  }

  /** Une balle du Canigun sauvage, de sa gueule vers le torse de sa cible. */
  function tirSauvage(b: Bete, t: Vec, cible: Vec) {
    haut(t.x, t.y, t.z, u);
    const de = { x: t.x + u.x * 0.85, y: t.y + u.y * 0.85, z: t.z + u.z * 0.85 };
    const vise = { x: cible.x + u.x * 0.3 - de.x, y: cible.y + u.y * 0.3 - de.y, z: cible.z + u.z * 0.3 - de.z };
    const l = Math.hypot(vise.x, vise.y, vise.z) || 1;
    const dir = disperser({ x: vise.x / l, y: vise.y / l, z: vise.z / l }, SAUVAGE.dispersion, Math.random(), Math.random());
    // Le point de départ un peu devant lui, pour ne pas se toucher lui-même.
    const depart = { x: de.x + dir.x * 0.5, y: de.y + dir.y * 0.5, z: de.z + dir.z * 0.5 };
    const impact = balle(b.id, depart, dir, SAUVAGE, []);
    ctx.broadcast("balles", { par: b.id, espece: "canigun", pts: impact });
  }

  /**
   * Une balle : le premier corps (joueur, objet, décor) ou la première bestiole sur sa route. Un
   * joueur ou ce qui a des pv encaisse, un objet est poussé, une bestiole est sonnée. Rend
   * l'impact [x, y, z, touché (0 rien, 1 décor, 2 quelqu'un)].
   */
  function balle(par: string, de: Vec, dir: Vec, s: Salve, ignore: string[], arme = "canigun"): number[] {
    const a = { x: de.x + dir.x * s.portee, y: de.y + dir.y * s.portee, z: de.z + dir.z * s.portee };
    const q: GameEvents["physics:raycast"] = { from: de, to: a, ignore };
    ctx.emit("physics:raycast", q);
    let loin = q.hit ? distance(de, q.hit) : s.portee;
    // Les bestioles ne sont pas dans la physique : leur silhouette, une sphère.
    let bete: Bete | undefined;
    if (s.sonne > 0) {
      for (const b of betes.values()) {
        if (b.id === par || b.bulle) continue;
        const t = T().get(b.id);
        if (!t) continue;
        haut(t.x, t.y, t.z, u);
        const k = b.e.vol > 0 ? 0 : b.e.taille * 0.45;
        const c = { x: t.x + u.x * k, y: t.y + u.y * k, z: t.z + u.z * k };
        const r = rayonSphere(de, dir, c, b.e.taille * 0.55);
        if (r !== undefined && r < loin) {
          loin = r;
          bete = b;
        }
      }
    }
    const p = { x: de.x + dir.x * loin, y: de.y + dir.y * loin, z: de.z + dir.z * loin };
    if (bete) {
      sonner(bete, s.sonne);
      return [p.x, p.y, p.z, 2];
    }
    if (!q.hit) return [p.x, p.y, p.z, 0];
    const id = q.hit.id;
    if (!id) return [p.x, p.y, p.z, 1];
    const joueur = ctx.component("player")!.has(id) ? id : ctx.component("peepPart")?.get(id)?.owner;
    const victime = joueur && ctx.component("player")!.has(joueur) ? joueur : ctx.component("vie")?.has(id) ? id : undefined;
    const tireur = ctx.component("player")!.has(par) ? par : undefined;
    if (victime) {
      ctx.emit("combat:degats", { id: victime, montant: s.degats, ...(tireur ? { par: tireur } : {}), cause: "tir", arme });
      if (joueur && s.pousse > 1 && !accompagne(joueur, "limacon")) ctx.emit("physics:launch", { id: joueur, x: dir.x * s.pousse, y: dir.y * s.pousse + 0.4, z: dir.z * s.pousse });
      return [p.x, p.y, p.z, 2];
    }
    const corps = ctx.component("body")?.get(id);
    if (corps && corps.mass > 0 && !corps.kinematic) {
      const k = s.pousse * corps.mass;
      ctx.emit("physics:impulse", { id, x: dir.x * k, y: dir.y * k, z: dir.z * k });
    }
    return [p.x, p.y, p.z, 1];
  }

  /** Sonnée : elle titube sur place quelques secondes (le Ronflaon dort trop bien pour ça). */
  function sonner(b: Bete, s: number) {
    if (b.e.cle === "ronflaon" || b.bulle || b.etat === DORT) return;
    const now = Date.now();
    const neuf = now >= b.sonneJusqua;
    b.sonneJusqua = now + s * 1000;
    b.etat = SONNEE;
    const comp = bestioles.get(b.id);
    if (comp) comp.etat = SONNEE;
    if (neuf) ctx.broadcast("sonnee", { id: b.id });
  }

  /** Fait avancer la bestiole de `pas` m sur la carte ; elle fait demi-tour devant l'eau. */
  function avancer(b: Bete, pas: number) {
    const x = b.cx + Math.sin(b.cap) * pas;
    const z = b.cz + Math.cos(b.cap) * pas;
    const h = hauteur(x, z);
    const eau = b.e.cle === "flaquette" ? 0.2 : 1;
    if (h < eau || Math.hypot(x, z) > RAYON_ILE + 20) {
      b.cap += Math.PI * (0.6 + Math.random() * 0.8);
      return;
    }
    b.cx = x;
    b.cz = z;
  }

  /** Clin d'œil : un bond instantané droit devant (sans tomber à l'eau). */
  function sauter(b: Bete, m: number) {
    for (let i = 0; i < 4; i++) avancer(b, m / 4);
    ctx.broadcast("clin", { id: b.id });
  }

  // --- Captures ------------------------------------------------------------------------------------
  // Le client envoie le point où sa bulle va arriver (il a tracé l'arc, obstacles compris). On
  // la fait atterrir au bout de son temps de vol, un peu plus tôt : le client voit les bestioles
  // ~100 ms dans le passé, c'est ce qu'il a visé.
  const point = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() });
  ctx.onMessage("lancer", point, (from, a) => {
    const now = Date.now();
    if (now - (dernierLancer.get(from) ?? 0) < ENTRE_LANCERS * 1000 - 60) return;
    const moi = T().get(from);
    if (!moi || !collections.has(from)) return;
    const d = distance(moi, a);
    if (d > PORTEE_LANCER + 3) return;
    dernierLancer.set(from, now);
    const t = dureeVol(d);
    vols.push({ par: from, impact: { x: a.x, y: a.y, z: a.z }, a: now + Math.max(0.05, t - 0.12) * 1000 });
    ctx.broadcast("lancer", { par: from, x: a.x, y: a.y, z: a.z, t });
  });

  /** La bulle arrive : sur qui, et de combien elle l'a manqué ? */
  function atterrir(v: Vol, now: number) {
    let cible: Bete | undefined;
    let ecart = Infinity;
    for (const b of betes.values()) {
      // Déjà dans une bulle : seul le Ronflaon qui attend en accepte une seconde, d'un autre joueur.
      if (b.bulle && !(b.bulle.attente && !b.bulle.joueurs.includes(v.par))) continue;
      const t = T().get(b.id);
      if (!t || distance(t, v.impact) > 10) continue;
      haut(t.x, t.y, t.z, u);
      const ec = ecartAuCorps(v.impact, t, u, b.e);
      if (ec < ecart) {
        ecart = ec;
        cible = b;
      }
    }
    const { x, y, z } = v.impact;
    if (!cible) {
      ctx.broadcast("impact", { x, y, z, par: v.par, precision: "rate" });
      return;
    }
    const { precision, qualite } = juger(ecart, cible.e);
    if (precision === "rate" || precision === "frole") {
      if (precision === "frole") sursaut(cible, v.impact, v.par);
      ctx.broadcast("impact", { x, y, z, par: v.par, precision, id: cible.id });
      return;
    }
    enfermer(cible, v.par, precision, qualite, now);
  }

  /** Une bulle lui frôle le nez : elle détale à l'opposé (sauf si elle dort). */
  function sursaut(b: Bete, de: Vec, par: string) {
    if (b.e.cle === "canigun") {
      // On lui lance une bulle au nez : il se fâche.
      if (b.etat === FLANE || b.etat === GRONDE) {
        b.etat = GRONDE;
        b.cible = par;
        b.minuteur = Math.min(b.minuteur, 0.4);
      }
      return;
    }
    if (b.etat !== FLANE && b.etat !== ESSOUFFLEE) return;
    if (b.e.fuite <= 0 && b.e.cle !== "galetou") return;
    const t = T().get(b.id);
    if (!t) return;
    haut(t.x, t.y, t.z, u);
    versLocal(u, { x: t.x - de.x, y: t.y - de.y, z: t.z - de.z }, local);
    if (Math.hypot(local.x, local.z) > 1e-3) b.cap = Math.atan2(local.x, local.z);
    b.etat = FUIT;
    b.minuteur = b.e.souffle;
    const comp = bestioles.get(b.id);
    if (comp) comp.etat = FUIT;
  }

  function enfermer(b: Bete, par: string, precision: Precision, qualite: number, now: number) {
    const nom = nomDe(par);
    if (b.e.cle === "ronflaon") {
      if (b.bulle) {
        // La seconde bulle : à deux, il se soulève.
        b.bulle.joueurs.push(par);
        b.bulle.attente = false;
        b.bulle.reussi = true;
        b.bulle.fin = now + dureeCapture(3) * 1000;
        ctx.broadcast("enferme", { id: b.id, par, nom, precision, n: 3, aide: true });
      } else {
        b.bulle = { joueurs: [par], fin: now + ATTENTE_RONFLAON * 1000, reussi: false, attente: true };
        ctx.broadcast("enferme", { id: b.id, par, nom, precision, n: 0, attente: ATTENTE_RONFLAON });
      }
    } else {
      const chance = chanceDeCapture(b.e, b.etat, precision, qualite);
      const { reussi, n } = secousses(chance, Math.random());
      b.bulle = { joueurs: [par], fin: now + dureeCapture(n) * 1000, reussi, attente: false };
      ctx.broadcast("enferme", { id: b.id, par, nom, precision, n, chance });
    }
    b.etat = ENBULLE;
    const comp = bestioles.get(b.id);
    if (comp) comp.etat = ENBULLE;
  }

  function verdict(b: Bete, now: number) {
    const bu = b.bulle!;
    if (bu.attente) {
      // Personne n'est venu aider : le Ronflaon tente sa chance seul, et la bulle se secoue.
      const { reussi, n } = secousses(b.e.chance, Math.random());
      bu.attente = false;
      bu.reussi = reussi;
      bu.fin = now + (n * SECOUSSE + VERDICT) * 1000;
      ctx.broadcast("secousses", { id: b.id, n });
      return;
    }
    const presents = bu.joueurs.filter((j) => collections.has(j));
    if (bu.reussi && presents.length) {
      capturer(b, presents, now);
      return;
    }
    // La bulle éclate : elle détale (le Galetou se roule en boule, le Ronflaon se rendort).
    b.bulle = undefined;
    if (b.e.cle === "ronflaon") b.etat = DORT;
    else if (b.e.cle === "canigun") {
      // Furieux : il se retourne contre celui qui l'a enfermé.
      b.etat = GRONDE;
      b.cible = bu.joueurs[0];
      b.minuteur = 0.3;
    } else {
      b.etat = FUIT;
      b.minuteur = b.e.souffle * 1.3;
    }
    const comp = bestioles.get(b.id);
    if (comp) comp.etat = b.etat;
    const t = T().get(b.id);
    ctx.broadcast("echappe", { id: b.id, x: t?.x ?? 0, y: t?.y ?? 0, z: t?.z ?? 0, espece: b.e.cle, par: bu.joueurs[0] ?? "", seul: b.e.cle === "ronflaon" });
  }

  function capturer(b: Bete, joueursQui: string[], now: number) {
    const t = T().get(b.id);
    const pos = { x: t?.x ?? 0, y: t?.y ?? 0, z: t?.z ?? 0 };
    retirer(b.id);
    const pour: Array<{ id: string; nom: string; nouvelle: boolean; enclos?: number }> = [];
    for (const id of joueursQui) {
      const c = collections.get(id)!;
      const nouvelle = !c[b.e.cle];
      c[b.e.cle] = (c[b.e.cle] ?? 0) + 1;
      gagnerLien(id, b.e.cle, LIEN_CAPTURE);
      const d = dresseurs.get(id);
      // Elle rejoint l'équipe s'il reste une place ; sinon elle part à l'enclos, et on a un
      // moment pour l'échanger, sur place, contre une des trois.
      const eq = equipes.get(id) ?? [];
      const base = lignee(b.e.cle);
      let enclos = false;
      if (!eq.includes(base)) {
        if (eq.length < EQUIPE_MAX) {
          equipes.set(id, [...eq, base]);
          sauverEquipe(id);
        } else {
          enclos = true;
          echanges.set(id, { espece: base, fin: now + ECHANGE_S * 1000 });
        }
      }
      if (d && !d.actif && !enclos) d.actif = b.e.cle;
      majDresseur(id);
      sauverCollection(id);
      const nom = nomDe(id);
      if (d) sauverChoix(id, d.actif);
      pour.push({ id, nom, nouvelle, ...(enclos ? { enclos: ECHANGE_S } : {}) });
      ctx.emit("bestioles:capture", { id, espece: b.e.cle, nouvelle });
      partie.captures++;
      ctx.emit("progression:avance", { id: "bestioles:captures", ajoute: 1, par: nom });
    }
    ctx.broadcast("capture", { ...pos, id: b.id, espece: b.e.cle, pour });
    if (!partie.especes.includes(b.e.cle)) {
      partie.especes.push(b.e.cle);
      ctx.emit("progression:avance", { id: "bestioles:especes", valeur: partie.especes.length, par: pour.map((p) => p.nom).join(" et ") });
    }
    ctx.store.set("partie", partie);
    prochaine.set(b.e.cle, Math.max(prochaine.get(b.e.cle) ?? 0, now + RETOUR_S * 1000));
  }

  // --- Pouvoirs ------------------------------------------------------------------------------------
  const dir = z.object({ dx: z.number().finite(), dy: z.number().finite(), dz: z.number().finite() });
  /** Le pouvoir : la direction visée, et pour les bâtisseurs le point où monter le mur. */
  const pouvoir = dir.extend({ x: z.number().finite().optional(), y: z.number().finite().optional(), z: z.number().finite().optional() });
  /** La meute : un autre joueur, près de lui, dont le compagnon est d'une autre famille. */
  function enMeute(id: string): boolean {
    const a = dresseurs.get(id)?.actif;
    const e = a ? PAR_CLE.get(a) : undefined;
    const t = T().get(id);
    if (!e || !t) return false;
    for (const [pid, d] of dresseurs.entries()) {
      if (pid === id || !d.actif) continue;
      const f = PAR_CLE.get(d.actif)?.famille;
      if (!f || f === e.famille) continue;
      const tp = T().get(pid);
      if (tp && distance(tp, t) < MEUTE_M) return true;
    }
    return false;
  }
  /** Le joueur et les membres de son pantin (ses balles ne le touchent pas). */
  function sonGroupe(id: string): string[] {
    const ids = [id];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === id) ids.push(pid);
    return ids;
  }

  ctx.onMessage("pouvoir", pouvoir, (from, v) => {
    const d = dresseurs.get(from);
    const moi = T().get(from);
    if (!d || !moi || !d.actif) return;
    const e = PAR_CLE.get(d.actif);
    if (!e) return;
    const now = Date.now();
    const cle = `${from}:${e.cle}`;
    if (now < (recharges.get(cle) ?? 0) || now < (evolue.get(from) ?? 0)) return;
    const niveau = niveauDe(from, e.cle);
    const force = forceDe(niveau);
    const meute = enMeute(from);
    const recharge = rechargeDe(e, niveau, meute);
    // Les bâtisseurs : le mur d'abord. Refusé (quelqu'un dessous, trop loin, pas de sol) : rien
    // n'est dépensé, et le joueur sait pourquoi.
    if (lignee(e.cle) === "limacon") {
      if (v.x === undefined || v.y === undefined || v.z === undefined) return;
      const point = { x: v.x, y: v.y, z: v.z };
      const r = distance(moi, point) > PORTEE_MUR + 2 ? { refus: "loin" as const } : chantier.batir(from, ouvrageDe(e.cle, force), point, { x: point.x - moi.x, y: point.y - moi.y, z: point.z - moi.z }, now);
      if ("refus" in r) {
        ctx.sendTo(from, "refus", { raison: r.refus });
        return;
      }
    }
    recharges.set(cle, now + recharge * 1000);
    ctx.sendTo(from, "recharge", { espece: e.cle, s: recharge, meute });

    const up = haut(moi.x, moi.y, moi.z, { x: 0, y: 0, z: 0 });
    // La direction visée, ramenée sur l'horizontale locale.
    const loc = versLocal(up, { x: v.dx, y: v.dy, z: v.dz }, { x: 0, y: 0, z: 0 });
    const l = Math.hypot(loc.x, loc.z) || 1;
    const devant = versMonde(up, loc.x / l, loc.z / l, { x: 0, y: 0, z: 0 });

    switch (e.cle) {
      case "bondouille": {
        // 40 % plus haut : la hauteur va comme le carré de la vitesse.
        const k = 15 * Math.sqrt(force);
        ctx.emit("physics:launch", { id: from, x: up.x * k, y: up.y * k, z: up.z * k });
        break;
      }
      case "pelotin":
        for (const j of joueurs()) if (distance(j, moi) < 7 * force) ctx.emit("combat:degats", { id: j.id, montant: -30 * force, par: from, cause: "soin" });
        break;
      case "flaquette":
        eclabousser(from, moi, up, 8 * force);
        break;
      case "galetou": {
        carapaces.set(from, now + CARAPACE_S * force * 1000);
        d.carapace = true;
        break;
      }
      case "clignotte":
        clin(from, moi, up, devant, Math.round(6 * (force > 1 ? 4 / 3 : 1)));
        break;
      case "lucioline":
        break; // l'éclat se voit chez le joueur (client.ts) : le serveur ne fait que la recharge
      case "zephyrin": {
        const k = force;
        ctx.emit("physics:launch", { id: from, x: (devant.x * 17 + up.x * 7) * k, y: (devant.y * 17 + up.y * 7) * k, z: (devant.z * 17 + up.z * 7) * k });
        break;
      }
      case "ronflaon":
        for (const b of betes.values()) {
          const t = T().get(b.id);
          if (!t || distance(t, moi) > 25 * force || b.e.cle === "ronflaon" || b.bulle) continue;
          b.dortJusqua = now + BERCEUSE_S * 1000;
          b.sonneJusqua = 0;
          b.etat = DORT;
          const comp = bestioles.get(b.id);
          if (comp) comp.etat = DORT;
        }
        break;
      case "canigun":
      case "caminigun": {
        const s = salveDe(e.cle, force)!;
        const n = Math.hypot(v.dx, v.dy, v.dz) || 1;
        tirs.push({ par: from, espece: e.cle, s, dir: { x: v.dx / n, y: v.dy / n, z: v.dz / n }, reste: s.balles, prochaine: now + s.chauffe * 1000, impacts: [] });
        ctx.broadcast("salve", { id: from, espece: e.cle, chauffe: s.chauffe, duree: s.balles * s.cadence });
        break;
      }
    }
    gagnerLien(from, e.cle, LIEN_POUVOIR);
    ctx.broadcast("pouvoir", { id: from, espece: e.cle, x: moi.x, y: moi.y, z: moi.z, force, meute });
    ctx.emit("bestioles:pouvoir", { id: from, espece: e.cle });
  });

  // Pendant le Barrage, le client tient la visée à jour.
  ctx.onMessage("visee", dir, (from, v) => {
    const n = Math.hypot(v.dx, v.dy, v.dz);
    if (n < 0.5) return;
    for (const tr of tirs) if (tr.par === from) tr.dir = { x: v.dx / n, y: v.dy / n, z: v.dz / n };
  });

  /** Les salves en cours : chaque balle part de l'épaule du joueur, dans sa visée (un peu écartée). */
  function tirer(now: number) {
    for (let i = tirs.length - 1; i >= 0; i--) {
      const tr = tirs[i]!;
      const moi = T().get(tr.par);
      if (!moi || dresseurs.get(tr.par)?.actif !== tr.espece) {
        tirs.splice(i, 1);
        continue;
      }
      haut(moi.x, moi.y, moi.z, u);
      const ignore = sonGroupe(tr.par);
      while (tr.reste > 0 && now >= tr.prochaine) {
        tr.reste--;
        tr.prochaine += tr.s.cadence * 1000;
        const de = { x: moi.x + u.x * 0.7, y: moi.y + u.y * 0.7, z: moi.z + u.z * 0.7 };
        const d = disperser(tr.dir, tr.s.dispersion, Math.random(), Math.random());
        tr.impacts.push(...balle(tr.par, de, d, tr.s, ignore, tr.espece));
      }
      if (tr.impacts.length) {
        ctx.broadcast("balles", { par: tr.par, espece: tr.espece, pts: tr.impacts.map((x) => Math.round(x * 100) / 100) });
        tr.impacts = [];
      }
      if (tr.reste <= 0) tirs.splice(i, 1);
    }
  }

  /** Les passifs qui touchent au déplacement, et la Douceur du Pelotin. */
  const proche = (a: number, b: number) => Math.abs(a - b) < 0.01;
  function passifs(dt: number, now: number) {
    const moves = ctx.component("move");
    for (const [id, d] of dresseurs.entries()) {
      const base = d.actif ? lignee(d.actif) : "";
      const m = moves?.get(id);
      if (!m) continue;
      // On ne touche qu'aux valeurs normales (une course aérienne, un parachute règlent les leurs).
      const saut = base === "bondouille" ? SAUT_RESSORT : SAUT_NORMAL;
      if ((proche(m.jumpSpeed, SAUT_NORMAL) || proche(m.jumpSpeed, SAUT_RESSORT)) && !proche(m.jumpSpeed, saut)) m.jumpSpeed = saut;
      const course = base === "clignotte" ? COURSE_LEGERE : COURSE_NORMALE;
      if ((proche(m.speed, COURSE_NORMALE) || proche(m.speed, COURSE_LEGERE)) && !proche(m.speed, course)) m.speed = course;
    }
    douceur -= dt;
    if (douceur > 0) return;
    douceur = 2;
    for (const [id, d] of dresseurs.entries()) {
      if (!d.actif || lignee(d.actif) !== "pelotin" || now - (blesse.get(id) ?? 0) < 8000) continue;
      const vie = ctx.component("vie")?.get(id);
      if (vie && vie.pv < vie.max) ctx.emit("combat:degats", { id, montant: -1, cause: "soin" });
    }
  }

  // --- Évolution -----------------------------------------------------------------------------------
  /** Les évolutions annoncées dont la bestiole change de forme à ce moment (ms). */
  const enCours: Array<{ id: string; vers: string; a: number }> = [];
  ctx.onMessage("evoluer", z.object({ espece: z.string().max(32) }), (from, { espece }) => {
    const e = PAR_CLE.get(espece);
    const c = collections.get(from);
    const d = dresseurs.get(from);
    const vers = e?.evolution ? PAR_CLE.get(e.evolution) : undefined;
    const now = Date.now();
    if (!e || !c || !d || !vers || now < (evolue.get(from) ?? 0)) return;
    if (!peutEvoluer(e, niveauDe(from, e.cle), c[e.cle] ?? 0)) return;
    // Elle évolue à côté de son dresseur : si elle n'était pas avec lui, il l'appelle d'abord.
    const appel = d.actif !== e.cle;
    if (appel) {
      d.actif = e.cle;
      sauverChoix(from, e.cle);
    }
    c[e.cle]! -= 1;
    if (c[e.cle]! <= 0) delete c[e.cle];
    c[vers.cle] = (c[vers.cle] ?? 0) + 1;
    sauverCollection(from);
    sauverChoix(from, vers.cle);
    const delai = appel ? 900 : 0;
    evolue.set(from, now + delai + EVOLUTION_S * 1000);
    recharges.delete(`${from}:${vers.cle}`);
    for (let i = tirs.length - 1; i >= 0; i--) if (tirs[i]!.par === from) tirs.splice(i, 1);
    enCours.push({ id: from, vers: vers.cle, a: now + delai });
  });
  ctx.on("tick", () => {
    const now = Date.now();
    for (let i = enCours.length - 1; i >= 0; i--) {
      const ev = enCours[i]!;
      if (now < ev.a) continue;
      enCours.splice(i, 1);
      const d = dresseurs.get(ev.id);
      const vers = PAR_CLE.get(ev.vers);
      if (!d || !vers) continue;
      // L'annonce d'abord (la cinématique), la nouvelle forme un instant après : le client sait
      // que ce changement-là est une évolution, et pas un simple rappel.
      ctx.broadcast("evolution", { id: ev.id, de: vers.de, vers: vers.cle, nom: nomDe(ev.id) });
      ctx.emit("bestioles:evolution", { id: ev.id, de: vers.de!, vers: vers.cle });
      ctx.emit("chat:annonce", { texte: `✨ Le ${PAR_CLE.get(vers.de!)?.nom} de ${nomDe(ev.id)} évolue en ${vers.nom} !` });
      setTimeout(() => {
        try {
          const dd = dresseurs.get(ev.id);
          if (!dd) return;
          dd.actif = ev.vers;
          majDresseur(ev.id);
        } catch (err) {
          ctx.log(`évolution : ${String(err)}`);
        }
      }, 120);
    }
  });

  /**
   * Éclaboussure : tout ce qui bouge à moins de `portee` m s'envole ; les bestioles, elles, sont
   * trempées (plus lentes, plus faciles à prendre).
   */
  function eclabousser(from: string, moi: Vec, up: Vec, portee: number) {
    const bodies = ctx.component("body");
    const pieces = new Set<string>();
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) pieces.add(pid);
    for (const [id, t] of T().entries()) {
      if (id === from || pieces.has(id)) continue;
      const dx = t.x - moi.x;
      const dy = t.y - moi.y;
      const dz = t.z - moi.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > portee || dist < 1e-3) continue;
      const b = betes.get(id);
      if (b) {
        if (!b.bulle) b.trempeJusqua = Date.now() + TREMPEE_S * 1000;
        continue;
      }
      const force = 10 * (1 - dist / (portee + 2));
      const k = force / dist;
      if (ctx.component("player")!.has(id)) {
        if (accompagne(id, "limacon")) continue; // bien campé : la vague ne le bouscule pas
        ctx.emit("physics:launch", { id, x: dx * k + up.x * 7, y: dy * k + up.y * 7, z: dz * k + up.z * 7 });
      } else {
        const corps = bodies?.get(id);
        if (!corps || corps.mass <= 0 || corps.kinematic) continue;
        const m = corps.mass;
        ctx.emit("physics:impulse", { id, x: (dx * k + up.x * 5) * m, y: (dy * k + up.y * 5) * m, z: (dz * k + up.z * 5) * m });
      }
    }
  }

  /**
   * Clin d'œil : jusqu'à 12 m droit devant, par bonds de 2 m qui suivent le relief (une pente ne
   * l'arrête pas), sans traverser un mur ni monter une falaise. On réapparaît posé sur le sol.
   */
  function clin(from: string, moi: Vec, up: Vec, devant: Vec, bonds = 6) {
    const ignore = [from];
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) if (p.owner === from) ignore.push(pid);
    const plus = (a: Vec, d: Vec, k: number) => ({ x: a.x + d.x * k, y: a.y + d.y * k, z: a.z + d.z * k });
    const rayon = (de: Vec, a: Vec) => {
      const q: GameEvents["physics:raycast"] = { from: de, to: a, ignore };
      ctx.emit("physics:raycast", q);
      return q.hit;
    };
    // Le sol sous le joueur, pour mesurer les dénivelés.
    let sol = rayon(plus(moi, up, 0.5), plus(moi, up, -6)) ?? plus(moi, up, -0.5);
    let pose: Vec | undefined;
    for (let k = 1; k <= bonds; k++) {
      const loin = plus(plus(moi, devant, 2 * k), up, 6);
      const g = rayon(loin, plus(loin, up, -26));
      if (!g) break; // le vide (une falaise, la mer profonde) : on s'arrête avant
      const marche = (g.x - sol.x) * up.x + (g.y - sol.y) * up.y + (g.z - sol.z) * up.z;
      if (marche > 3) break; // trop haut : un mur de rocher
      // Un mur, un arbre, une maison entre les deux ? (le relief ne compte pas : on le suit)
      const obstacle = rayon(plus(sol, up, 1.2), plus(g, up, 1.2));
      if (obstacle && obstacle.id !== "") break;
      sol = g;
      pose = g;
    }
    if (!pose) return;
    const t = T().get(from);
    if (t) Object.assign(t, plus(pose, up, 1.1));
  }

  // La Carapace : un cinquième des dégâts seulement. Et les passifs qui protègent.
  ctx.on("combat:degats", (d) => {
    if (!(d.montant > 0) || !dresseurs.has(d.id)) return;
    if (carapaces.has(d.id) && Date.now() < carapaces.get(d.id)!) d.montant *= 0.2;
    blesse.set(d.id, Date.now());
    const a = dresseurs.get(d.id)?.actif;
    const base = a ? lignee(a) : "";
    if (base === "flaquette" && d.cause === "noyade") d.montant = 0;
    else if (base === "zephyrin" && d.cause === "chute") d.montant = 0;
    else if (base === "galetou") d.montant *= 0.9;
    else if (base === "limacon") {
      const t = T().get(d.id);
      if (t && chantier.aLAbri(d.id, t)) d.montant *= ABRI_K;
    }
  });

  // --- Prestige : tout repart de zéro ---------------------------------------------------------------
  ctx.on("progression:relance", () => {
    partie = { especes: [], captures: 0 };
    ctx.store.set("partie", partie);
    for (const prefixe of ["bestiaire:", "choix:", "joueur:", "actif:", "lien:", "equipe:"]) for (const k of ctx.store.keys(prefixe)) ctx.store.delete(k);
    for (const [id] of dresseurs.entries()) {
      collections.set(id, {});
      liens.set(id, {});
      equipes.set(id, []);
      majDresseur(id);
    }
    echanges.clear();
    chantier.raser();
    recharges.clear();
    tirs.length = 0;
    evolue.clear();
    enCours.length = 0;
    // Un troupeau tout neuf.
    for (const id of [...betes.keys()]) retirer(id);
    vols.length = 0;
    prochaine.clear();
    const nuit = estNuit(instantDuCiel());
    for (const e of ESPECES) for (let i = 0; i < e.population; i++) apparaitre(e, joueurs(), nuit);
    ctx.broadcast("relance", {});
  });
}
