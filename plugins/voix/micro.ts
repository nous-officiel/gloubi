/**
 * Le micro du joueur : l'ouvrir (c'est là que le navigateur demande l'autorisation), mesurer son
 * niveau, et décider à chaque instant si la voix part ou non :
 *   - mode « voix » : dès que le niveau dépasse le seuil, et encore un instant après (sinon les
 *     fins de mots sont mangées) ;
 *   - mode « ptt » (appuyer pour parler) : tant que la touche est tenue.
 * La piste envoyée aux autres est un clone de celle qu'on mesure : la couper ne rend pas la mesure sourde.
 */

export type Mode = "voix" | "ptt";

/** Après le dernier son au-dessus du seuil, la voix part encore tant de ms. */
const TENUE = 380;
/** Onglet en arrière-plan : le navigateur ne nous réveille qu'une fois par seconde, on tient plus longtemps. */
const TENUE_CACHE = 2200;
/** Après avoir lâché la touche, la voix part encore tant de ms (la dernière syllabe). */
const TENUE_TOUCHE = 220;
const PERIODE = 20;
export const SILENCE_DB = -100;

export interface Micro {
  /** La piste à envoyer aux autres (`undefined` : pas de micro ouvert). */
  readonly piste: MediaStreamTrack | undefined;
  /** Niveau du micro, en dB (0 = le plus fort possible, -100 = silence). */
  readonly niveau: number;
  /** La voix part en ce moment. */
  readonly transmet: boolean;
  /** L'appareil utilisé (pour la liste des micros). */
  readonly appareil: string | undefined;
  mode: Mode;
  /** Seuil du mode « voix », en dB. */
  seuil: number;
  /** Micro coupé par le joueur. */
  coupe: boolean;
  /** Touche « parler » tenue (mode ptt). */
  touche: boolean;
  /** Ouvre le micro (demande l'autorisation au besoin). Rejette avec l'erreur du navigateur. */
  ouvrir(appareil?: string): Promise<void>;
  fermer(): void;
}

export function creerMicro(
  audio: AudioContext,
  surChangement: (evenement: "piste" | "transmet" | "perdu") => void,
): Micro {
  let flux: MediaStream | undefined;
  let envoi: MediaStreamTrack | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyseur: AnalyserNode | undefined;
  let tampon = new Float32Array(1024);
  let niveau = SILENCE_DB;
  let transmet = false;
  let dernierSon = -Infinity;
  let lache = -Infinity;
  let touche = false;
  let appareil: string | undefined;
  let minuterie: ReturnType<typeof setInterval> | undefined;

  const micro: Micro = {
    get piste() {
      return envoi;
    },
    get niveau() {
      return niveau;
    },
    get transmet() {
      return transmet;
    },
    get appareil() {
      return appareil;
    },
    mode: "voix",
    seuil: -48,
    coupe: false,
    get touche() {
      return touche;
    },
    set touche(v: boolean) {
      if (touche && !v) lache = performance.now();
      touche = v;
      evaluer();
    },
    ouvrir,
    fermer,
  };

  function mesurer() {
    if (!analyseur || audio.state !== "running") return (niveau = SILENCE_DB);
    analyseur.getFloatTimeDomainData(tampon);
    let somme = 0;
    for (let i = 0; i < tampon.length; i++) somme += tampon[i]! * tampon[i]!;
    const rms = Math.sqrt(somme / tampon.length);
    return (niveau = rms > 1e-5 ? Math.max(SILENCE_DB, 20 * Math.log10(rms)) : SILENCE_DB);
  }

  function evaluer() {
    const maintenant = performance.now();
    let oui = false;
    if (envoi && !micro.coupe) {
      if (micro.mode === "ptt") oui = touche || maintenant - lache < TENUE_TOUCHE;
      else {
        if (niveau > micro.seuil) dernierSon = maintenant;
        oui = maintenant - dernierSon < (document.hidden ? TENUE_CACHE : TENUE);
      }
    }
    if (envoi && envoi.enabled !== oui) envoi.enabled = oui;
    if (oui !== transmet) {
      transmet = oui;
      surChangement("transmet");
    }
  }

  function battre() {
    try {
      mesurer();
      evaluer();
    } catch (err) {
      console.error("[voix] micro :", err);
    }
  }

  async function ouvrir(voulu?: string) {
    const nouveau = await navigator.mediaDevices.getUserMedia({
      audio: {
        // Le navigateur enlève l'écho (ce qui sort des haut-parleurs), le bruit de fond, et égalise le volume.
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        ...(voulu ? { deviceId: { exact: voulu } } : {}),
      },
    });
    fermer(true);
    flux = nouveau;
    const piste = flux.getAudioTracks()[0]!;
    appareil = piste.getSettings().deviceId;
    // Micro débranché, autorisation retirée : on le dit, l'interface repasse à « pas de micro ».
    piste.addEventListener("ended", () => {
      try {
        if (flux !== nouveau) return;
        fermer();
        surChangement("perdu");
      } catch (err) {
        console.error("[voix] micro :", err);
      }
    });
    envoi = piste.clone();
    envoi.enabled = false;
    source = audio.createMediaStreamSource(flux);
    analyseur = new AnalyserNode(audio, { fftSize: 1024, smoothingTimeConstant: 0 });
    tampon = new Float32Array(analyseur.fftSize);
    source.connect(analyseur);
    dernierSon = -Infinity;
    minuterie ??= setInterval(battre, PERIODE);
    surChangement("piste");
    evaluer();
  }

  function fermer(silencieux = false) {
    if (!flux) return;
    for (const p of flux.getTracks()) p.stop();
    envoi?.stop();
    source?.disconnect();
    flux = envoi = source = analyseur = undefined;
    niveau = SILENCE_DB;
    if (!silencieux) {
      clearInterval(minuterie);
      minuterie = undefined;
      surChangement("piste");
      evaluer();
    }
  }

  return micro;
}
