/**
 * Le son. Les autres plugins (côté client) jouent un son par un événement :
 *
 *   ctx.emit("son:jouer", { son: "saut" });                    // un son prêt à l'emploi (voir SONS)
 *   ctx.emit("son:jouer", { son: "choc", sur: entityId });     // vient d'une entité : spatialisé
 *   ctx.emit("son:jouer", { son: [1, .05, 400, , .1, .2] });  // tes paramètres ZzFX
 *   ctx.emit("son:jouer", { son: url });                       // un fichier : import url from "./assets/x.ogg?url"
 *
 * Les sons prêts à l'emploi sont de vrais enregistrements (assets/, Kenney et OpenGameArt, CC0),
 * filtrés et mis au même volume (voir assets/CREDITS.md). Préfère-les : ils vont ensemble. ZzFX (synthèse, aucun fichier) reste là pour les notes
 * de musique et les essais ; il se règle à l'oreille sur https://killedbyapixel.github.io/ZzFX/.
 * Tout passe par un filtre doux et un compresseur : rien ne doit faire mal aux oreilles, même
 * quand dix sons partent en même temps. Un même son ne se superpose pas plus de 4 fois.
 * Un son déclenché côté serveur : le server.ts envoie un message à son client.ts, qui émet.
 */
import type { ClientContext } from "@gloubi/client/context";
import { Vector3 } from "@babylonjs/core";
import { ZZFX } from "zzfx";
import "./types.js";

/** Sons prêts à l'emploi : nom → fichier de assets/ (sans .ogg). Ajoute les tiens ici, ou par `son:definir`. */
const FICHIERS = import.meta.glob("./assets/*.ogg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const SONS: Record<string, string | number[]> = Object.fromEntries(
  Object.entries(FICHIERS).map(([chemin, url]) => [chemin.slice("./assets/".length, -".ogg".length), url]),
);
/** Anciens noms, gardés pour les plugins qui les utilisent. */
SONS.laser = SONS.tir!;

const MASTER = 0.6;
/** Un même son joué plus souvent que ça (ms) : on ne le rejoue pas (une rafale reste nette). */
const ECART = 35;
/** Exemplaires d'un même son qui sonnent à la fois, au plus. */
const VOIX = 4;
/** Variation de hauteur au hasard pour les fichiers (0,04 = ±4 %) : une rafale sonne moins robot. */
const VARIATION = 0.04;
/** Au-delà, on n'entend plus rien (mètres). */
const PORTEE = 40;

export default function setup(ctx: ClientContext) {
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = MASTER;
  // Les aigus perçants (surtout ZzFX) adoucis, puis un compresseur qui tient les pics.
  const doux = new BiquadFilterNode(audio, { type: "lowpass", frequency: 9000, Q: 0.5 });
  const compresseur = new DynamicsCompressorNode(audio, { threshold: -18, knee: 12, ratio: 4, attack: 0.003, release: 0.2 });
  master.connect(doux).connect(compresseur).connect(audio.destination);

  // Le navigateur bloque le son jusqu'au premier geste du joueur.
  const unlock = () => void audio.resume().catch(() => {});
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, unlock);

  const named = new Map<string, string | number[]>(Object.entries(SONS));
  const buffers = new Map<string, Promise<AudioBuffer | undefined>>();

  /** AudioBuffer d'un son (paramètres ZzFX ou URL), fabriqué une seule fois. */
  const buffer = (son: string | number[]): Promise<AudioBuffer | undefined> => {
    const key = typeof son === "string" ? son : JSON.stringify(son);
    let b = buffers.get(key);
    if (!b) {
      b = typeof son === "string"
        ? fetch(son).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); }).then((data) => audio.decodeAudioData(data))
        : Promise.resolve(zzfx(son));
      b = b.catch((e: unknown) => { ctx.log("son illisible :", key.slice(0, 80), String(e)); return undefined; });
      buffers.set(key, b);
    }
    return b;
  };

  const zzfx = (params: number[]) => {
    // Pas d'aléa à la fabrication (le son est gardé) : la variation se fait à la lecture.
    const samples = ZZFX.buildSamples(...params.map((v, i) => (i === 1 ? 0 : v)));
    const b = audio.createBuffer(1, Math.max(1, samples.length), ZZFX.sampleRate);
    b.getChannelData(0).set(samples);
    return b;
  };

  /** Par son : quand il a été lancé pour la dernière fois, et combien sonnent encore. */
  const voix = new Map<string, { dernier: number; actives: number }>();

  const self = new Vector3();
  const from = new Vector3();
  const play = (son: string | number[], sur?: string, volume = 1, hauteur = 1) => {
    if (audio.state !== "running") return; // pas encore de geste : on ne fait pas la queue
    const def = typeof son === "string" ? (named.get(son) ?? son) : son;
    const key = typeof def === "string" ? def : JSON.stringify(def);
    const v = voix.get(key) ?? { dernier: -Infinity, actives: 0 };
    const now = performance.now();
    if (now - v.dernier < ECART || v.actives >= VOIX) return;
    const alea = Array.isArray(def) ? (def[1] ?? 0.05) : VARIATION;
    let gain = volume;
    let pan = 0;
    if (sur && sur !== ctx.selfId) {
      const p = ctx.pose(sur);
      const me = ctx.pose(ctx.selfId);
      if (p && me) {
        from.set(p.x, p.y, p.z);
        self.set(me.x, me.y, me.z);
        const d = Vector3.Distance(self, from);
        if (d > PORTEE) return;
        gain *= (1 - d / PORTEE) ** 2;
        const right = ctx.camera.getDirection(Vector3.Right());
        pan = Math.max(-1, Math.min(1, Vector3.Dot(from.subtractInPlace(ctx.camera.position).normalize(), right))) * 0.8;
      }
    }
    v.dernier = now;
    v.actives++;
    voix.set(key, v);
    void buffer(def).then((b) => {
      if (!b) {
        v.actives--;
        return;
      }
      const src = audio.createBufferSource();
      src.buffer = b;
      src.playbackRate.value = hauteur * (1 + alea * (Math.random() * 2 - 1));
      const g = audio.createGain();
      g.gain.value = gain;
      src.connect(new StereoPannerNode(audio, { pan })).connect(g).connect(master);
      src.onended = () => v.actives--;
      src.start();
    });
  };

  ctx.on("son:jouer", ({ son, sur, volume, hauteur }) => play(son, sur, volume, hauteur));
  ctx.on("son:definir", ({ nom, son }) => void named.set(nom, son));
}
