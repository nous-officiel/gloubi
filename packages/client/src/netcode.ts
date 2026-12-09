/**
 * Réseau côté client : entrées, interpolation, prédiction. Aucune règle de jeu.
 *
 * - Entrées : les plugins écrivent dans `ctx.input(nom)` ; on en envoie une par pas
 *   fixe du serveur (30 par seconde), numérotée.
 * - Interpolation : chaque `transform` reçu est affiché ~80 ms dans le passé, entre
 *   deux états serveur (mouvement régulier, sans saccade ni retard qui s'accumule).
 * - Prédiction : un plugin (la physique) simule localement les entités du joueur à
 *   chaque entrée envoyée ; à chaque patch, on repart de l'état serveur qui a pris en
 *   compte les entrées accusées et on rejoue celles en vol. Les écarts sont absorbés en
 *   douceur. Le tout est le `Predict` / `SimReconciler` de @colyseus/sdk.
 */
import type { InputHandle, Room } from "@colyseus/sdk";
import { Predict, type SimReconciler } from "@colyseus/sdk/predict";
import { describeError, inputKey, type PluginHost } from "@gloubi/shared";
import type { InputFrame, Pose, Predictor } from "./context.js";

/** Retard d'affichage des entités non prédites (ms) : un peu plus de deux pas serveur. */
export const INTERP_DELAY_MS = 80;
/** Saut de position au-delà duquel c'est une téléportation : affichée telle quelle, pas glissée (m). */
const SNAP = 4;
/** Temps pour absorber une erreur de prédiction (ms). */
const CORRECTION_MS = 90;
/** Au plus tant d'entrées envoyées d'un coup après un à-coup (onglet en arrière-plan…). */
const MAX_CATCHUP = 5;

const POSE_FIELDS = ["x", "y", "z", "qx", "qy", "qz", "qw"] as const;
type Values = Record<string, number | boolean>;

interface InputField {
  input: string;
  field: string;
  key: string;
  bool: boolean;
}

interface Slot {
  plugin: string;
  predictor: Predictor;
  /** Entités prédites (la liste qui a servi à créer `sim`). */
  ids: string[];
  index: Map<string, number>;
  key: string;
  sim?: SimReconciler;
}

const newPose = (): Pose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });

function normalize(p: Pose): Pose {
  const n = Math.hypot(p.qx, p.qy, p.qz, p.qw);
  if (n > 1e-6) {
    p.qx /= n;
    p.qy /= n;
    p.qz /= n;
    p.qw /= n;
  } else {
    p.qx = p.qy = p.qz = 0;
    p.qw = 1;
  }
  return p;
}

export class Netcode {
  readonly predict: Predict<any>;
  private readonly handle: InputHandle | undefined;
  private readonly fields: InputField[] = [];
  /** Valeurs préparées par les plugins pour la prochaine entrée, par nom d'entrée. */
  private readonly staged = new Map<string, Values>();
  private readonly slots = new Set<Slot>();
  private acc = 0;
  private last = 0;

  constructor(
    private readonly room: Room,
    private readonly state: Record<string, Map<string, unknown> | undefined>,
    private readonly host: PluginHost,
  ) {
    this.predict = Predict.get(room as Room<any>, { mode: "lerp", delay: INTERP_DELAY_MS, name: "gloubi" });
    try {
      this.handle = room.input({ mode: "reliable" });
    } catch {
      this.handle = undefined; // aucun plugin serveur ne déclare d'entrée
    }
    const meta = this.handle && (this.handle.data.constructor as unknown as Record<symbol, Record<string, { name: string; type: string }>>)[Symbol.metadata];
    for (const { name, type } of Object.values(meta ?? {})) {
      const cut = name.indexOf("_");
      if (cut < 0) continue;
      const f = { input: name.slice(0, cut), field: name.slice(cut + 1), key: name, bool: type === "boolean" };
      this.fields.push(f);
      let v = this.staged.get(f.input);
      if (!v) this.staged.set(f.input, (v = {}));
      v[f.field] = f.bool ? false : 0;
    }
    // La collection `transform` n'existe pas forcément encore à l'arrivée (elle vient avec le
    // premier état) : attachAll s'y accroche par son nom, et `transforms` la relit à chaque fois.
    const lerp = { mode: "lerp" as const, delay: INTERP_DELAY_MS, snap: SNAP };
    this.predict.attachAll("transform" as never, Object.fromEntries(POSE_FIELDS.map((f) => [f, lerp])) as never);
  }

  private get transforms(): Map<string, Record<string, number>> | undefined {
    return this.state.transform as Map<string, Record<string, number>> | undefined;
  }

  /** Les valeurs à envoyer pour l'entrée `name` (objet vivant, à modifier). */
  stage(name: string): Values {
    let v = this.staged.get(name);
    if (!v) this.staged.set(name, (v = {})); // entrée inconnue du serveur : ignorée à l'envoi
    return v;
  }

  register(plugin: string, predictor: Predictor): () => void {
    const slot: Slot = { plugin, predictor, ids: [], index: new Map(), key: "" };
    this.slots.add(slot);
    return () => {
      slot.sim?.dispose();
      this.slots.delete(slot);
    };
  }

  /** Appelle une méthode du prédicteur ; s'il plante, son plugin est éteint (comme partout ailleurs). */
  private call<T>(slot: Slot, what: string, fn: () => T): T | undefined {
    if (!this.host.isActive(slot.plugin)) return undefined;
    try {
      return fn();
    } catch (err) {
      this.host.disable(slot.plugin, `predict.${what} a planté : ${describeError(err)}`);
      return undefined;
    }
  }

  /** (Re)crée la prédiction d'un prédicteur quand ses entités changent. */
  private refresh(slot: Slot) {
    if (!this.host.isActive(slot.plugin)) {
      slot.sim?.dispose();
      this.slots.delete(slot);
      return;
    }
    const ids = this.call(slot, "entities", () => [...slot.predictor.entities()]) ?? [];
    const key = ids.join("|");
    if (key === slot.key) return;
    slot.sim?.dispose();
    slot.sim = undefined;
    slot.ids = ids;
    slot.key = key;
    slot.index = new Map(ids.map((id, i) => [id, i]));
    if (ids.length === 0 || !this.handle) return;

    const frame = Object.fromEntries([...this.staged.keys()].map((n) => [n, {} as Values])) as Record<string, Values>;
    const pose: Record<string, number> = {};
    const tmp = newPose();
    /** Quaternion précédent de chaque entité : q et -q sont la même rotation, on garde le même signe. */
    const prevQ = ids.map(() => [0, 0, 0, 1]);
    slot.sim = this.predict.sim({
      input: this.handle,
      world: {},
      step: (ctx, _world, cmd) => {
        const c = cmd as Record<string, number | boolean>;
        for (const f of this.fields) frame[f.input]![f.field] = c[f.key] ?? (f.bool ? false : 0);
        this.call(slot, "step", () => slot.predictor.step(frame as unknown as InputFrame, { dt: ctx.dt, tick: ctx.tick, isReplay: ctx.isReplay }));
      },
      adopt: () => void this.call(slot, "adopt", () => slot.predictor.adopt()),
      pose: () => {
        ids.forEach((id, i) => {
          this.call(slot, "read", () => slot.predictor.read(id, tmp));
          const q = prevQ[i]!;
          const sign = tmp.qx * q[0]! + tmp.qy * q[1]! + tmp.qz * q[2]! + tmp.qw * q[3]! < 0 ? -1 : 1;
          tmp.qx *= sign;
          tmp.qy *= sign;
          tmp.qz *= sign;
          tmp.qw *= sign;
          q[0] = tmp.qx;
          q[1] = tmp.qy;
          q[2] = tmp.qz;
          q[3] = tmp.qw;
          for (const f of POSE_FIELDS) pose[`${i}.${f}`] = tmp[f];
        });
        return pose;
      },
      smoothMs: CORRECTION_MS,
      snap: SNAP,
    });
  }

  /** Une fois par image, AVANT les onFrame des plugins : recalage, envoi des entrées dues, prédiction. */
  frame(now: number): void {
    for (const slot of [...this.slots]) this.refresh(slot);
    let due = this.predict.tick(now);
    if (!this.handle) return;
    const stepMs = this.handle.stepMs ?? 1000 / 30;
    const predicting = [...this.slots].some((s) => s.sim);
    if (!predicting) {
      // Sans prédiction, Predict ne cadence rien : notre propre horloge, un envoi par pas.
      this.acc = Math.min(this.acc + (this.last ? now - this.last : 0), stepMs * MAX_CATCHUP);
      due = Math.floor(this.acc / stepMs);
      this.acc -= due * stepMs;
    }
    this.last = now;
    for (let i = 0; i < Math.min(due, MAX_CATCHUP); i++) {
      const data = this.handle.data as Record<string, number | boolean>;
      for (const f of this.fields) {
        const v = this.staged.get(f.input)![f.field];
        data[f.key] = f.bool ? v === true : typeof v === "number" && Number.isFinite(v) ? v : 0;
      }
      this.handle.send();
      // Un booléen vaut pour un seul pas.
      for (const f of this.fields) if (f.bool) this.staged.get(f.input)![f.field] = false;
    }
  }

  /** Où afficher l'entité maintenant : prédite si un plugin la prédit, sinon interpolée. */
  pose(entity: string, out: Pose = newPose()): Pose | undefined {
    for (const slot of this.slots) {
      const i = slot.index.get(entity);
      if (i === undefined || !slot.sim) continue;
      const p = slot.sim.pose() as Record<string, number>;
      if (!Number.isFinite(p[`${i}.x`])) break; // pas encore de pas simulé
      for (const f of POSE_FIELDS) out[f] = p[`${i}.${f}`]!;
      return normalize(out);
    }
    const t = this.transforms?.get(entity);
    if (!t) return undefined;
    this.predict.read(t as never, POSE_FIELDS as never, out as never);
    return normalize(out);
  }

  /** Aller-retour réseau mesuré (ms), 0 tant qu'inconnu. */
  rtt(): number {
    const rtt = (this.room as unknown as { clock?: { rtt?: () => number } }).clock?.rtt?.();
    return typeof rtt === "number" && Number.isFinite(rtt) ? rtt : 0;
  }

  /** Pour déboguer (console : `gloubi.net.stats()`) : dernière correction et dérive de chaque prédiction. */
  stats() {
    return {
      rtt: this.rtt(),
      pending: this.handle?.pendingCount ?? 0,
      predictions: [...this.slots].map((s) => ({
        plugin: s.plugin,
        entities: s.ids.length,
        lastCorrection: s.sim?.lastCorrectionMag ?? 0,
        /** Plus grande correction de POSITION au dernier recalage (m), et celle de la première entité. */
        position: Math.max(0, ...Object.entries(s.sim?.lastCorrection ?? {}).filter(([k]) => /\.[xyz]$/.test(k)).map(([, v]) => Math.abs(v))),
        first: Math.max(0, ...["0.x", "0.y", "0.z"].map((k) => Math.abs(s.sim?.lastCorrection[k] ?? 0))),
        drift: s.sim?.drift ? { ...s.sim.drift } : undefined,
      })),
    };
  }

  get predicting(): boolean {
    return [...this.slots].some((s) => s.sim);
  }
}
