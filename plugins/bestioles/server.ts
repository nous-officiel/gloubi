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
 *  - Deux objectifs de carte (plugin progression) : remplir le bestiaire, et un nombre de
 *    captures. À la relance (prestige), les collections repartent de zéro.
 */
import type { ServerContext } from "@gloubi/server/context";
import type { GameEvents } from "@gloubi/shared";
import { z } from "zod";
import type {} from "../combat/types.js";
import type {} from "../peeps/types.js";
import type {} from "../physics/types.js";
import type {} from "../progression/types.js";
import { foret, hauteur, LIEUX, MER } from "../ile-sauvage/terrain.js";
import { haut, redresse, surPlanete, versLocal, versMonde, type Vec } from "../physics/planete.js";
import {
  cibleCaptures,
  type Collection,
  DORT,
  ENBULLE,
  type Endroit,
  ESPECES,
  type Espece,
  ESSOUFFLEE,
  estNuit,
  FLANE,
  FUIT,
  PAR_CLE,
  relireCollection,
  versTexte,
} from "./especes.js";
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
  return { h: hauteur(x, z), foret: foret(x, z), lieu, nuit };
};

export default function setup(ctx: ServerContext) {
  const bestioles = ctx.defineComponent("bestiole", { espece: "string", etat: "uint8" });
  const dresseurs = ctx.defineComponent("dresseur", { collection: "string", actif: "string", carapace: "boolean" });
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
      detail: `Capturer au moins une bestiole de chacune des ${ESPECES.length} espèces de l'Île Sauvage (C près d'une bestiole).`,
      cible: ESPECES.length,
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
  /** Anciennes sauvegardes, rangées par pseudo (avant les comptes). */
  const cleAncienne = (nom: string) => `joueur:${nom}`;
  const compteDe = (id: string) => ctx.compte(id) ?? "";
  function majDresseur(id: string) {
    const c = collections.get(id) ?? {};
    const d = dresseurs.get(id);
    if (!d) return;
    d.collection = versTexte(c);
    if (d.actif && !c[d.actif]) d.actif = "";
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
    const actif = ctx.store.get<string>(cleChoix(compte)) ?? "";
    dresseurs.add(id, { collection: versTexte(c), actif: c[actif] ? actif : "", carapace: false });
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
    ctx.store.delete(cleBestiaire(de));
    ctx.store.delete(cleChoix(de));
  });
  ctx.on("player:leave", ({ id }) => {
    collections.delete(id);
    dernierLancer.delete(id);
    for (const e of ESPECES) recharges.delete(`${id}:${e.cle}`);
    carapaces.delete(id);
  });

  ctx.onMessage("choisir", z.object({ espece: z.string().max(32) }), (from, { espece }) => {
    const d = dresseurs.get(from);
    const c = collections.get(from);
    if (!d || !c) return;
    if (espece !== "" && !c[espece]) return;
    d.actif = espece;
    sauverChoix(from, espece);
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
      bestioles.add(id, { espece: e.cle, etat: e.cle === "ronflaon" ? DORT : FLANE });
      const b: Bete = { id, e, cx: x, cz: z, cap: Math.random() * Math.PI * 2, etat: FLANE, minuteur: 1 + Math.random() * 3, dortJusqua: 0, clin: 0 };
      if (e.cle === "ronflaon") b.etat = DORT;
      betes.set(id, b);
      poser(b);
      return true;
    }
    return false;
  }

  function retirer(id: string) {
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
      } else {
        if (b.etat === DORT) b.etat = FLANE;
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
          if (d < b.e.mefiance && proche) {
            // Elle regarde devant elle : approchée par derrière, elle te remarque bien plus tard.
            haut(t.x, t.y, t.z, u);
            versLocal(u, { x: proche.x - t.x, y: proche.y - t.y, z: proche.z - t.z }, local);
            const a = Math.atan2(local.x, local.z) - b.cap;
            const deFace = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.9;
            if (d < b.e.mefiance * (deFace ? 1 : 0.5)) {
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
      if (vitesse > 0) avancer(b, vitesse * dt);
      if (comp.etat !== b.etat) comp.etat = b.etat;
      poser(b);
    }
  });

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
      if (precision === "frole") sursaut(cible, v.impact);
      ctx.broadcast("impact", { x, y, z, par: v.par, precision, id: cible.id });
      return;
    }
    enfermer(cible, v.par, precision, qualite, now);
  }

  /** Une bulle lui frôle le nez : elle détale à l'opposé (sauf si elle dort). */
  function sursaut(b: Bete, de: Vec) {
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
    else {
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
    const pour: Array<{ id: string; nom: string; nouvelle: boolean }> = [];
    for (const id of joueursQui) {
      const c = collections.get(id)!;
      const nouvelle = !c[b.e.cle];
      c[b.e.cle] = (c[b.e.cle] ?? 0) + 1;
      const d = dresseurs.get(id);
      if (d && !d.actif) d.actif = b.e.cle;
      majDresseur(id);
      sauverCollection(id);
      const nom = nomDe(id);
      if (d) sauverChoix(id, d.actif);
      pour.push({ id, nom, nouvelle });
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
  ctx.onMessage("pouvoir", dir, (from, v) => {
    const d = dresseurs.get(from);
    const moi = T().get(from);
    if (!d || !moi || !d.actif) return;
    const e = PAR_CLE.get(d.actif);
    if (!e) return;
    const now = Date.now();
    const cle = `${from}:${e.cle}`;
    if (now < (recharges.get(cle) ?? 0)) return;
    recharges.set(cle, now + e.pouvoir.recharge * 1000);
    ctx.sendTo(from, "recharge", { espece: e.cle, s: e.pouvoir.recharge });

    const up = haut(moi.x, moi.y, moi.z, { x: 0, y: 0, z: 0 });
    // La direction visée, ramenée sur l'horizontale locale.
    const loc = versLocal(up, { x: v.dx, y: v.dy, z: v.dz }, { x: 0, y: 0, z: 0 });
    const l = Math.hypot(loc.x, loc.z) || 1;
    const devant = versMonde(up, loc.x / l, loc.z / l, { x: 0, y: 0, z: 0 });

    switch (e.cle) {
      case "bondouille":
        ctx.emit("physics:launch", { id: from, x: up.x * 15, y: up.y * 15, z: up.z * 15 });
        break;
      case "pelotin":
        for (const j of joueurs()) if (distance(j, moi) < 7) ctx.emit("combat:degats", { id: j.id, montant: -30, par: from, cause: "soin" });
        break;
      case "flaquette":
        eclabousser(from, moi, up);
        break;
      case "galetou": {
        carapaces.set(from, now + CARAPACE_S * 1000);
        d.carapace = true;
        break;
      }
      case "clignotte":
        clin(from, moi, up, devant);
        break;
      case "lucioline":
        break; // l'éclat se voit chez le joueur (client.ts) : le serveur ne fait que la recharge
      case "zephyrin":
        ctx.emit("physics:launch", { id: from, x: devant.x * 17 + up.x * 7, y: devant.y * 17 + up.y * 7, z: devant.z * 17 + up.z * 7 });
        break;
      case "ronflaon":
        for (const b of betes.values()) {
          const t = T().get(b.id);
          if (!t || distance(t, moi) > 25 || b.e.cle === "ronflaon" || b.bulle) continue;
          b.dortJusqua = now + BERCEUSE_S * 1000;
          b.etat = DORT;
          const comp = bestioles.get(b.id);
          if (comp) comp.etat = DORT;
        }
        break;
    }
    ctx.broadcast("pouvoir", { id: from, espece: e.cle, x: moi.x, y: moi.y, z: moi.z });
    ctx.emit("bestioles:pouvoir", { id: from, espece: e.cle });
  });

  /** Éclaboussure : tout ce qui bouge à moins de 8 m s'envole, et les bestioles détalent. */
  function eclabousser(from: string, moi: Vec, up: Vec) {
    const bodies = ctx.component("body");
    const pieces = new Set<string>();
    for (const [pid, p] of ctx.component("peepPart")?.entries() ?? []) pieces.add(pid);
    for (const [id, t] of T().entries()) {
      if (id === from || pieces.has(id)) continue;
      const dx = t.x - moi.x;
      const dy = t.y - moi.y;
      const dz = t.z - moi.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 8 || dist < 1e-3) continue;
      const b = betes.get(id);
      if (b) {
        if (b.etat !== DORT && !b.bulle) {
          b.etat = FUIT;
          b.minuteur = b.e.souffle;
        }
        continue;
      }
      const force = 10 * (1 - dist / 10);
      const k = force / dist;
      if (ctx.component("player")!.has(id)) {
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
  function clin(from: string, moi: Vec, up: Vec, devant: Vec) {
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
    for (let k = 1; k <= 6; k++) {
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

  // La Carapace : un cinquième des dégâts seulement.
  ctx.on("combat:degats", (d) => {
    if (d.montant > 0 && carapaces.has(d.id) && Date.now() < carapaces.get(d.id)!) d.montant *= 0.2;
  });

  // --- Prestige : tout repart de zéro ---------------------------------------------------------------
  ctx.on("progression:relance", () => {
    partie = { especes: [], captures: 0 };
    ctx.store.set("partie", partie);
    for (const prefixe of ["bestiaire:", "choix:", "joueur:", "actif:"]) for (const k of ctx.store.keys(prefixe)) ctx.store.delete(k);
    for (const [id] of dresseurs.entries()) {
      collections.set(id, {});
      majDresseur(id);
    }
    recharges.clear();
    // Un troupeau tout neuf.
    for (const id of [...betes.keys()]) retirer(id);
    vols.length = 0;
    prochaine.clear();
    const nuit = estNuit(instantDuCiel());
    for (const e of ESPECES) for (let i = 0; i < e.population; i++) apparaitre(e, joueurs(), nuit);
    ctx.broadcast("relance", {});
  });
}
