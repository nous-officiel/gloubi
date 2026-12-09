/**
 * Maestro Baguette, côté client : son allure. Un vieux chef d'orchestre en queue-de-pie, haut de
 * neuf mètres, qui dirige avec une baguette de pain (assets/maestro.glb, fait avec Meshy).
 * Le fichier n'a pas d'animation : ses gestes sont faits à la main dans gestes.ts, et choisis ici
 * selon ce que fait le boss (le serveur décide, on ne fait qu'habiller) :
 *
 * - il bat la mesure ; il marche quand il se déplace, court quand il fonce ;
 * - « Fortissimo ! » : il brandit la baguette (message `geste` du serveur), puis la tient en lance ;
 * - une salve de notes : il fouette l'air ; un coup reçu : il recule la tête ;
 * - changement de tonalité : les bras au ciel ; au bis, une révérence, et un double sur son dos
 *   (« à deux têtes ») ; vaincu, il tombe à la renverse.
 * Chaque coup reçu teinte son habit de la couleur annoncée par le serveur.
 */
import { Color3, LoadAssetContainerAsync, PBRMaterial, Quaternion, TransformNode, type AssetContainer, type InstantiatedEntries, type Material } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../boss/types.js";
import type {} from "../combat/types.js";
import type {} from "../son/types.js";
import url from "./assets/maestro.glb?url";
import { HAUTEUR_MODELE, REPOS, appliquer, composer, squelette, type Etat, type Squelette } from "./gestes.js";

/** Le serveur bat la mesure toutes les 0,625 s (sa danse). */
const BATTEMENT = 0.625;
/** Au-delà (m/s), il ne marche plus : il fonce. */
const VITESSE_CHARGE = 7;
/** Longueur d'une foulée complète (deux pas), en m du modèle : les pieds ne glissent pas trop. */
const FOULEE = 1.65;
const DUREE_ARMER = 0.8; // comme le serveur
const DUREE_LANCER = 0.75;
const DUREE_REVERENCE = 2.6;
const TONALITES = new Set(["apesanteur", "plafond", "furioso"]);

interface Copie {
  entries: InstantiatedEntries;
  sq: Squelette;
  mats: PBRMaterial[];
}

interface Habit {
  racine: TransformNode;
  /** Les pieds du modèle, à l'échelle du boss : c'est lui qui bascule quand il tombe. */
  pied: TransformNode;
  corps: Copie;
  /** Le double du bis, sur son dos. */
  jumeau?: { noeud: TransformNode; copie: Copie };
  etat: Etat;
  x: number;
  z: number;
  vitesse: number;
  armer: number;
  lancer: number;
  reverence: number;
  pv: number;
  phase: string;
  couche: number;
  eclat: number;
  /** A-t-il déjà fait sa révérence du bis ? */
  salue: boolean;
}

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  let modele: AssetContainer | undefined;
  LoadAssetContainerAsync(url, scene)
    .then((c) => {
      modele = c;
    })
    .catch((err: unknown) => ctx.log("[maestro] modèle illisible :", String(err)));

  function copier(id: string, parent: TransformNode): Copie | undefined {
    if (!modele) return undefined;
    // Matériaux copiés : chaque boss prend sa teinte.
    const entries = modele.instantiateModelsToScene((n) => `maestro-${id}-${n}`, true, { doNotInstantiate: true });
    for (const r of entries.rootNodes) r.parent = parent;
    const noeuds = entries.rootNodes.flatMap((r) => [r, ...r.getDescendants(false)]).filter((n): n is TransformNode => n instanceof TransformNode);
    const sq = squelette(noeuds);
    if (!sq) {
      ctx.log("[maestro] os introuvables dans le modèle");
      entries.dispose();
      return undefined;
    }
    const mats = new Set<Material>();
    for (const r of entries.rootNodes) {
      for (const m of r.getChildMeshes()) {
        m.isPickable = false;
        m.alwaysSelectAsActiveMesh = true; // les gestes sortent de sa boîte englobante
        if (m.material) mats.add(m.material);
      }
    }
    return { entries, sq, mats: [...mats].filter((m): m is PBRMaterial => m instanceof PBRMaterial) };
  }

  function habiller(id: string, haut: number): Habit | undefined {
    const racine = new TransformNode(`maestro-${id}`, scene);
    racine.rotationQuaternion = new Quaternion();
    const pied = new TransformNode(`maestro-${id}-pied`, scene);
    pied.parent = racine;
    pied.position.y = -haut / 2;
    pied.scaling.setAll(haut / HAUTEUR_MODELE);
    const corps = copier(id, pied);
    if (!corps) {
      racine.dispose();
      return undefined;
    }
    return { racine, pied, corps, etat: { ...REPOS }, x: NaN, z: NaN, vitesse: 0, armer: 0, lancer: -1, reverence: -1, pv: NaN, phase: "", couche: 0, eclat: 0, salue: false };
  }

  function jumeau(h: Habit, id: string) {
    if (h.jumeau) return h.jumeau;
    const noeud = new TransformNode(`maestro-${id}-jumeau`, scene);
    noeud.parent = h.pied;
    // Debout sur son dos, tourné vers l'arrière, plus petit : de face comme de dos, on voit deux chefs.
    noeud.position.set(0, 1.12, -0.14);
    noeud.rotation.y = Math.PI;
    noeud.scaling.setAll(0.62);
    const copie = copier(`${id}-bis`, noeud);
    if (!copie) {
      noeud.dispose();
      return undefined;
    }
    return (h.jumeau = { noeud, copie });
  }

  const bosses = ctx.component("boss");
  const vies = ctx.component("vie");
  const habits = new Map<string, Habit>();
  const jeter = (id: string) => {
    const h = habits.get(id);
    if (!h) return;
    for (const c of [h.corps, h.jumeau?.copie]) {
      if (!c) continue;
      for (const m of c.mats) m.dispose();
      c.entries.dispose();
    }
    h.racine.dispose(false, false);
    habits.delete(id);
  };
  bosses.onRemove((_b, id) => jeter(id));

  ctx.onMessage<{ boss: string; n: number }>("notes", ({ boss }) => {
    const h = habits.get(boss);
    if (h) h.lancer = 0;
    // Un arpège (do, mi, sol) en ZzFX : volume, hasard, fréquence, attaque, tenue, chute, forme.
    [1, 1.26, 1.5].forEach((hauteur, k) =>
      setTimeout(() => {
        try {
          ctx.emit("son:jouer", { son: [0.5, 0, 523, 0.01, 0.08, 0.25, 0], sur: boss, hauteur });
        } catch {
          /* le son est un bonus */
        }
      }, k * 110),
    );
  });
  ctx.onMessage<{ boss: string; geste: string }>("geste", ({ boss, geste }) => {
    const h = habits.get(boss);
    if (h && geste === "armer") h.armer = DUREE_ARMER;
  });

  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const teinte = new Color3();
  const blanc = Color3.White();
  let temps = 0;

  /** Rapproche un poids de sa cible, à `vitesse` par seconde (fondu sans à-coup). */
  const vers = (v: number, cible: number, dt: number, vitesse = 6) => v + (cible - v) * Math.min(1, dt * vitesse);

  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    temps += dt;
    for (const [id, b] of bosses.entries()) {
      if (b.espece !== "maestro") continue;
      const p = ctx.pose(id, pose);
      if (!p) continue;
      let h = habits.get(id);
      if (!h) {
        h = habiller(id, b.haut);
        if (!h) continue; // le modèle charge encore
        habits.set(id, h);
      }
      h.racine.position.set(p.x, p.y, p.z);
      h.racine.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw);

      // Sa vitesse au sol, d'après les positions reçues.
      if (dt > 0 && !Number.isNaN(h.x)) {
        const v = Math.hypot(p.x - h.x, p.z - h.z) / dt;
        h.vitesse = vers(h.vitesse, v > 40 ? 0 : v, dt, 8); // > 40 m/s : une téléportation
      }
      h.x = p.x;
      h.z = p.z;

      // Ce qui a changé depuis la dernière image : un coup reçu, une nouvelle phase.
      const vie = vies.get(id);
      if (vie) {
        if (vie.pv < h.pv) {
          h.etat.touche = 1;
          h.eclat = 1;
        }
        h.pv = vie.pv;
      }
      if (b.phase !== h.phase) {
        if (b.phase === "bis" && !h.salue) {
          h.salue = true;
          h.reverence = 0;
        }
        h.phase = b.phase;
      }

      const e = h.etat;
      const vaincu = b.phase === "vaincu";
      const echelle = b.haut / HAUTEUR_MODELE;
      const course = h.vitesse > VITESSE_CHARGE ? 1 : 0;
      e.course = vers(e.course, course, dt, 10);
      e.marche = vers(e.marche, vaincu ? 0 : Math.min(1, h.vitesse / 1.2), dt, 5);
      e.pas += ((h.vitesse / echelle) / FOULEE) * Math.PI * 2 * dt;
      e.mesure += (dt / BATTEMENT) * (TONALITES.has(b.phase) ? 1.5 : 1);
      h.armer -= dt;
      e.armer = vers(e.armer, h.armer > 0 && !vaincu ? 1 : 0, dt, 9);
      e.charge = vers(e.charge, course && !vaincu ? 1 : 0, dt, 9);
      if (h.lancer >= 0) h.lancer = h.lancer + dt / DUREE_LANCER > 1 ? -1 : h.lancer + dt / DUREE_LANCER;
      e.lancer = vaincu || e.charge > 0.5 ? -1 : h.lancer;
      if (h.reverence >= 0) h.reverence = h.reverence + dt / DUREE_REVERENCE > 1 ? -1 : h.reverence + dt / DUREE_REVERENCE;
      e.reverence = h.reverence;
      e.touche = Math.max(0, e.touche - dt * 3.5);
      e.tonalite = vers(e.tonalite, TONALITES.has(b.phase) && e.armer < 0.5 ? 1 : 0, dt, 4);
      e.vaincu = vers(e.vaincu, vaincu ? 1 : 0, dt, 3);
      const geste = composer(e);
      appliquer(h.corps.sq, geste);

      // Vaincu : il tombe à la renverse, les pieds restent où ils sont.
      h.couche = vers(h.couche, vaincu ? 1 : 0, dt, 2.2);
      h.pied.rotation.x = (-Math.PI / 2) * h.couche;
      h.pied.position.y = -b.haut / 2 + 0.3 * echelle * h.couche;

      // Le bis : un double sur son dos, qui dirige à contretemps.
      const bis = b.phase === "bis" || (b.phase === "furioso" && h.jumeau?.noeud.isEnabled() === true);
      if (bis) {
        const j = jumeau(h, id);
        if (j) {
          j.noeud.setEnabled(true);
          appliquer(j.copie.sq, composer({ ...e, mesure: e.mesure + 1, marche: 0, charge: 0, reverence: -1 }));
        }
      } else h.jumeau?.noeud.setEnabled(false);

      // Chaque coup reçu change sa couleur : l'habit prend la teinte annoncée par le serveur, et luit un instant.
      h.eclat = Math.max(0, h.eclat - dt * 6);
      const teint = b.teinte && !vaincu;
      if (teint) teinte.copyFrom(Color3.FromHexString(b.teinte));
      for (const c of [h.corps, h.jumeau?.copie]) {
        if (!c) continue;
        for (const m of c.mats) {
          if (teint) {
            Color3.LerpToRef(blanc, teinte, 0.3, m.albedoColor);
            teinte.scaleToRef(0.04 + 0.18 * h.eclat, m.emissiveColor);
          } else {
            m.albedoColor.copyFrom(blanc);
            m.emissiveColor.set(0.18 * h.eclat, 0.18 * h.eclat, 0.18 * h.eclat);
          }
        }
      }
    }
    for (const id of habits.keys()) if (!bosses.get(id)) jeter(id);
  });
}
