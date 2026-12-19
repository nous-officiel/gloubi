/**
 * Prédiction du joueur local : le client refait la simulation du serveur pour ses
 * propres corps (sa tête, et ce qui y est articulé : le pantin des peeps), à chaque
 * entrée envoyée. Ce qui bouge tout près (caisses, balles, autres joueurs et leurs
 * pantins) est simulé aussi, pour qu'on puisse le pousser ; le reste est là pour qu'on
 * s'y cogne : décor fixe, et ce qui bouge plus loin, posé là où le serveur l'a vu.
 * À chaque état reçu, le cœur nous fait repartir de la vérité du serveur (`motion`
 * donne les vitesses des joueurs) et rejouer les entrées en vol.
 *
 * Sans Havok (WASM qui ne charge pas), rien n'est prédit : l'affichage interpolé suffit.
 */
import {
  EngineStore,
  FreeCamera,
  HavokPlugin,
  type Physics6DoFConstraint,
  PhysicsBody,
  PhysicsMotionType,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
import havokWasm from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import type { ClientContext, GameEvents, Predictor } from "@gloubi/client/context";
import { applyGravity, type BodySpec, brake, type Conducteur, type Conduite, conduit, copyBody, type Flight, gravite, hautDe, isKinematic, jointKey, makeJoint, makeShape, type Maillage, pilot, poserSol, raycast, sameBody, SANS_PESANTEUR, type Sols, SUB_STEPS, type Terrain } from "./sim.js";
import "./types.js";

/** Ce que devient un corps dans la simulation locale. */
type Kind =
  | "self" // un corps du joueur local : simulé comme sur le serveur
  | "near" // ce qui bouge tout près (caisse, balle, autre joueur et son pantin) : simulé aussi, pour qu'on puisse le pousser
  | "static" // décor immobile
  | "proxy"; // le reste de ce qui bouge : posé là où le serveur l'a mis

/** Un groupe (objet, pantin) devient « near » à moins de NEAR_IN m de notre tête, redevient « proxy » au-delà de NEAR_OUT. */
const NEAR_IN = 4;
const NEAR_OUT = 6;
/**
 * Bulle de simulation : le décor et les proxies n'entrent dans le monde simulé qu'à moins de
 * BULLE_IN m de notre tête (bord du corps compris), et en sortent au-delà de BULLE_OUT. La
 * prédiction rejoue plusieurs pas à chaque état reçu : avec les ~2 000 corps du monde dans
 * Havok, c'était le premier coût d'une image chez un joueur. Les rayons (caméra, visée) passent
 * aussi par un second monde, jamais simulé, qui garde tout le décor.
 */
const BULLE_IN = 40;
const BULLE_OUT = 55;

interface Local extends Flight {
  node: TransformNode;
  body: PhysicsBody;
  spec: BodySpec;
  kind: Kind;
  /** Dernière position serveur appliquée (décor et proxies). */
  at: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number };
  /** Facteur de pesanteur appliqué (voir `body.gravity`). */
  gravity?: number;
  /** Objet proche : position serveur au recalage précédent, pour estimer sa vitesse. */
  seen?: { x: number; y: number; z: number; time: number };
}

/** Ce qui arrive avant que Havok soit chargé : gardé pour plus tard. */
interface Early {
  sols: Map<string, { terrain: Terrain } | { maillage: Maillage }>;
  sol?: (s: { terrain: Terrain } | { maillage: Maillage }) => void;
  raycast?: (q: GameEvents["physics:raycast"]) => void;
  /** Les véhicules des autres plugins (voir `physics:conducteur`). */
  conducteurs: Conducteur[];
}

export default function setup(ctx: ClientContext) {
  const early: Early = { sols: new Map(), conducteurs: [] };
  const sol = (s: { terrain: Terrain } | { maillage: Maillage }) => (early.sol ? early.sol(s) : void early.sols.set("terrain" in s ? s.terrain.id : s.maillage.id, s));
  ctx.on("physics:terrain", (terrain) => sol({ terrain }));
  ctx.on("physics:maillage", (maillage) => sol({ maillage }));
  ctx.on("physics:raycast", (q) => early.raycast?.(q));
  ctx.on("physics:conducteur", ({ conduire }) => void early.conducteurs.push(conduire));
  // Chargé en arrière-plan : le jeu s'affiche sans attendre les 2 Mo de Havok.
  HavokPhysics({ locateFile: () => havokWasm })
    .then((havok) => start(ctx, havok, early))
    .catch((err) => console.warn("[physics] Havok indisponible ici : pas de prédiction", err));
}

function start(ctx: ClientContext, havok: unknown, early: Early) {
  // Une scène à part, jamais affichée : seulement pour Havok. On rend ensuite la main à la
  // scène du jeu comme « scène courante » de Babylon, pour ne rien créer ici par mégarde.
  const scene = new Scene(ctx.engine);
  EngineStore._LastCreatedScene = ctx.scene;
  new FreeCamera("physics-unused", Vector3.Zero(), scene);
  const plugin = new HavokPlugin(false, havok);
  scene.enablePhysics(SANS_PESANTEUR.clone(), plugin); // pesanteur : `gravite` (sim.ts), comme le serveur
  const physics = scene.getPhysicsEngine()!;
  // Le monde des rayons : tout le décor et ce qui bouge loin, posés là où le serveur les voit.
  // Jamais simulé ; un pas minuscule, avant un rayon, seulement si quelque chose y a bougé
  // (Havok ne met à jour ses boîtes de recherche qu'à un pas).
  const sceneR = new Scene(ctx.engine);
  EngineStore._LastCreatedScene = ctx.scene;
  new FreeCamera("physics-rayons-unused", Vector3.Zero(), sceneR);
  const pluginR = new HavokPlugin(false, havok);
  sceneR.enablePhysics(SANS_PESANTEUR.clone(), pluginR);
  const physicsR = sceneR.getPhysicsEngine()!;
  let rayonsAJour = false;

  const bodies = ctx.component("body");
  const joints = ctx.component("joint");
  const transforms = ctx.component("transform");
  const motions = ctx.component("motion");
  const moves = ctx.component("move");
  const self = ctx.selfId;

  const locals = new Map<string, Local>();

  const sols: Sols = new Map();
  const solsR: Sols = new Map();
  early.sol = (s) => {
    poserSol(scene, sols, s);
    poserSol(sceneR, solsR, s);
    rayonsAJour = false;
  };
  for (const s of early.sols.values()) early.sol(s);
  early.sols.clear();
  const idDe = (corps: Map<string, { body: PhysicsBody }>) => (body: PhysicsBody) => {
    for (const [id, l] of corps) if (l.body === body) return id;
    return "";
  };
  early.raycast = (q) => {
    if (!rayonsAJour) {
      (physicsR as unknown as { _step(dt: number): void })._step(1e-4);
      rayonsAJour = true;
    }
    // Les deux mondes, et le point touché le plus proche : nos corps et ce qui est près sont
    // simulés (monde prédit), le décor lointain n'est que dans le monde des rayons.
    raycast(physicsR as never, idDe(rayons), q);
    const loin = q.hit;
    raycast(physics as never, idDe(locals), q);
    if (loin && (!q.hit || loin.distance < q.hit.distance)) q.hit = loin;
  };
  const constraints = new Map<string, { constraint: Physics6DoFConstraint; self: PhysicsBody; to: PhysicsBody; key: string }>();

  /**
   * Groupes articulés : chaque corps -> son « ancre » (le joueur du groupe s'il y en a un,
   * sinon le plus petit id). Un corps sans articulation est son propre groupe.
   */
  function anchors(): Map<string, string> {
    const parent = new Map<string, string>();
    const find = (x: string): string => {
      let r = x;
      while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
      parent.set(x, r);
      return r;
    };
    const players = ctx.component("player");
    for (const [a, j] of joints.entries()) {
      const [ra, rb] = [find(a), find(j.to)];
      if (ra === rb) continue;
      // La racine d'un groupe est son joueur, ou le plus petit id.
      const keep = players.get(ra) ? ra : players.get(rb) ? rb : ra < rb ? ra : rb;
      parent.set(keep === ra ? rb : ra, keep);
      parent.set(keep, keep);
    }
    const out = new Map<string, string>();
    for (const [id] of bodies.entries()) out.set(id, find(id));
    return out;
  }

  function destroy(id: string) {
    const l = locals.get(id);
    if (!l) return;
    for (const [jid, c] of constraints) {
      if (c.self === l.body || c.to === l.body) {
        c.constraint.dispose();
        constraints.delete(jid);
      }
    }
    l.body.shape?.dispose();
    l.body.dispose();
    l.node.dispose();
    locals.delete(id);
  }

  /** Monde des rayons : un corps fixe par corps du décor ou proxy, quelle que soit la distance. */
  const rayons = new Map<string, { node: TransformNode; body: PhysicsBody; spec: BodySpec; at: Local["at"] }>();
  const detruireRayon = (id: string) => {
    const r = rayons.get(id);
    if (!r) return;
    r.body.shape?.dispose();
    r.body.dispose();
    r.node.dispose();
    rayons.delete(id);
    rayonsAJour = false;
  };

  const place = (l: { node: TransformNode; body: PhysicsBody }, t: Local["at"]) => {
    l.node.position.set(t.x, t.y, t.z);
    // Les composantes arrivent arrondies (transform quantifié) : un quaternion pas tout à fait
    // unitaire fausse Havok (le corps dérivait de 50 cm en quelques pas). On le renormalise.
    l.node.rotationQuaternion!.set(t.qx, t.qy, t.qz, t.qw).normalize();
    l.node.computeWorldMatrix(true);
    l.body.disablePreStep = false; // le temps de téléporter le corps là où est le nœud
    (l.body.transformNode.getScene() === sceneR ? pluginR : plugin).setPhysicsBodyTransformation(l.body, l.node);
    l.body.disablePreStep = true;
  };
  const changed = (a: Local["at"], t: Local["at"]) =>
    a.x !== t.x || a.y !== t.y || a.z !== t.z || a.qx !== t.qx || a.qy !== t.qy || a.qz !== t.qz || a.qw !== t.qw;

  let predicted: string[] = [];
  /** Corps simulés de chaque groupe articulé (par ancre), pour que tout un pantin saute d'un bloc. */
  let groups = new Map<string, PhysicsBody[]>();
  /** Ancres des groupes simulés près de nous (hystérésis entre NEAR_IN et NEAR_OUT). */
  let nearAnchors = new Set<string>();
  let groupAnchor = new Map<string, string>();

  /** Met la simulation locale au niveau des composants : corps créés, changés, déplacés. */
  // Les groupes articulés ne changent que quand des corps ou des articulations vont et viennent :
  // on ne les recalcule qu'alors (et une fois par seconde, au cas où une articulation change de cible).
  let groupes: { anchorOf: Map<string, string>; ancres: string[] } | undefined;
  let groupesAge = 0;
  const perimes = () => void (groupes = undefined);
  bodies.onAdd(perimes);
  bodies.onRemove(perimes);
  joints.onAdd(perimes);
  joints.onRemove(perimes);

  function sync() {
    const now = performance.now();
    if (!groupes || now - groupesAge > 1000) {
      const a = anchors();
      groupes = { anchorOf: a, ancres: [...new Set(a.values())] };
      groupesAge = now;
    }
    const anchorOf = groupes.anchorOf;
    const mine = bodies.get(self) ? anchorOf.get(self) : undefined;
    // Groupes proches de notre tête : simulés en entier (pantins compris), pour qu'on puisse les pousser.
    const head = locals.get(self)?.node.position ?? transforms.get(self);
    const near = new Set<string>();
    for (const anchor of groupes.ancres) {
      const t = transforms.get(anchor);
      if (!head || !t || anchor === mine) continue;
      if (Math.hypot(t.x - head.x, t.y - head.y, t.z - head.z) < (nearAnchors.has(anchor) ? NEAR_OUT : NEAR_IN)) near.add(anchor);
    }
    nearAnchors = near;
    groupAnchor = anchorOf;

    for (const id of locals.keys()) if (!bodies.get(id) || !transforms.get(id)) destroy(id);
    for (const id of rayons.keys()) if (!bodies.get(id) || !transforms.get(id)) detruireRayon(id);
    for (const [id, b] of bodies.entries()) {
      const t = transforms.get(id);
      if (!t) continue;
      const anchor = anchorOf.get(id)!;
      const kind: Kind =
        b.mass <= 0 ? (isKinematic(b) ? "proxy" : "static") : anchor === mine ? "self" : near.has(anchor) ? "near" : "proxy";
      const fixe = kind === "static" || kind === "proxy";

      // Monde des rayons : tout ce qui n'est pas simulé ici, où qu'il soit.
      const r = rayons.get(id);
      if (!fixe) {
        if (r) detruireRayon(id);
      } else if (r && sameBody(r.spec, b)) {
        if (changed(r.at, t)) {
          Object.assign(r.at, { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw });
          place(r, r.at);
          rayonsAJour = false;
        }
      } else {
        detruireRayon(id);
        const node = new TransformNode(`rayon-${id}`, sceneR);
        node.position.set(t.x, t.y, t.z);
        node.rotationQuaternion = new Quaternion(t.qx, t.qy, t.qz, t.qw).normalize();
        const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, sceneR);
        body.shape = makeShape(b, sceneR);
        body.disablePreStep = true;
        body.disableSync = true;
        rayons.set(id, { node, body, spec: copyBody(b), at: { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw } });
        rayonsAJour = false;
      }

      // Monde simulé : nos corps, ce qui est près, et le décor dans la bulle.
      if (fixe) {
        const rayon = Math.hypot(b.sx, b.sy, b.sz) / 2;
        const d = head ? Math.hypot(t.x - head.x, t.y - head.y, t.z - head.z) - rayon : 0;
        if (d > (locals.has(id) ? BULLE_OUT : BULLE_IN)) {
          if (locals.has(id)) destroy(id);
          continue;
        }
      }
      const existing = locals.get(id);
      // Comparer champ à champ : fabriquer un texte par corps (~2 000) à chaque image coûtait cher.
      if (existing && existing.kind === kind && sameBody(existing.spec, b)) {
        if (kind === "self" || kind === "near") applyGravity(existing, b.gravity);
        // Décor et proxies suivent le serveur (nos corps et ce qui est proche sont simulés).
        if ((kind === "static" || kind === "proxy") && changed(existing.at, t)) {
          Object.assign(existing.at, { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw });
          place(existing, existing.at);
        }
        continue;
      }
      destroy(id);
      const node = new TransformNode(`physics-${id}`, scene);
      node.position.set(t.x, t.y, t.z);
      node.rotationQuaternion = new Quaternion(t.qx, t.qy, t.qz, t.qw).normalize();
      const dynamic = kind === "self" || kind === "near";
      const motion = dynamic ? PhysicsMotionType.DYNAMIC : kind === "static" ? PhysicsMotionType.STATIC : PhysicsMotionType.ANIMATED;
      const body = new PhysicsBody(node, motion, false, scene);
      body.shape = makeShape(b, scene);
      if (dynamic) body.setMassProperties({ mass: b.mass, ...(b.lockRotation ? { inertia: Vector3.Zero() } : {}) });
      body.disablePreStep = true;
      // Décor et proxies : c'est nous qui les posons (place). Babylon relisait leur position dans
      // Havok après chaque sous-pas, pour les ~2 000 corps du monde, à chaque pas prédit et à
      // chaque pas rejoué : le premier coût de la prédiction (voir la trace de perf).
      body.disableSync = !dynamic;
      const local: Local = { node, body, spec: copyBody(b), kind, at: { x: t.x, y: t.y, z: t.z, qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw } };
      if (dynamic) applyGravity(local, b.gravity);
      locals.set(id, local);
    }

    // Articulations, entre corps simulés ici (les nôtres et ceux des pantins proches).
    const simulated = (l: Local | undefined) => l?.kind === "self" || l?.kind === "near";
    for (const [id, c] of constraints) {
      const j = joints.get(id);
      if (!j || jointKey(j) !== c.key || locals.get(id)?.body !== c.self || locals.get(j.to)?.body !== c.to || !simulated(locals.get(id))) {
        c.constraint.dispose();
        constraints.delete(id);
      }
    }
    for (const [id, j] of joints.entries()) {
      const a = locals.get(id);
      const b = locals.get(j.to);
      if (constraints.has(id) || !simulated(a) || !simulated(b) || id === j.to) continue;
      constraints.set(id, { constraint: makeJoint(scene, a!, b!, j), self: a!.body, to: b!.body, key: jointKey(j) });
    }
    groups = new Map();
    for (const [id, l] of locals) {
      if (l.kind !== "self" && l.kind !== "near") continue;
      const a = groupAnchor.get(id) ?? id;
      const g = groups.get(a) ?? [];
      g.push(l.body);
      groups.set(a, g);
    }

    // Prédire seulement quand tout notre groupe existe localement.
    const ids = [...anchorOf].filter(([id, anchor]) => anchor === mine && locals.get(id)?.kind === "self").map(([id]) => id);
    ids.sort((a, b) => (a === self ? -1 : b === self ? 1 : a < b ? -1 : 1));
    if (ids.join("|") !== predicted.join("|")) predicted = ids.includes(self) ? ids : [];
  }

  /** État du saut tel que le serveur l'a laissé (sans `motion` : comme au sol). */
  const restoreJump = (l: Local, m: { air: number; lift: number; wantJump: number } | undefined) => {
    l.air = m?.air ?? 0;
    l.lift = m?.lift ?? 0;
    l.wantJump = m?.wantJump ?? 0;
  };
  const vel = new Vector3();
  const up = new Vector3();
  const conduite = { id: "", dt: 0, saut: false } as Conduite;
  const predictor: Predictor = {
    entities: () => predicted,
    adopt() {
      // Objets proches : là où le serveur les a mis, avec la vitesse vue entre deux recalages.
      const now = performance.now();
      for (const [id, l] of locals) {
        if (l.kind !== "near") continue;
        const t = transforms.get(id);
        if (!t) continue;
        place(l, t);
        const m = motions.get(id);
        if (m) {
          // Un autre joueur (ou son pantin) : le serveur nous donne ses vitesses exactes.
          l.body.setLinearVelocity(vel.set(m.vx, m.vy, m.vz));
          l.body.setAngularVelocity(vel.set(m.wx, m.wy, m.wz));
          l.flying = m.fly >= 0 ? m.fly : undefined;
          l.flyVel = { x: m.fvx, y: m.fvy ?? 0, z: m.fvz };
          restoreJump(l, m);
        } else {
          const dt = l.seen ? (now - l.seen.time) / 1000 : 0;
          if (l.seen && dt > 0.01 && dt < 0.25) vel.set((t.x - l.seen.x) / dt, (t.y - l.seen.y) / dt, (t.z - l.seen.z) / dt);
          else vel.setAll(0);
          l.body.setLinearVelocity(vel);
          l.body.setAngularVelocity(vel.setAll(0));
        }
        l.seen = { x: t.x, y: t.y, z: t.z, time: now };
      }
      for (const id of predicted) {
        const l = locals.get(id);
        const t = transforms.get(id);
        if (!l || !t) continue;
        place(l, t);
        const m = motions.get(id);
        l.body.setLinearVelocity(vel.set(m?.vx ?? 0, m?.vy ?? 0, m?.vz ?? 0));
        l.body.setAngularVelocity(vel.set(m?.wx ?? 0, m?.wy ?? 0, m?.wz ?? 0));
        l.flying = m && m.fly >= 0 ? m.fly : undefined;
        l.flyVel = { x: m?.fvx ?? 0, y: m?.fvy ?? 0, z: m?.fvz ?? 0 };
        restoreJump(l, m);
      }
    },
    step(input, { dt }) {
      const head = locals.get(self);
      const m = moves.get(self);
      const want = input.move;
      conduite.dt = dt;
      let conduitSoi = false;
      if (head?.kind === "self" && m && want && early.conducteurs.length > 0) {
        conduite.id = self;
        conduite.body = head.body;
        conduite.saut = want.jump;
        conduite.entree = input as unknown as Readonly<Record<string, unknown>>;
        conduitSoi = conduit(early.conducteurs, conduite, head);
      }
      if (head?.kind === "self" && m && want && !conduitSoi) {
        // Comme le serveur (plugin movement) : jamais plus vite que la vitesse prévue.
        const len = Math.hypot(want.x, want.y ?? 0, want.z);
        const k = len > 1 ? 1 / len : 1;
        pilot(head.body, { x: want.x * k, y: (want.y ?? 0) * k, z: want.z * k, speed: m.speed, jumpSpeed: m.jumpSpeed, fall: m.fall }, want.jump, head, dt, vel, groups.get(groupAnchor.get(self) ?? self));
        // Parachute : le pantin descend doucement aussi (comme sur le serveur).
        if (m.fall > 0) {
          for (const id of predicted) {
            const l = locals.get(id);
            if (id === self || !l) continue;
            l.body.getLinearVelocityToRef(vel);
            brake(vel, m.fall, dt, hautDe(l.body, up));
            l.body.setLinearVelocity(vel);
          }
        }
      }
      // Les autres joueurs proches : pilotés par leur dernière intention connue (`move`, synchronisé).
      for (const [id, l] of locals) {
        if (l.kind !== "near") continue;
        const om = moves.get(id);
        if (!om) continue;
        if (early.conducteurs.length > 0) {
          conduite.id = id;
          conduite.body = l.body;
          conduite.saut = false;
          conduite.entree = undefined;
          if (conduit(early.conducteurs, conduite, l)) continue;
        }
        if (ctx.component("player").get(id)) pilot(l.body, om, false, l, dt, vel, groups.get(groupAnchor.get(id) ?? id));
      }
      for (let i = 0; i < SUB_STEPS; i++) {
        for (const l of locals.values()) if (l.kind === "self" || l.kind === "near") gravite(l, dt / SUB_STEPS);
        physics._step(dt / SUB_STEPS);
      }
    },
    read(id, out) {
      const l = locals.get(id);
      if (!l) return;
      const p = l.node.position;
      const q = l.node.rotationQuaternion!;
      out.x = p.x;
      out.y = p.y;
      out.z = p.z;
      out.qx = q.x;
      out.qy = q.y;
      out.qz = q.z;
      out.qw = q.w;
    },
  };

  sync();
  ctx.onFrame(() => sync());
  ctx.predict(predictor);
}
