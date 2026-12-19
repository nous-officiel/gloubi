/**
 * Le conducteur des bateaux : ce que physics appelle à chaque pas pour la boule d'un joueur
 * embarqué (événement `physics:conducteur`). Le même code côté serveur et côté client (la
 * prédiction) : seule la façon de trouver l'état du bateau et les commandes change.
 */
import { type PhysicsBody, Vector3 } from "@babylonjs/core";
import { altitude } from "../physics/planete.js";
import { type Flight, onGround } from "../physics/sim.js";
import type { Conduite } from "../physics/types.js";
import { type Commande, dansLEau, naviguer, navigue, type Navigue, type Sorte } from "./regles.js";

export interface Bord {
  sorte: Sorte;
  voile: boolean;
}

export interface Source {
  /** Le bateau de ce joueur, s'il est embarqué. */
  bord(id: string): Bord | undefined;
  /** Ses commandes à ce pas (`entree` : voir `Conduite`) ; undefined = inconnues, il garde son erre. */
  commande(id: string, entree: Conduite["entree"]): { barre: number; gaz: number } | undefined;
  /** Appelé après chaque pas conduit (facultatif) : de quoi afficher l'allure, la vitesse. */
  vu?(id: string, n: Navigue): void;
}

const AVANT = new Vector3(0, 0, 1);
const DESSUS = new Vector3(0, 1, 0);

export function conducteur(source: Source): (c: Conduite) => boolean {
  const avant = new Vector3();
  const dessus = new Vector3();
  const vel = new Vector3();
  const n = navigue();
  const cmd: Commande = { barre: 0, gaz: 0, saut: false, voile: false, pose: false, inerte: false };
  /** Pour chercher le sol sous une coque échouée (la demi-hauteur du corps est calculée une fois). */
  const sols = new WeakMap<PhysicsBody, Flight>();
  return (c) => {
    const bord = source.bord(c.id);
    if (!bord) return false;
    const node = c.body.transformNode;
    const p = node.position;
    const q = node.rotationQuaternion;
    if (!q) return false;
    AVANT.rotateByQuaternionToRef(q, avant);
    DESSUS.rotateByQuaternionToRef(q, dessus);
    c.body.getLinearVelocityToRef(vel);
    const voulu = source.commande(c.id, c.entree);
    cmd.inerte = !voulu;
    cmd.barre = voulu?.barre ?? 0;
    cmd.gaz = voulu?.gaz ?? 0;
    cmd.saut = c.saut;
    cmd.voile = bord.voile;
    cmd.pose = false;
    if (!dansLEau(altitude(p.x, p.y, p.z))) {
      let f = sols.get(c.body);
      if (!f) sols.set(c.body, (f = {}));
      cmd.pose = onGround(c.body, f);
    }
    naviguer(bord.sorte, p, avant, dessus, vel, cmd, c.dt, Date.now(), n);
    c.body.setLinearVelocity(vel.set(n.v.x, n.v.y, n.v.z));
    c.body.setAngularVelocity(vel.set(n.w.x, n.w.y, n.w.z));
    source.vu?.(c.id, n);
    return true;
  };
}
