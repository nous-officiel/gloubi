/**
 * Les bateaux, côté client :
 * - la prédiction : la boule du joueur embarqué est conduite ici comme sur le serveur
 *   (conduite.ts), le bateau répond donc tout de suite à la barre ;
 * - l'affichage : les maquettes (modeles.ts) posées sur les bateaux libres et sous les pilotes,
 *   la voile qui passe d'un bord à l'autre et faseye, la gîte, le sillage, la gerbe du jet-ski,
 *   les traits du vent, le pilote assis (événement `pieton:tenue`) ;
 * - les commandes (Q/D : la barre ; Z/S : hisser et affaler, ou les gaz ; E : embarquer,
 *   débarquer), la caméra qui tourne avec le bateau, et le tableau de bord (rose du vent,
 *   vitesse, cap sur le Caillou, chrono du tour du monde).
 *
 * Rien n'est envoyé pour animer un bateau : sa vitesse, sa gîte, le bord de sa voile se
 * déduisent de sa pose (`ctx.pose`) et du vent, qui est le même calcul partout (regles.ts).
 */
import { Color4, DynamicTexture, Matrix, ParticleSystem, Quaternion, Vector3 } from "@babylonjs/core";
import type { ClientContext, Pose } from "@gloubi/client/context";
import type {} from "../camera/types.js";
import type {} from "../ecran/types.js";
import { altitude, haut, PLANETE_PREVUE as P } from "../physics/planete.js";
import type {} from "../physics/types.js";
import type {} from "../pieton/types.js";
import type {} from "../son/types.js";
import { type Bord, conducteur } from "./conduite.js";
import { DEMI_TOUR } from "./lieux.js";
import { atelier, type Maquette } from "./modeles.js";
import { allure, angleAuVent, cap, dansLEau, FACE_AU_VENT, NOEUDS, polaire, type Sorte, vent, VITESSE_JET } from "./regles.js";
import "./types.js";

/** Distance (m) pour embarquer avec E (la même que sur le serveur, qui vérifie). */
const PORTEE = 7;
/** Au-delà, un bateau n'est plus dessiné (la planète est petite : il est sous l'horizon bien avant). */
const VISIBLE = 190;
/** Le vent affiché, en nœuds, quand il est au plus fort. */
const VENT_NOEUDS = 22;

/** Rayon de la boule du joueur : les pieds du piéton sont juste dessous. */
const BOULE = 0.54;

const NOMS: Record<Sorte, string> = { voilier: "le voilier", jetski: "le jet-ski" };

/** Vrai si l'utilisateur tape dans un champ (chat…) : on ignore alors le clavier. */
const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

const sat = (v: number) => Math.min(1, Math.max(0, v));
const approche = (de: number, vers: number, k: number, dt: number) => de + (vers - de) * (1 - Math.exp(-k * dt));
const duree = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
};
const chrono = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

interface Vue {
  id: string;
  sorte: Sorte;
  /** Sous un joueur (il pilote) ; sinon un bateau libre, immobile. */
  pilote: boolean;
  m: Maquette;
  /** Ce qu'on a vu de lui à l'image d'avant. */
  avant?: Vector3;
  cap: Vector3;
  vitesse: Vector3;
  /** Lissés : vitesse vers l'avant (m/s), lacet (rad/s), gîte, tangage (rad). */
  avance: number;
  lacet: number;
  gite: number;
  tangage: number;
  /** La voile : hissée (0 à 1), l'angle de la bôme, le creux (signé). */
  hissee: number;
  bome: number;
  creux: number;
  auVent: number;
  force: number;
  enEau: boolean;
  phase: number;
  sillage?: ParticleSystem;
  gerbe?: ParticleSystem;
}

export default function setup(ctx: ClientContext) {
  const { scene, camera } = ctx;
  const navires = ctx.component("navire");
  const bords = ctx.component("aBord");
  const transforms = ctx.component("transform");
  const fabrique = atelier(scene);

  // --- La prédiction : notre boule est conduite ici comme sur le serveur ------------------------
  ctx.emit("physics:conducteur", {
    conduire: conducteur({
      bord: (id) => bords.get(id) as Bord | undefined,
      commande: (_id, entree) => entree?.navire as { barre: number; gaz: number } | undefined,
    }),
  });

  // --- Les commandes ------------------------------------------------------------------------------
  const entree = ctx.input("navire");
  const BARRE: Record<string, number> = { q: -1, a: -1, arrowleft: -1, d: 1, arrowright: 1 };
  const GAZ: Record<string, number> = { z: 1, w: 1, arrowup: 1, s: -1, arrowdown: -1 };
  const tenues = new Set<string>();
  const aBord = () => bords.get(ctx.selfId);
  const commandes = () => {
    let barre = 0;
    let gaz = 0;
    if (aBord() && !isTyping()) {
      for (const k of tenues) {
        barre += BARRE[k] ?? 0;
        gaz += GAZ[k] ?? 0;
      }
    }
    entree.barre = Math.max(-1, Math.min(1, barre));
    entree.gaz = Math.max(-1, Math.min(1, gaz));
  };
  let dernierE = 0;
  /** Le bateau libre le plus proche, à portée de E. */
  let proche: { id: string; sorte: Sorte } | undefined;
  window.addEventListener("keydown", (e) => {
    try {
      if (isTyping()) return;
      const k = e.key.toLowerCase();
      if (k in BARRE || k in GAZ) {
        tenues.add(k);
        commandes();
      } else if (k === "e" && !e.repeat && performance.now() - dernierE > 600) {
        if (aBord()) {
          dernierE = performance.now();
          ctx.send("debarquer", {});
        } else if (proche) {
          dernierE = performance.now();
          ctx.send("embarquer", { id: proche.id });
        }
      }
    } catch (err) {
      console.error("[bateaux]", err);
    }
  });
  window.addEventListener("keyup", (e) => {
    tenues.delete(e.key.toLowerCase());
    commandes();
  });
  window.addEventListener("blur", () => {
    tenues.clear();
    commandes();
  });

  // --- Les particules -----------------------------------------------------------------------------
  const tache = new DynamicTexture("bateaux-ecume", { width: 64, height: 64 }, scene, false);
  {
    const g = tache.getContext() as CanvasRenderingContext2D;
    const d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    d.addColorStop(0, "rgba(255,255,255,1)");
    d.addColorStop(0.5, "rgba(255,255,255,0.6)");
    d.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = d;
    g.fillRect(0, 0, 64, 64);
    tache.hasAlpha = true;
    tache.update();
  }
  // Babylon dessine les particules AVANT les meshes transparents : la mer (transparente) passait
  // par-dessus l'écume et les traits du vent, presque effacés. On les dessine donc après tout le
  // reste (groupe 1), en gardant la profondeur du groupe 0 pour que les coques les cachent.
  const APRES_LA_MER = 1;
  scene.setRenderingAutoClearDepthStencil(APRES_LA_MER, false);

  /** L'écume du sillage : des flocons blancs laissés sur l'eau, qui s'étalent et s'effacent. */
  function sillage(nom: string): ParticleSystem {
    const p = new ParticleSystem(nom, 260, scene);
    p.renderingGroupId = APRES_LA_MER;
    p.particleTexture = tache;
    p.emitter = new Vector3();
    p.minEmitBox.set(-0.35, 0, -0.35);
    p.maxEmitBox.set(0.35, 0, 0.35);
    p.minSize = 0.6;
    p.maxSize = 1.25;
    p.minLifeTime = 1.6;
    p.maxLifeTime = 3;
    p.minEmitPower = 0.1;
    p.maxEmitPower = 0.7;
    p.updateSpeed = 1 / 60;
    p.gravity = Vector3.Zero();
    p.addColorGradient(0, new Color4(1, 1, 1, 1));
    p.addColorGradient(0.5, new Color4(0.96, 0.99, 1, 0.8));
    p.addColorGradient(1, new Color4(0.92, 0.98, 1, 0));
    p.addSizeGradient(0, 0.6);
    p.addSizeGradient(1, 2.2);
    p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    p.emitRate = 0;
    p.start();
    return p;
  }
  /** La gerbe : de l'eau projetée en l'air derrière le jet-ski, et les éclaboussures d'un plongeon. */
  function gerbe(nom: string): ParticleSystem {
    const p = new ParticleSystem(nom, 220, scene);
    p.renderingGroupId = APRES_LA_MER;
    p.particleTexture = tache;
    p.emitter = new Vector3();
    p.minEmitBox.set(-0.15, 0, -0.15);
    p.maxEmitBox.set(0.15, 0, 0.15);
    p.minSize = 0.18;
    p.maxSize = 0.5;
    p.minLifeTime = 0.45;
    p.maxLifeTime = 0.95;
    p.minEmitPower = 0.8;
    p.maxEmitPower = 1.25;
    p.updateSpeed = 1 / 60;
    p.addColorGradient(0, new Color4(1, 1, 1, 0.9));
    p.addColorGradient(0.6, new Color4(0.9, 0.97, 1, 0.55));
    p.addColorGradient(1, new Color4(0.9, 0.97, 1, 0));
    p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    p.emitRate = 0;
    p.start();
    return p;
  }

  // --- Les bateaux affichés -------------------------------------------------------------------------
  const vues = new Map<string, Vue>();
  let graine = 0;
  function creer(id: string, sorte: string, teinte: string, pilote: boolean) {
    jeter(id);
    const s: Sorte = sorte === "jetski" ? "jetski" : "voilier";
    const couleur = /^#[0-9a-f]{6}$/i.test(teinte) ? teinte : "#e4572e";
    const m = fabrique.monter(s, `bateau-${pilote ? "pilote" : "libre"}-${id}`, couleur);
    m.racine.rotationQuaternion = new Quaternion();
    m.racine.setEnabled(false);
    vues.set(id, {
      id, sorte: s, pilote, m, cap: new Vector3(0, 0, 1), vitesse: new Vector3(),
      avance: 0, lacet: 0, gite: 0, tangage: 0, hissee: 0, bome: 0, creux: 0.2, auVent: 0, force: 0, enEau: true, phase: (graine += 1.7),
    });
  }
  function jeter(id: string) {
    const v = vues.get(id);
    if (!v) return;
    v.sillage?.dispose(false); // la texture est partagée
    v.gerbe?.dispose(false);
    v.m.jeter();
    vues.delete(id);
  }
  navires.onAdd((n, id) => creer(id, n.sorte, n.teinte, false));
  navires.onRemove((_n, id) => {
    if (!vues.get(id)?.pilote) jeter(id);
  });
  bords.onAdd((b, id) => {
    creer(id, b.sorte, b.teinte, true);
    ctx.emit("son:jouer", { son: "declic", sur: id, volume: 0.7, hauteur: 0.7 });
    if (id === ctx.selfId) embarque(b.sorte === "jetski" ? "jetski" : "voilier");
  });
  bords.onRemove((_b, id) => {
    if (vues.get(id)?.pilote) jeter(id);
    if (id === ctx.selfId) debarque();
  });

  // --- Le pilote, assis à bord ----------------------------------------------------------------------
  const assise = new Vector3();
  const deboutVue = new Vector3();
  ctx.on("pieton:tenue", (t) => {
    const v = vues.get(t.id);
    if (!v?.pilote) return;
    const q = v.m.racine.rotationQuaternion!;
    Vector3.TransformNormalFromFloatsToRef(0, 0, 1, v.m.racine.getWorldMatrix(), assise);
    Vector3.TransformNormalFromFloatsToRef(0, 1, 0, v.m.racine.getWorldMatrix(), deboutVue);
    if (!q || assise.lengthSquared() < 0.5) return;
    t.assis = 1;
    t.face = assise;
    t.haut = deboutVue;
    t.dx = v.m.siege.x;
    t.dy = v.m.siege.y + BOULE + houleDe(v);
    t.dz = v.m.siege.z;
    t.penche = Math.max(-1, Math.min(1, v.lacet / 1.2));
  });

  // --- Le tour du monde -----------------------------------------------------------------------------
  let tour: { etat: "parti" | "caillou"; debut: number } | undefined;
  let records: { voile?: number; jet?: number } = {};
  let meilleurs: { voile?: { nom: string; ms: number }; jet?: { nom: string; ms: number } } = {};
  ctx.onMessage<{ miens?: typeof records; meilleurs?: typeof meilleurs }>("records", (m) => {
    if (m.miens) records = m.miens;
    if (m.meilleurs) meilleurs = m.meilleurs;
  });
  ctx.onMessage<{ etat: string; depuis?: number; ms?: number; voile?: boolean; record?: boolean; duMonde?: boolean }>("tour", (m) => {
    if (m.etat === "parti") {
      tour = { etat: "parti", debut: Date.now() - (m.depuis ?? 0) };
      const sorte = aBord()?.sorte === "jetski" ? "jet" : "voile";
      const a = meilleurs[sorte];
      ctx.emit("ecran:notif", {
        icone: "🌍",
        titre: "Tour du monde : c'est parti !",
        texte: `Le chrono tourne. Cap sur le Caillou du Bout du Monde, aux antipodes (l'étoile de la rose), puis retour à l'île.${a ? ` Record à battre : ${duree(a.ms)} (${a.nom}).` : ""}`,
        ton: "info",
        duree: 9,
        cle: "bateaux-tour",
      });
      ctx.emit("son:jouer", { son: "annonce", volume: 0.5 });
    } else if (m.etat === "rentre") {
      tour = undefined;
    } else if (m.etat === "caillou" && tour) {
      tour.etat = "caillou";
      ctx.emit("ecran:notif", { icone: "🪨", titre: "Le Caillou du Bout du Monde !", texte: `La moitié du tour en ${duree(m.depuis ?? 0)}. Maintenant, rentre à l'île : droit devant, c'est le plus court.`, ton: "ok", duree: 9, cle: "bateaux-tour" });
      ctx.emit("son:jouer", { son: "bonus", volume: 0.6 });
    } else if (m.etat === "boucle") {
      tour = undefined;
      ctx.emit("ecran:notif", {
        icone: m.voile ? "⛵" : "🚤",
        titre: `Tour du monde bouclé en ${duree(m.ms ?? 0)} !`,
        texte: m.duMonde ? "Record du monde !" : m.record ? "Ton meilleur temps." : `${m.voile ? "À la voile" : "En jet-ski"}. Ton record : ${duree((m.voile ? records.voile : records.jet) ?? m.ms ?? 0)}.`,
        ton: "ok",
        duree: 12,
        cle: "bateaux-tour",
      });
      ctx.emit("son:jouer", { son: "bonus", volume: 0.9, hauteur: 1.3 });
    }
  });

  // --- Le tableau de bord ---------------------------------------------------------------------------
  const action = ctx.ui.appendChild(document.createElement("div"));
  action.hidden = true;
  action.style.cssText = "position:absolute;left:50%;bottom:90px;transform:translateX(-50%);padding:6px 12px;border-radius:8px;background:rgba(10,20,30,.7);color:#fff;font:600 14px system-ui,sans-serif";
  ctx.emit("ecran:placer", { el: action, zone: "action" });

  const bord = ctx.ui.appendChild(document.createElement("div"));
  bord.hidden = true;
  bord.style.cssText = "position:absolute;left:12px;top:120px;padding:8px 10px;border-radius:10px;background:rgba(10,20,30,.7);color:#fff;font:13px system-ui,sans-serif;max-width:250px";
  bord.innerHTML = `
    <div style="display:flex;gap:10px;align-items:center">
      <svg viewBox="-50 -50 100 100" width="92" height="92" style="flex:none">
        <circle r="45" fill="rgba(8,30,52,.6)" stroke="rgba(255,255,255,.45)" stroke-width="1.5"/>
        <g data-r="vent">
          <path d="M0 0 L-22.5 -39 A45 45 0 0 1 22.5 -39 Z" fill="rgba(255,90,70,.38)"/>
          <path d="M0 -30 L-7 -46 L0 -42 L7 -46 Z" fill="#8fdcff"/>
        </g>
        <g data-r="cible"><path d="M0 -49 L2.4 -43.6 L8 -43 L3.8 -39.2 L5 -33.6 L0 -36.6 L-5 -33.6 L-3.8 -39.2 L-8 -43 L-2.4 -43.6 Z" fill="#ffd166" stroke="#5a3d00" stroke-width=".8"/></g>
        <path d="M0 -19 C8 -9 8 8 5.5 16 L-5.5 16 C-8 8 -8 -9 0 -19 Z" fill="#f4f1ea" stroke="#33414d" stroke-width="1"/>
        <line data-r="bome" x1="0" y1="-5" x2="0" y2="15" stroke="#e4572e" stroke-width="3" stroke-linecap="round"/>
      </svg>
      <div style="min-width:0">
        <div><b data-r="vitesse" style="font-size:19px"></b> <span data-r="allure" style="opacity:.9"></span></div>
        <div data-r="vent-texte" style="opacity:.85;margin-top:2px"></div>
        <div data-r="cible-texte" style="margin-top:4px;color:#ffd166"></div>
        <div data-r="chrono" style="font-variant-numeric:tabular-nums"></div>
      </div>
    </div>
    <div data-r="conseil" style="margin-top:6px;color:#ffcf99;font-weight:600"></div>
    <div data-r="touches" style="margin-top:4px;opacity:.75;font-size:12px"></div>`;
  ctx.emit("ecran:placer", { el: bord, zone: "encours" });
  const r = <T extends Element = HTMLElement>(nom: string) => bord.querySelector<T>(`[data-r="${nom}"]`)!;
  const elVent = r<SVGElement>("vent");
  const elCible = r<SVGElement>("cible");
  const elBome = r<SVGElement>("bome");
  const elVitesse = r("vitesse");
  const elAllure = r("allure");
  const elVentTexte = r("vent-texte");
  const elCibleTexte = r("cible-texte");
  const elChrono = r("chrono");
  const elConseil = r("conseil");
  const elTouches = r("touches");
  const ecrit = (el: Element, texte: string) => {
    if (el.textContent !== texte) el.textContent = texte;
  };

  /** Premier embarquement sur chaque sorte : comment ça marche, en deux lignes. */
  const expliques = new Set<Sorte>();
  /** Secondes pendant lesquelles la caméra vient se ranger derrière le bateau. */
  let range = 0;
  function embarque(sorte: Sorte) {
    range = 0.7;
    capAvant = undefined;
    commandes();
    if (expliques.has(sorte)) return;
    expliques.add(sorte);
    ctx.emit("ecran:notif", sorte === "voilier"
      ? { icone: "⛵", titre: "À bord du voilier", texte: "Z hisse la voile, Q et D tiennent la barre. On n'avance pas face au vent (la zone rouge de la rose) : écarte-toi de 45° et tire des bords. S affale la voile pour s'arrêter.", ton: "info", duree: 14 }
      : { icone: "🚤", titre: "Sur le jet-ski", texte: "Z met les gaz, S freine et recule, Q et D tournent (il chasse dans les virages), Espace le fait sauter.", ton: "info", duree: 10 });
  }
  function debarque() {
    commandes();
    moteur(0, false);
    ruisseau(0);
  }

  // --- Les bruits : le moteur du jet-ski, l'eau qui file ----------------------------------------------
  let audio: { ctx: AudioContext; osc: OscillatorNode; moteur: GainNode; filtre: BiquadFilterNode; eau: GainNode } | undefined;
  let audioRate = false;
  function sons() {
    if (audio || audioRate) return audio;
    try {
      const a = new AudioContext();
      const osc = a.createOscillator();
      osc.type = "sawtooth";
      const filtre = a.createBiquadFilter();
      filtre.type = "lowpass";
      filtre.frequency.value = 500;
      const moteurG = a.createGain();
      moteurG.gain.value = 0;
      osc.connect(filtre).connect(moteurG).connect(a.destination);
      osc.start();
      // L'eau : du bruit filtré, en boucle.
      const tampon = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
      const d = tampon.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const bruit = a.createBufferSource();
      bruit.buffer = tampon;
      bruit.loop = true;
      const passe = a.createBiquadFilter();
      passe.type = "bandpass";
      passe.frequency.value = 900;
      passe.Q.value = 0.6;
      const eau = a.createGain();
      eau.gain.value = 0;
      bruit.connect(passe).connect(eau).connect(a.destination);
      bruit.start();
      audio = { ctx: a, osc, moteur: moteurG, filtre, eau };
    } catch (err) {
      audioRate = true;
      console.warn("[bateaux] pas de son :", err);
    }
    return audio;
  }
  /** Le moteur : `regime` de 0 (ralenti) à 1 (à fond). */
  function moteur(regime: number, actif: boolean) {
    if (!actif && !audio) return;
    const a = sons();
    if (!a) return;
    const t = a.ctx.currentTime;
    a.osc.frequency.setTargetAtTime(48 + 95 * regime, t, 0.08);
    a.filtre.frequency.setTargetAtTime(380 + 1300 * regime, t, 0.1);
    a.moteur.gain.setTargetAtTime(actif ? 0.035 + 0.05 * regime : 0, t, 0.12);
  }
  /** L'eau le long de la coque : plus fort avec la vitesse. */
  function ruisseau(force: number) {
    if (force <= 0 && !audio) return;
    const a = sons();
    if (!a) return;
    a.eau.gain.setTargetAtTime(0.05 * sat(force), a.ctx.currentTime, 0.2);
  }

  // --- Le vent qu'on voit : des traits blancs qui filent autour du bateau ---------------------------
  const ventVu = new ParticleSystem("bateaux-vent", 90, scene);
  const ventIci = new Vector3();
  const ventDir = new Vector3(1, 0, 0);
  const ventHaut = new Vector3(0, 1, 0);
  const ventCote = new Vector3(0, 0, 1);
  ventVu.renderingGroupId = APRES_LA_MER;
  ventVu.particleTexture = tache;
  ventVu.emitter = ventIci;
  ventVu.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
  // Étirés dans le sens où ils filent : 2 à 5 m de long, quelques centimètres d'épaisseur.
  ventVu.minSize = 0.1;
  ventVu.maxSize = 0.16;
  ventVu.minScaleY = 18;
  ventVu.maxScaleY = 32;
  ventVu.minLifeTime = 1.1;
  ventVu.maxLifeTime = 2.1;
  ventVu.updateSpeed = 1 / 60;
  ventVu.gravity = Vector3.Zero();
  ventVu.addColorGradient(0, new Color4(1, 1, 1, 0));
  ventVu.addColorGradient(0.3, new Color4(1, 1, 1, 0.55));
  ventVu.addColorGradient(1, new Color4(1, 1, 1, 0));
  ventVu.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  ventVu.startPositionFunction = (_m, position) => {
    const a = (Math.random() - 0.5) * 70;
    const b = (Math.random() - 0.5) * 56;
    const h = 0.3 + Math.random() * 3.2;
    position.set(ventIci.x + ventDir.x * a + ventCote.x * b + ventHaut.x * h, ventIci.y + ventDir.y * a + ventCote.y * b + ventHaut.y * h, ventIci.z + ventDir.z * a + ventCote.z * b + ventHaut.z * h);
  };
  let ventVitesse = 10;
  ventVu.startDirectionFunction = (_m, direction) => {
    direction.copyFrom(ventDir).scaleInPlace(ventVitesse * (0.85 + Math.random() * 0.3));
  };
  ventVu.emitRate = 0;
  ventVu.start();

  // --- À chaque image ---------------------------------------------------------------------------------
  const pose: Pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const q = new Quaternion();
  const pos = new Vector3();
  const up = new Vector3();
  const nez = new Vector3();
  const droite = new Vector3();
  const inst = new Vector3();
  const w = new Vector3();
  const tmp = new Vector3();
  const tmpQ = new Quaternion();
  const Z = new Vector3(0, 0, 1);
  const versLocal = new Matrix();
  let capAvant: Vector3 | undefined;
  let hudAge = 0;
  let fov = 0;
  const houleDe = (v: Vue) => 0.055 * Math.sin(performance.now() / 1000 * 1.4 + v.phase) * (v.enEau ? 1 : 0);

  ctx.on("camera:reglage", (c) => {
    // La vitesse se sent : le champ s'ouvre un peu quand ça file.
    if (!vues.get(ctx.selfId)?.pilote) return;
    // Sauf quand on vise (clic droit du combat : champ resserré), on recule pour voir tout son
    // bateau, et la caméra reste dans l'axe (pas par-dessus l'épaule).
    if (c.fov < 0.7) return;
    c.fov += fov;
    c.epaule = 0;
    c.distance = undefined;
    c.recul = (c.recul ?? 1) * (aBord()?.sorte === "voilier" ? 1.9 : 1.45);
  });

  ctx.onFrame((dtMs) => {
    const dt = Math.min(0.1, dtMs / 1000);
    if (dt <= 0) return;
    /** Le vrai temps écoulé, pour mesurer des vitesses (même quand l'image a traîné). */
    const ecoule = Math.min(0.5, dtMs / 1000);
    commandes();
    const now = Date.now();
    const t = performance.now() / 1000;
    const cam = camera.globalPosition;
    const moi = vues.get(ctx.selfId);

    for (const v of vues.values()) {
      const p = ctx.pose(v.id, pose);
      if (!p) continue;
      pos.set(p.x, p.y, p.z);
      const vu = v.pilote || Vector3.DistanceSquared(pos, cam) < VISIBLE * VISIBLE;
      if (v.m.racine.isEnabled() !== vu) v.m.racine.setEnabled(vu);
      if (!vu) continue;
      haut(p.x, p.y, p.z, up);
      Z.rotateByQuaternionToRef(q.set(p.qx, p.qy, p.qz, p.qw).normalize(), tmp);
      cap(up, tmp, nez);
      Vector3.CrossToRef(up, nez, droite);

      // Sa vitesse et son lacet, lus dans sa pose (une téléportation ne compte pas).
      if (v.pilote && v.avant && Vector3.DistanceSquared(v.avant, pos) < (3 + 45 * ecoule) ** 2) {
        pos.subtractToRef(v.avant, inst).scaleInPlace(1 / ecoule);
        Vector3.LerpToRef(v.vitesse, inst, 1 - Math.exp(-12 * dt), v.vitesse);
        Vector3.CrossToRef(v.cap, nez, tmp);
        const tourne = Math.atan2(Vector3.Dot(tmp, up), Vector3.Dot(v.cap, nez)) / ecoule;
        v.lacet = approche(v.lacet, Math.max(-3, Math.min(3, tourne)), 8, dt);
      } else {
        v.vitesse.setAll(0);
        v.lacet = 0;
      }
      (v.avant ??= new Vector3()).copyFrom(pos);
      v.cap.copyFrom(nez);
      v.avance = Vector3.Dot(v.vitesse, nez);
      const monte = Vector3.Dot(v.vitesse, up);
      const alt = altitude(p.x, p.y, p.z);
      const enEau = !v.pilote || dansLEau(alt - 0.05);
      const barre = Math.max(-1, Math.min(1, v.lacet / 1.2));

      vent(p.x, p.y, p.z, now, w);
      v.force = w.length();
      v.auVent = angleAuVent(up, nez, w);
      const cote = Math.sign(v.auVent) || 1;
      const auVent = Math.abs(v.auVent);
      const hissee = v.pilote && v.sorte === "voilier" && bords.get(v.id)?.voile === true;

      // La gîte et l'assiette.
      const allant = sat(Math.abs(v.avance) / VITESSE_JET);
      let gite: number;
      let tangage: number;
      if (v.sorte === "voilier") {
        gite = hissee ? cote * 0.3 * v.force * polaire(auVent) ** 0.6 * (0.45 + 0.55 * sat(Math.abs(v.avance) / 6)) : 0;
        gite -= barre * 0.05;
        tangage = -0.03 * sat(v.avance / 9);
      } else {
        gite = -barre * 0.55 * sat(Math.abs(v.avance) / 7);
        tangage = enEau ? -0.17 * sat(v.avance / VITESSE_JET) : -Math.max(-0.5, Math.min(0.5, Math.atan2(monte, Math.max(5, v.avance)))) * 0.8;
      }
      const clapot = enEau ? 1 - 0.5 * allant : 0;
      gite += 0.035 * Math.sin(t * 1.1 + v.phase * 2) * clapot;
      tangage += 0.028 * Math.sin(t * 1.7 + v.phase) * clapot + 0.012 * Math.sin(t * 21 + v.phase) * allant * (enEau ? 1 : 0);
      v.gite = approche(v.gite, gite, 5, dt);
      v.tangage = approche(v.tangage, tangage, enEau ? 6 : 10, dt);

      // La maquette : sur l'eau, l'étrave vers son cap, penchée.
      const racine = v.m.racine;
      const houle = houleDe(v);
      racine.position.set(p.x + up.x * houle, p.y + up.y * houle, p.z + up.z * houle);
      Quaternion.RotationQuaternionFromAxisToRef(droite, up, nez, racine.rotationQuaternion!);
      Quaternion.RotationYawPitchRollToRef(0, v.tangage, v.gite, tmpQ);
      racine.rotationQuaternion!.multiplyInPlace(tmpQ);

      // Le gréement : la bôme sous le vent, d'autant plus ouverte qu'on s'éloigne du vent ; face
      // au vent, la voile faseye au milieu.
      if (v.m.greement && v.m.voile) {
        v.hissee = approche(v.hissee, hissee ? 1 : 0, 4, dt);
        const faseye = auVent < FACE_AU_VENT + 0.06;
        const bome = !hissee ? 0 : faseye ? cote * auVent * 0.4 + 0.07 * Math.sin(t * 11 + v.phase) : cote * Math.max(0.2, Math.min(1.45, auVent * 0.5));
        v.bome = approche(v.bome, bome, 4.5, dt);
        v.m.greement.rotation.y = v.bome;
        const creux = !hissee ? 0.25 : faseye ? 0.3 * Math.sin(t * 14 + v.phase) : -cote * (0.75 + 0.25 * v.force);
        v.creux = approche(v.creux, creux, faseye ? 14 : 6, dt);
        v.m.voile.scaling.x = Math.abs(v.creux) < 0.04 ? 0.04 : v.creux;
        v.m.voile.scaling.y = 0.045 + 0.955 * v.hissee;
        v.m.voile.scaling.z = 0.25 + 0.75 * v.hissee;
      }
      if (v.m.girouette) v.m.girouette.rotation.y = Math.atan2(Vector3.Dot(w, droite), Vector3.Dot(w, nez));
      if (v.m.barre) v.m.barre.rotation.y = approche(v.m.barre.rotation.y, v.sorte === "voilier" ? -barre * 0.5 : barre * 0.55, 10, dt);

      // L'eau qu'il remue.
      if (v.pilote) {
        const pres = Vector3.DistanceSquared(pos, cam) < 130 * 130;
        if (pres && !v.sillage) v.sillage = sillage(`bateaux-sillage-${v.id}`);
        if (pres && !v.gerbe) v.gerbe = gerbe(`bateaux-gerbe-${v.id}`);
        const ar = 0.3 - v.m.poupe;
        tmp.set(p.x + nez.x * ar, p.y + nez.y * ar, p.z + nez.z * ar);
        const fond = 0.06 - altitude(tmp.x, tmp.y, tmp.z);
        tmp.addInPlaceFromFloats(up.x * fond, up.y * fond, up.z * fond);
        if (v.sillage) {
          (v.sillage.emitter as Vector3).copyFrom(tmp);
          v.sillage.emitRate = pres && enEau ? sat((Math.abs(v.avance) - 0.6) / 2) * (14 + Math.abs(v.avance) * (v.sorte === "jetski" ? 7 : 5)) : 0;
        }
        if (v.gerbe) {
          (v.gerbe.emitter as Vector3).copyFrom(tmp);
          // Vers l'arrière et vers le haut, puis ça retombe.
          const force = 2.5 + v.avance * 0.3;
          v.gerbe.direction1.set((-nez.x * 0.5 + up.x - droite.x * 0.25) * force, (-nez.y * 0.5 + up.y - droite.y * 0.25) * force, (-nez.z * 0.5 + up.z - droite.z * 0.25) * force);
          v.gerbe.direction2.set((-nez.x * 0.9 + up.x * 1.4 + droite.x * 0.25) * force, (-nez.y * 0.9 + up.y * 1.4 + droite.y * 0.25) * force, (-nez.z * 0.9 + up.z * 1.4 + droite.z * 0.25) * force);
          v.gerbe.gravity.set(-up.x * 11, -up.y * 11, -up.z * 11);
          v.gerbe.emitRate = pres && enEau && v.sorte === "jetski" && v.avance > 3 ? v.avance * 7 : 0;
          // Il retombe dans l'eau : une grande éclaboussure.
          if (enEau && !v.enEau && monte < -1.5 && pres) {
            v.gerbe.manualEmitCount = 50;
            ctx.emit("son:jouer", { son: "atterrir", sur: v.id, volume: 0.8, hauteur: 0.7 });
          } else if (!enEau && v.enEau && pres) ctx.emit("son:jouer", { son: "saut", sur: v.id, volume: 0.5, hauteur: 0.8 });
        }
      }
      v.enEau = enEau;
      if (hissee !== (v.hissee > 0.5) && v.pilote && Math.abs(v.hissee - 0.5) > 0.45) ctx.emit("son:jouer", { son: "souffle", sur: v.id, volume: 0.5 });
    }

    // --- Nous, à bord : la caméra, le vent, les bruits, le tableau de bord.
    if (moi?.pilote) {
      // La caméra tourne avec le bateau (la souris garde la main par-dessus).
      const nous = moi.cap;
      haut(camera.target.x, camera.target.y, camera.target.z, up);
      if (capAvant) {
        Vector3.CrossToRef(capAvant, nous, tmp);
        const tourne = Math.atan2(Vector3.Dot(tmp, up), Vector3.Dot(capAvant, nous));
        if (Math.abs(tourne) < 0.5) camera.alpha -= tourne;
      }
      (capAvant ??= new Vector3()).copyFrom(nous);
      if (range > 0) {
        // On vient d'embarquer : elle vient se ranger derrière.
        range -= dt;
        Matrix.RotationAlignToRef(camera.upVector, Vector3.UpReadOnly, versLocal);
        Vector3.TransformNormalToRef(nous, versLocal, tmp);
        const voulu = Math.atan2(-tmp.z, -tmp.x);
        let ecart = voulu - camera.alpha;
        ecart -= Math.round(ecart / (2 * Math.PI)) * 2 * Math.PI;
        camera.alpha += ecart * Math.min(1, dt * 7);
        camera.beta += (1.25 - camera.beta) * Math.min(1, dt * 5);
      }
      const allant = sat(Math.abs(moi.avance) / VITESSE_JET);
      fov = approche(fov, 0.16 * allant * allant, 4, dt);

      const p = ctx.pose(ctx.selfId, pose);
      if (p) {
        haut(p.x, p.y, p.z, ventHaut);
        vent(p.x, p.y, p.z, now, w);
        const force = w.length();
        ventDir.copyFrom(w).scaleInPlace(1 / Math.max(1e-6, force));
        Vector3.CrossToRef(ventHaut, ventDir, ventCote);
        ventIci.set(p.x, p.y, p.z);
        ventVitesse = 9 + 9 * force;
        ventVu.emitRate = 5 + 16 * force;
      }
      moteur(moi.sorte === "jetski" ? sat(0.75 * allant + 0.25 * Math.max(0, entree.gaz)) : 0, moi.sorte === "jetski");
      ruisseau(moi.enEau ? sat(Math.abs(moi.avance) / 12) : 0);
    } else {
      capAvant = undefined;
      fov = approche(fov, 0, 4, dt);
      if (ventVu.emitRate !== 0) ventVu.emitRate = 0;
    }

    // Le texte et la rose : quelques fois par seconde suffisent.
    if ((hudAge -= dt) > 0) return;
    hudAge = 0.1;
    const soi = ctx.pose(ctx.selfId, pose);
    if (!moi?.pilote) {
      if (!bord.hidden) bord.hidden = true;
      // Un bateau libre à portée ?
      proche = undefined;
      if (soi && altitude(soi.x, soi.y, soi.z) < 12) {
        let mieux = PORTEE;
        for (const v of vues.values()) {
          if (v.pilote) continue;
          const b = transforms.get(v.id);
          if (!b) continue;
          const d = Math.hypot(b.x - soi.x, b.y - soi.y, b.z - soi.z);
          if (d < mieux) {
            mieux = d;
            proche = { id: v.id, sorte: v.sorte };
          }
        }
      }
      if (action.hidden !== !proche) action.hidden = !proche;
      if (proche) ecrit(action, `E : embarquer sur ${NOMS[proche.sorte]}`);
      return;
    }
    if (!action.hidden) action.hidden = true;
    if (bord.hidden) bord.hidden = false;
    if (!soi) return;
    const voilier = moi.sorte === "voilier";
    const hissee = aBord()?.voile === true;
    const noeuds = Math.abs(moi.avance) * NOEUDS;
    ecrit(elVitesse, `${noeuds < 10 ? noeuds.toFixed(1).replace(".", ",") : Math.round(noeuds)} nd`);
    ecrit(elAllure, voilier && hissee ? allure(moi.auVent) : "");
    ecrit(elVentTexte, voilier ? `Vent ${Math.round(moi.force * VENT_NOEUDS)} nd${moi.auVent > 0 ? ", de tribord" : ", de bâbord"}` : "");
    const deg = (rad: number) => ((rad * 180) / Math.PI).toFixed(1);
    elVent.setAttribute("transform", `rotate(${deg(moi.auVent)})`);
    elVent.style.display = voilier ? "" : "none";
    elBome.style.display = voilier && hissee ? "" : "none";
    elBome.setAttribute("transform", `rotate(${deg(-moi.bome)} 0 -5)`);
    elBome.setAttribute("stroke", aBord()?.teinte ?? "#e4572e");

    // Le cap à tenir : le Caillou à l'aller, l'île au retour.
    haut(soi.x, soi.y, soi.z, up);
    const duNord = Math.acos(Math.max(-1, Math.min(1, up.y))) * P.rayon;
    const versLIle = tour?.etat === "caillou" || (!tour && duNord > DEMI_TOUR * 0.6);
    // Le pôle visé, vu d'ici : sa direction à l'horizontale.
    const sens = versLIle ? 1 : -1;
    tmp.set(-up.x * up.y * sens, (1 - up.y * up.y) * sens, -up.z * up.y * sens);
    const reste = versLIle ? duNord : DEMI_TOUR - duNord;
    if (tmp.lengthSquared() > 1e-8) {
      Vector3.CrossToRef(up, moi.cap, droite);
      elCible.style.display = "";
      elCible.setAttribute("transform", `rotate(${deg(Math.atan2(Vector3.Dot(tmp, droite), Vector3.Dot(tmp, moi.cap)))})`);
    } else elCible.style.display = "none";
    ecrit(elCibleTexte, `★ ${versLIle ? "L'île" : "Le Caillou"} : ${Math.max(0, Math.round((reste - (versLIle ? 280 : 12)) / 10) * 10)} m`);
    ecrit(elChrono, tour ? `⏱ ${chrono(now - tour.debut)}${tour.etat === "caillou" ? " · retour" : ""}` : "");

    let conseil = "";
    if (voilier && !hissee) conseil = "Z : hisser la voile";
    else if (voilier && Math.abs(moi.auVent) < FACE_AU_VENT + 0.05) conseil = "Face au vent : la voile faseye. Abats (Q ou D) !";
    else if (!moi.enEau && Math.abs(moi.avance) < 2 && altitude(soi.x, soi.y, soi.z) > 0.6) conseil = "Échoué : pousse-le vers l'eau (Z ou S)";
    ecrit(elConseil, conseil);
    ecrit(elTouches, voilier ? "Q D : barre · Z : hisser, ramer · S : affaler, reculer · E : débarquer" : "Z : gaz · S : frein · Q D : guidon · Espace : saut · E : débarquer");
  });
}
