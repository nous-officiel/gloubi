/**
 * Les liaisons vocales avec les joueurs proches : une connexion WebRTC directe par joueur (le
 * serveur dit avec qui, voir server.ts), et pour chaque voix reçue une chaîne Web Audio :
 *
 *   voix reçue → aigus (plus sourde au loin) → volume (distance, réglage du joueur) → position
 *   dans l'espace (HRTF : à gauche, à droite, devant, derrière) → sortie commune des voix
 *
 * L'oreille est à la place du personnage, tournée comme la caméra.
 */
import { Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { aigus, type Chemin, cheminRetenu, decouper, MORCEAUX_MAX, PORTEE, recolleur, reglerOpus, volume } from "./regles.js";
import type { Config, Lien, Signal } from "./types.js";

export interface Liaison {
  readonly id: string;
  readonly pc: RTCPeerConnection;
  readonly appelle: boolean;
  /** « connexion » en cours, « ok », ou « echec » (pas de chemin direct entre les deux réseaux). */
  etat: "connexion" | "ok" | "echec";
  /** Niveau de la voix reçue, 0 à 1 (pour l'animation de qui parle). */
  niveau: number;
  /** Distance au dernier calcul (m). */
  distance: number;
  /** Par où passe la voix une fois la liaison faite : en direct, ou par le relais TURN. `""` : pas encore su. */
  chemin: Chemin;
}

/** Réglage d'un joueur par celui qui écoute : gardé le temps de la visite, même s'il s'éloigne. */
export interface Reglage {
  volume: number;
  coupe: boolean;
}

interface Interne extends Liaison {
  etat: Liaison["etat"];
  file: Promise<void>;
  ferme: boolean;
  essais: number;
  enAttente: RTCIceCandidateInit[];
  recoller: ReturnType<typeof recolleur>;
  /** Prochaine relecture du chemin (ms, horloge de la page). */
  prochainChemin: number;
  element?: HTMLAudioElement;
  noeuds?: { source: MediaStreamAudioSourceNode; analyseur: AnalyserNode; filtre: BiquadFilterNode; gain: GainNode; panner: PannerNode };
}

type Message = { t: "desc"; type: RTCSdpType; sdp: string } | { t: "ice"; c: RTCIceCandidateInit | null };

const DOUX = 0.06;
/** Le chemin d'une liaison est relu toutes les tant de ms : il peut changer (wifi → 4G, nouvel essai). */
const PERIODE_CHEMIN = 5000;

export function creerLiaisons(
  ctx: ClientContext,
  audio: AudioContext,
  sortie: AudioNode,
  options: { config: () => Config; piste: () => MediaStreamTrack | undefined },
) {
  const liaisons = new Map<string, Interne>();
  const reglages = new Map<string, Reglage>();
  let numero = 0;
  const tampon = new Float32Array(256);

  const reglage = (id: string) => {
    let r = reglages.get(id);
    if (!r) reglages.set(id, (r = { volume: 1, coupe: false }));
    return r;
  };

  const envoyer = (l: Interne, m: Message) => {
    const morceaux = decouper(JSON.stringify(m));
    if (morceaux.length > MORCEAUX_MAX) return ctx.log("signal trop long, abandonné");
    const n = ++numero;
    morceaux.forEach((d, i) => ctx.send("signal", { a: l.id, m: n, i, n: morceaux.length, d } satisfies Signal));
  };

  /** Une chose à la fois par liaison : une offre, une réponse, un candidat ne se marchent pas dessus. */
  const enFile = (l: Interne, fn: () => Promise<void>) => {
    l.file = l.file
      .then(() => (l.ferme ? undefined : fn()))
      .catch((err: unknown) => ctx.log(`liaison avec ${l.id} :`, err instanceof Error ? err.message : String(err)));
  };

  const preparer = async (l: Interne, tr: RTCRtpTransceiver) => {
    tr.direction = "sendrecv";
    try {
      // Opus seul : c'est le codec de la voix, et l'offre tient en un message.
      const opus = RTCRtpReceiver.getCapabilities?.("audio")?.codecs.filter((c) => /opus/i.test(c.mimeType));
      if (opus?.length) tr.setCodecPreferences?.(opus);
    } catch {
      // navigateur sans setCodecPreferences : l'offre est plus longue, c'est tout
    }
    await tr.sender.replaceTrack(options.piste() ?? null);
  };

  const offrir = async (l: Interne, iceRestart = false) => {
    const offre = await l.pc.createOffer({ iceRestart });
    await l.pc.setLocalDescription(offre);
    const d = l.pc.localDescription;
    if (d) envoyer(l, { t: "desc", type: d.type, sdp: d.sdp });
  };

  const brancher = (l: Interne, piste: MediaStreamTrack) => {
    const flux = new MediaStream([piste]);
    // Chrome ne fait couler une voix reçue vers Web Audio que si un élément <audio> la lit aussi (muet ici).
    const element = new Audio();
    element.muted = true;
    element.srcObject = flux;
    void element.play().catch(() => {});
    l.element = element;
    const source = audio.createMediaStreamSource(flux);
    const analyseur = new AnalyserNode(audio, { fftSize: 256, smoothingTimeConstant: 0 });
    const filtre = new BiquadFilterNode(audio, { type: "lowpass", frequency: 16000, Q: 0.5 });
    const gain = new GainNode(audio, { gain: 0 });
    const panner = new PannerNode(audio, {
      panningModel: "HRTF",
      // La distance, c'est `gain` qui s'en charge (courbe de regles.ts) : ici seulement la direction.
      distanceModel: "linear",
      rolloffFactor: 0,
    });
    source.connect(analyseur);
    source.connect(filtre).connect(gain).connect(panner).connect(sortie);
    l.noeuds = { source, analyseur, filtre, gain, panner };
  };

  function relier({ avec, appelle }: Lien) {
    finir(avec);
    const config = options.config();
    const pc = new RTCPeerConnection({
      iceServers: config.iceServers as RTCIceServer[],
      iceTransportPolicy: config.relaisSeul ? "relay" : "all",
      bundlePolicy: "max-bundle",
    });
    const l: Interne = {
      id: avec, pc, appelle, etat: "connexion", niveau: 0, distance: Infinity, chemin: "",
      file: Promise.resolve(), ferme: false, essais: 0, enAttente: [], recoller: recolleur(), prochainChemin: 0,
    };
    liaisons.set(avec, l);

    pc.onicecandidate = (e) => {
      try {
        if (!l.ferme) envoyer(l, { t: "ice", c: e.candidate ? e.candidate.toJSON() : null });
      } catch (err) {
        console.error("[voix]", err);
      }
    };
    pc.ontrack = (e) => {
      try {
        if (!l.ferme && !l.noeuds) brancher(l, e.track);
      } catch (err) {
        console.error("[voix]", err);
      }
    };
    pc.onconnectionstatechange = () => {
      try {
        if (l.ferme) return;
        if (pc.connectionState === "connected") {
          l.etat = "ok";
          l.essais = 0;
          l.prochainChemin = 0; // à relire tout de suite : le chemin vient d'être choisi (ou de changer)
        } else if (pc.connectionState === "failed") {
          l.chemin = "";
          // Un nouvel essai (le réseau a pu changer : wifi → 4G), puis on renonce : il faut un relais TURN.
          if (l.essais++ < 2) {
            l.etat = "connexion";
            if (l.appelle) enFile(l, () => offrir(l, true));
          } else l.etat = "echec";
        }
      } catch (err) {
        console.error("[voix]", err);
      }
    };

    if (appelle) {
      enFile(l, async () => {
        await preparer(l, pc.addTransceiver("audio", { direction: "sendrecv" }));
        await offrir(l);
      });
    }
  }

  /**
   * Demande au navigateur par où passe la voix de cette liaison. La réponse arrive plus tard, hors
   * de `ctx` : rien ne doit s'en échapper, et une liaison fermée entre-temps est laissée tranquille.
   */
  const lireChemin = (l: Interne) => {
    l.pc
      .getStats()
      .then((stats) => {
        if (l.ferme || l.etat !== "ok") return;
        const rapports: Array<Record<string, unknown>> = [];
        stats.forEach((r: unknown) => void rapports.push(r as Record<string, unknown>));
        const chemin = cheminRetenu(rapports);
        if (chemin) l.chemin = chemin;
      })
      .catch((err: unknown) => console.error("[voix] chemin :", err));
  };

  function finir(id: string) {
    const l = liaisons.get(id);
    if (!l) return;
    l.ferme = true;
    liaisons.delete(id);
    try {
      l.noeuds?.source.disconnect();
      l.noeuds?.panner.disconnect();
      if (l.element) l.element.srcObject = null;
      l.pc.close();
    } catch (err) {
      console.error("[voix]", err);
    }
  }

  function signal(s: Signal) {
    const l = liaisons.get(s.a);
    if (!l) return;
    const texte = l.recoller(s.m, s.i, s.n, s.d);
    if (texte === undefined) return;
    let m: Message;
    try {
      m = JSON.parse(texte) as Message;
    } catch {
      return;
    }
    if (m?.t === "desc" && typeof m.sdp === "string" && (m.type === "offer" || m.type === "answer")) {
      const { type, sdp } = m;
      // Seul celui qui appelle fait des offres : pas de croisement possible.
      if ((type === "offer") === l.appelle) return;
      enFile(l, async () => {
        await l.pc.setRemoteDescription({ type, sdp: reglerOpus(sdp) });
        for (const c of l.enAttente.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
        if (type !== "offer") return;
        const tr = l.pc.getTransceivers()[0];
        if (tr) await preparer(l, tr);
        const reponse = await l.pc.createAnswer();
        await l.pc.setLocalDescription(reponse);
        const d = l.pc.localDescription;
        if (d) envoyer(l, { t: "desc", type: d.type, sdp: d.sdp });
      });
    } else if (m?.t === "ice") {
      const c = m.c;
      if (!c || typeof c !== "object") return;
      enFile(l, async () => {
        if (!l.pc.remoteDescription) l.enAttente.push(c);
        else await l.pc.addIceCandidate(c).catch(() => {});
      });
    }
  }

  /** Le micro vient de s'ouvrir, de se fermer ou de changer : toutes les liaisons envoient la nouvelle piste. */
  function changerPiste() {
    const piste = options.piste() ?? null;
    for (const l of liaisons.values()) {
      enFile(l, async () => {
        for (const s of l.pc.getSenders()) await s.replaceTrack(piste);
      });
    }
  }

  // ---------------------------------------------------------------- l'espace
  const avant = new Vector3();
  const dessus = new Vector3();
  const AVANT = Vector3.Forward();
  const DESSUS = Vector3.Up();
  const viser = (p: AudioParam, v: number, t: number) => {
    if (Number.isFinite(v)) p.setTargetAtTime(v, t, DOUX);
  };

  /**
   * À chaque image : place l'oreille et chaque voix, règle le volume selon la distance.
   * Babylon compte z vers l'avant (repère gauche), Web Audio vers l'arrière : on inverse z partout.
   */
  function spatialiser() {
    const t = audio.currentTime;
    const moi = ctx.pose(ctx.selfId);
    if (moi && audio.state === "running") {
      ctx.camera.getDirectionToRef(AVANT, avant);
      ctx.camera.getDirectionToRef(DESSUS, dessus);
      const o = audio.listener;
      if (o.positionX) {
        viser(o.positionX, moi.x, t);
        viser(o.positionY, moi.y, t);
        viser(o.positionZ, -moi.z, t);
        viser(o.forwardX, avant.x, t);
        viser(o.forwardY, avant.y, t);
        viser(o.forwardZ, -avant.z, t);
        viser(o.upX, dessus.x, t);
        viser(o.upY, dessus.y, t);
        viser(o.upZ, -dessus.z, t);
      } else if (Number.isFinite(moi.x + avant.x + dessus.x)) {
        // Firefox : l'ancienne interface, sans paramètres animables.
        o.setPosition(moi.x, moi.y, -moi.z);
        o.setOrientation(avant.x, avant.y, -avant.z, dessus.x, dessus.y, -dessus.z);
      }
    }
    const maintenant = performance.now();
    for (const l of liaisons.values()) {
      if (l.etat === "ok" && maintenant >= l.prochainChemin) {
        l.prochainChemin = maintenant + PERIODE_CHEMIN;
        lireChemin(l);
      }
      const n = l.noeuds;
      const p = ctx.pose(l.id);
      l.distance = p && moi ? Math.hypot(p.x - moi.x, p.y - moi.y, p.z - moi.z) : Infinity;
      if (!n) continue;
      const r = reglage(l.id);
      const v = l.distance < PORTEE && !r.coupe ? volume(l.distance) * r.volume : 0;
      viser(n.gain.gain, v, t);
      if (p) {
        viser(n.filtre.frequency, aigus(l.distance), t);
        viser(n.panner.positionX, p.x, t);
        viser(n.panner.positionY, p.y, t);
        viser(n.panner.positionZ, -p.z, t);
      }
      // Niveau de la voix reçue (avant le volume) : monte vite, redescend doucement.
      n.analyseur.getFloatTimeDomainData(tampon);
      let somme = 0;
      for (let i = 0; i < tampon.length; i++) somme += tampon[i]! * tampon[i]!;
      const brut = Math.min(1, Math.sqrt(somme / tampon.length) * 6);
      l.niveau = brut > l.niveau ? brut : l.niveau * 0.85 + brut * 0.15;
    }
  }

  return {
    liaisons: liaisons as ReadonlyMap<string, Liaison>,
    reglage,
    relier,
    finir,
    signal,
    changerPiste,
    spatialiser,
    fermerTout() {
      for (const id of [...liaisons.keys()]) finir(id);
    },
  };
}
