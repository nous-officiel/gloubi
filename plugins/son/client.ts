/**
 * Le son. Les autres plugins (côté client) jouent un son par un événement :
 *
 *   ctx.emit("son:jouer", { son: "saut" });                    // un son prêt à l'emploi
 *   ctx.emit("son:jouer", { son: "choc", sur: entityId });     // vient d'une entité : spatialisé
 *   ctx.emit("son:jouer", { son: [1, .05, 400, , .1, .2] });  // tes paramètres ZzFX
 *   ctx.emit("son:jouer", { son: url });                       // un fichier : import url from "./assets/x.ogg?url"
 *
 * Les paramètres ZzFX se règlent à l'oreille sur https://killedbyapixel.github.io/ZzFX/
 * (bouton « copy » puis colle le tableau). Aucun fichier, aucune licence, quelques octets.
 * Un son déclenché côté serveur : le server.ts envoie un message à son client.ts, qui émet.
 */
import type { ClientContext } from "@gloubi/client/context";
import { Vector3 } from "@babylonjs/core";
import { ZZFX } from "zzfx";
import "./types.js";

/** Sons prêts à l'emploi (paramètres ZzFX). Ajoute les tiens ici, ou par `son:definir`. */
const SONS: Record<string, number[]> = {
  saut: [0.8, 0.05, 220, 0.01, 0.04, 0.12, 1, 1.5, 9],
  pop: [1, 0.1, 520, 0, 0.01, 0.06, 0, 2, -12, 0, 0, 0, 0, 0.1],
  piece: [0.7, 0.05, 1675, 0, 0.06, 0.24, 1, 1.82, 0, 0, 837, 0.06],
  choc: [1, 0.1, 90, 0, 0.02, 0.15, 4, 1, -4, 0, 0, 0, 0, 0.8],
  explosion: [1, 0.2, 55, 0.01, 0.2, 0.7, 4, 1, -0.5, 0, 0, 0, 0, 1.2, 0, 0.3, 0, 0.5],
  laser: [0.6, 0.05, 900, 0, 0.02, 0.12, 2, 1, -28],
  bonus: [0.7, 0.05, 330, 0.02, 0.15, 0.25, 1, 1, 3, 0, 220, 0.08],
};

const MASTER = 0.5;
/** Au-delà, on n'entend plus rien (mètres). */
const PORTEE = 40;

export default function setup(ctx: ClientContext) {
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = MASTER;
  master.connect(audio.destination);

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

  const self = new Vector3();
  const from = new Vector3();
  const play = (son: string | number[], sur?: string, volume = 1, hauteur = 1) => {
    if (audio.state !== "running") return; // pas encore de geste : on ne fait pas la queue
    const def = typeof son === "string" ? (named.get(son) ?? son) : son;
    const alea = Array.isArray(def) ? (def[1] ?? 0.05) : 0;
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
    void buffer(def).then((b) => {
      if (!b) return;
      const src = audio.createBufferSource();
      src.buffer = b;
      src.playbackRate.value = hauteur * (1 + alea * (Math.random() * 2 - 1));
      const g = audio.createGain();
      g.gain.value = gain;
      src.connect(new StereoPannerNode(audio, { pan })).connect(g).connect(master);
      src.start();
    });
  };

  ctx.on("son:jouer", ({ son, sur, volume, hauteur }) => play(son, sur, volume, hauteur));
  ctx.on("son:definir", ({ nom, son }) => void named.set(nom, son));
}
