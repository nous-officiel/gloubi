import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { Color3, DynamicTexture, Matrix, MeshBuilder, Quaternion, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";
import policeUrl from "./assets/kalam-bold.woff2?url";
import { dessinerEtiquettes, dessinerFond, dessinerTableau, ETQ_H, ETQ_L, signature, TAB_H, TAB_L, type AppelAuTableau } from "./tableau.js";
import type { EntreeJournal } from "./types.js";

/**
 * Le patching se fait en 3D, comme sur une vraie baie de brassage : clique
 * sur le jack d'une ligne qui sonne pour en sortir un cordon, puis sur le
 * jack du poste pour le brancher (clic droit pour rendre le cordon). Qui
 * demande quoi n'est pas au HUD : c'est écrit sur le tableau blanc posé à côté
 * du standard (dessiné ici, voir tableau.ts). Le serveur valide tout.
 *
 * Constantes partagées avec server.ts (DESK, POSTS, BOARD_SIZE, TILT, PATIENCE) : si tu en changes une,
 * change-la des deux côtés.
 */

const DESK = { x: 5, z: -6 };
const RANGE = 4.5;
const POSTS = [
  "Clamart-3140",
  "Bagnolet-208",
  "Vaugirard-771",
  "Sète-45",
  "Évian-112",
  "Chaumont-909",
  "Argenteuil-555",
  "Roanne-12",
];

/** La surface blanche du tableau (m), et l'épaisseur du panneau. */
const BOARD_SIZE = { w: 1.9, h: 1.3, sz: 0.035 };
/** Patience d'un abonné (s) : la jauge du tableau est pleine à cette valeur. */
const PATIENCE_S = 45;
/** Inclinaison du plateau de la baie (rad), et sa taille. */
const TILT = 0.5;
const PLATEAU = { largeur: 2.8, profondeur: 0.95 };
/** Au-delà, on ne redessine pas le tableau (personne ne le lit) : il se met à jour en approchant. */
const LECTURE_MAX = 45;

type Jack = { kind: string; index: number };

// Sons (paramètres ZzFX, joués par le plugin son) : la sonnerie répète le
// coup de marteau sur la cloche (repeatTime serré + bruit d'attaque).
// Sons du plugin son (de vrais enregistrements, au même volume que le reste du jeu).
const SONNERIE = "sonnerie";
const CLAC = "clic";
const FICHE = "fiche";
const COUP_NET = "raccroche";

/** Re-sonnerie : délai entre deux « dring-dring » sur une ligne qui attend. */
const RING_EVERY_MS = 5_000;

export default function setup(ctx: ClientContext) {
  const calls = ctx.component("switchboardCall");
  const jacksView = ctx.component("switchboardJack");
  const cordsView = ctx.component("switchboardCord");
  const transforms = ctx.component("transform");

  // ---------- retour textuel (toasts) ----------
  const toast = document.createElement("div");
  toast.style.cssText =
    "position:absolute;top:12px;left:50%;transform:translateX(-50%);max-width:60%;padding:6px 14px;border-radius:6px;" +
    "background:rgba(26,16,8,.85);color:#f3e5c0;font:14px Georgia,serif;transition:opacity .5s;opacity:0;text-align:center";
  ctx.ui.appendChild(toast);

  let hideAt = 0;
  const say = (text: string, ok = true) => {
    const n = { texte: text, icone: "📞", ton: ok ? ("neutre" as const) : ("alerte" as const), duree: ok ? 4 : 5, vue: false };
    ctx.emit("ecran:notif", n); // rangée à droite par le plugin ecran, s'il est là
    if (n.vue) return;
    toast.textContent = text;
    toast.style.border = ok ? "1px solid #c9a227" : "1px solid #a03030";
    toast.style.opacity = "1";
    hideAt = performance.now() + (ok ? 3000 : 4500);
  };

  ctx.onMessage<{ text: string; total?: number }>("welcome", ({ text }) => say(text));
  ctx.onMessage<{ ok: boolean; text: string }>("feedback", ({ ok, text }) => {
    say(text, ok);
    if (ok) joue(FICHE, 0.8);
  });

  // ---------- sons (via le plugin son) ----------
  const joue = (son: string, volume = 1, sur?: string) => ctx.emit("son:jouer", { son, volume, sur });

  // Un « ding-dong » : la sonnerie part du jack de la ligne qui sonne.
  const sonne = (line = [...calls.entries()].map(([, c]) => c.line)[0]) => {
    const sur = line !== undefined ? jackByLine.get(line) : undefined;
    joue(SONNERIE, 0.6, sur);
  };
  let lastRingAt = 0;
  let prevHeldLine: number | null = null;

  // Les annonces ne disent que la ligne : qui demande quoi se lit au tableau.
  ctx.onMessage<{ line: number }>("ring", ({ line }) => {
    lastRingAt = performance.now();
    sonne(line);
  });
  ctx.onMessage<{ line: number; ok: boolean }>("hangup", ({ line, ok }) => {
    if (!ok) joue(COUP_NET, 0.8, jackByLine.get(line));
  });

  // ---------- HUD : score, indice, étiquette (rien sur le routage) ----------
  const hud = document.createElement("div");
  hud.style.cssText =
    "position:absolute;top:12px;right:12px;padding:6px 12px;border-radius:6px;background:rgba(26,16,8,.7);" +
    "color:#f3e5c0;font:13px Georgia,serif;text-align:right";
  ctx.ui.appendChild(hud);

  const hint = document.createElement("div");
  hint.style.cssText =
    "position:absolute;bottom:12px;left:50%;transform:translateX(-50%);padding:6px 12px;border-radius:6px;" +
    "background:rgba(26,16,8,.7);color:#f3e5c0;font:13px Georgia,serif;opacity:0;transition:opacity .3s";
  ctx.ui.appendChild(hint);

  const tooltip = document.createElement("div");
  tooltip.style.cssText =
    "position:absolute;padding:4px 10px;border-radius:5px;background:rgba(26,16,8,.9);border:1px solid #c9a227;" +
    "color:#f3e5c0;font:13px Georgia,serif;pointer-events:none;display:none";
  ctx.ui.appendChild(tooltip);
  // Rangés par le plugin ecran : le score dans « En cours », l'indice en zone d'action.
  ctx.emit("ecran:placer", { el: hud, zone: "encours" });
  ctx.emit("ecran:placer", { el: hint, zone: "action" });

  // ---------- état du monde standard, réconcilié à chaque image ----------
  const jackById = new Map<string, Jack>();
  const jackByLine = new Map<number, string>();
  const jackByDest = new Map<number, string>();
  const tubes = new Map<string, { mesh: Mesh; key: string }>();
  let cordMaterial: StandardMaterial | undefined;

  const jackPos = (entity: string, out: Vector3) => {
    const t = transforms.get(entity);
    if (t) out.set(t.x, t.y + 0.06, t.z);
    return out;
  };

  const rebuildTube = (entity: string, cord: { line: number; dest: number; plugged: boolean }) => {
    const lineJack = jackByLine.get(cord.line);
    if (!lineJack) return;
    const a = jackPos(lineJack, new Vector3());
    const b = new Vector3();
    if (cord.plugged) {
      const destJack = jackByDest.get(cord.dest);
      if (!destJack) return;
      jackPos(destJack, b);
    } else {
      b.copyFrom(a).addInPlaceFromFloats(0.34, -0.5, 0.28); // le bout libre pend
    }
    const steps = 10;
    const path: Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = Vector3.Lerp(a, b, t);
      p.y -= 0.16 * Math.sin(Math.PI * t); // le câble s'affaisse au milieu
      path.push(p);
    }
    if (!cordMaterial) {
      cordMaterial = new StandardMaterial("standard-cord-mat", ctx.scene);
      cordMaterial.diffuseColor = cordMaterial.diffuseColor.set(0.09, 0.07, 0.05);
    }
    const key = `${cord.line}:${cord.dest}:${cord.plugged}`;
    tubes.get(entity)?.mesh.dispose();
    const mesh = MeshBuilder.CreateTube(`standard-cord-${entity}`, { path, radius: 0.022, tessellation: 6 }, ctx.scene);
    mesh.material = cordMaterial;
    tubes.set(entity, { mesh, key });
  };

  const reconcile = () => {
    jackById.clear();
    jackByLine.clear();
    jackByDest.clear();
    for (const [entity, jack] of jacksView.entries()) {
      jackById.set(entity, jack);
      if (jack.kind === "line") jackByLine.set(jack.index, entity);
      else if (jack.kind === "dest") jackByDest.set(jack.index, entity);
    }

    const seen = new Set<string>();
    for (const [entity, cord] of cordsView.entries()) {
      seen.add(entity);
      const key = `${cord.line}:${cord.dest}:${cord.plugged}`;
      const tube = tubes.get(entity);
      if (!tube || tube.key !== key) rebuildTube(entity, cord);
    }
    for (const [entity, tube] of tubes) {
      if (!seen.has(entity)) {
        tube.mesh.dispose();
        tubes.delete(entity);
      }
    }
  };

  // ---------- interaction : viser et cliquer les jacks ----------
  let heldLine: number | null = null;
  let ringing = new Set<number>();
  let downAt: { x: number; y: number } | null = null;

  const HALF_JACK_PX = 28;
  const screenPos = (entity: string): { x: number; y: number } | null => {
    const t = transforms.get(entity);
    if (!t) return null;
    const v = Vector3.Project(
      new Vector3(t.x, t.y, t.z),
      Matrix.Identity(),
      ctx.scene.getTransformMatrix(),
      ctx.camera.viewport.toGlobal(ctx.engine.getRenderWidth(), ctx.engine.getRenderHeight()),
    );
    return { x: v.x, y: v.y };
  };

  const jackUnder = (x: number, y: number): { entity: string; jack: Jack } | null => {
    // Seuls les jacks du standard sont testés (pas toute la scène).
    const hit = ctx.scene.pick(x, y, (mesh) => jackById.has(mesh.name.slice(6)) && mesh.name.startsWith("shape-"));
    const id = hit?.pickedMesh?.name.slice("shape-".length) ?? "";
    const exact = jackById.get(id);
    if (exact) return { entity: id, jack: exact };
    // Les jacks sont petits : on tolère un clic à côté (le plus proche à l'écran).
    let best: { entity: string; jack: Jack; d: number } | null = null;
    for (const [entity, jack] of jackById) {
      const sp = screenPos(entity);
      if (!sp) continue;
      const d = Math.hypot(sp.x - x, sp.y - y);
      if (d <= HALF_JACK_PX && (!best || d < best.d)) best = { entity, jack, d };
    }
    return best ? { entity: best.entity, jack: best.jack } : null;
  };

  ctx.canvas.addEventListener("pointerdown", (e) => {
    try {
      downAt = { x: e.clientX, y: e.clientY };
    } catch {
      /* hors surveillance */
    }
  });
  ctx.canvas.addEventListener("pointerup", (e) => {
    try {
      if (!downAt) return;
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
      downAt = null;
      if (moved > 6) return; // c'était un tour de caméra, pas un clic
      const hit = jackUnder(e.clientX, e.clientY);
      if (!hit) return;
      if (hit.jack.kind === "line") {
        if (heldLine !== null) ctx.send("cancel", {});
        ctx.send("grab", { line: hit.jack.index });
      } else if (hit.jack.kind === "dest" && heldLine !== null) {
        ctx.send("plug", { dest: hit.jack.index });
      }
    } catch {
      /* hors surveillance */
    }
  });
  ctx.canvas.addEventListener("contextmenu", (e) => {
    try {
      if (heldLine !== null) {
        e.preventDefault();
        ctx.send("cancel", {});
      }
    } catch {
      /* hors surveillance */
    }
  });
  // Le survol : on garde la dernière position de la souris, et on cherche le jack au plus une
  // fois par image (dans onFrame), seulement près du standard. Un pick par pointermove coûtait
  // plus d'une milliseconde par image quand la souris bouge vite.
  let survol: { x: number; y: number } | null = null;
  ctx.canvas.addEventListener("pointermove", (e) => {
    survol = { x: e.clientX, y: e.clientY };
  });
  ctx.canvas.addEventListener("pointerleave", () => {
    survol = null;
    tooltip.style.display = "none";
  });
  const majSurvol = (pres: boolean) => {
    if (!pres) tooltip.style.display = "none";
    const s = survol;
    survol = null;
    if (!s || !pres) return;
    const hit = jackUnder(s.x, s.y);
    if (!hit) {
      tooltip.style.display = "none";
      return;
    }
    let text: string;
    if (hit.jack.kind === "line") {
      text = ringing.has(hit.jack.index)
        ? `Ligne ${hit.jack.index} — sonne ! Clic : sortir un cordon`
        : `Ligne ${hit.jack.index} — silence`;
    } else {
      text =
        heldLine !== null
          ? `${POSTS[hit.jack.index] ?? "?"} — clic : brancher le cordon`
          : `${POSTS[hit.jack.index] ?? "?"}`;
    }
    tooltip.textContent = text;
    tooltip.style.display = "block";
    tooltip.style.left = `${s.x + 14}px`;
    tooltip.style.top = `${s.y + 10}px`;
  };

  // ---------- le tableau blanc : qui demande quoi, écrit au feutre ----------
  // Une seule texture, redessinée seulement quand ce qu'elle dit change (une fois par seconde
  // au plus, pour la jauge de patience) et seulement si on est assez près pour la lire.
  const boardsView = ctx.component("switchboardBoard");
  const players = ctx.component("player");
  type Tableau = { id: string; plan: Mesh; tex: DynamicTexture; mat: StandardMaterial; pose: string };
  let tab: Tableau | undefined;
  let fond: HTMLCanvasElement | undefined;
  let dessine = ""; // signature du dernier dessin ("" : à refaire)
  let journalBrut = "";
  let journal: EntreeJournal[] = [];
  let premierDessin = true;

  // La police du feutre (embarquée, 21 Ko) : on redessine quand elle est là.
  try {
    const police = new FontFace("Kalam", `url(${policeUrl})`, { weight: "700" });
    document.fonts.add(police);
    police.load().then(
      () => {
        dessine = "";
        etiquettes();
      },
      () => undefined,
    );
  } catch {
    /* pas de FontFace : l'écriture manuscrite du système fera l'affaire */
  }

  const creerTableau = (id: string): Tableau => {
    const plan = MeshBuilder.CreatePlane(`standard-tableau-${id}`, { width: BOARD_SIZE.w, height: BOARD_SIZE.h }, ctx.scene);
    const tex = new DynamicTexture(`standard-tableau-tex-${id}`, { width: TAB_L, height: TAB_H }, ctx.scene, true);
    tex.anisotropicFilteringLevel = 8; // lisible de biais
    const mat = new StandardMaterial(`standard-tableau-mat-${id}`, ctx.scene);
    // Éclairé comme le reste du décor, plus un fond d'émission pour qu'on le lise encore la nuit.
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.38, 0.38, 0.38);
    mat.specularColor = new Color3(0.06, 0.06, 0.06);
    plan.material = mat;
    plan.isPickable = false;
    plan.rotationQuaternion = new Quaternion();
    return { id, plan, tex, mat, pose: "" };
  };
  const detruireTableau = () => {
    if (!tab) return;
    tab.plan.dispose();
    tab.tex.dispose();
    tab.mat.dispose();
    tab = undefined;
  };
  boardsView.onRemove((_b, id) => {
    if (tab?.id === id) detruireTableau();
  });

  const demiTour = Quaternion.FromEulerAngles(0, Math.PI, 0);
  const decalage = new Vector3();
  const tableau = () => {
    let id: string | undefined;
    let brut = "";
    for (const [bid, b] of boardsView.entries()) {
      id = bid;
      brut = b.journal;
    }
    if (!id) return detruireTableau();
    if (tab && tab.id !== id) detruireTableau();
    tab ??= creerTableau(id);
    const t = transforms.get(id);
    if (!t) return;

    // Collé sur la face +z du panneau (côté salle), retourné pour se lire de face. Figé : il ne bouge pas.
    const pose = `${t.x},${t.y},${t.z},${t.qx},${t.qy},${t.qz},${t.qw}`;
    if (pose !== tab.pose) {
      tab.pose = pose;
      tab.plan.unfreezeWorldMatrix();
      const q = tab.plan.rotationQuaternion!;
      q.set(t.qx, t.qy, t.qz, t.qw).normalize();
      new Vector3(0, 0, BOARD_SIZE.sz / 2 + 0.004).rotateByQuaternionToRef(q, decalage);
      tab.plan.position.set(t.x + decalage.x, t.y + decalage.y, t.z + decalage.z);
      q.multiplyInPlace(demiTour);
      tab.plan.computeWorldMatrix(true);
      tab.plan.freezeWorldMatrix();
    }

    if (brut !== journalBrut) {
      journalBrut = brut;
      try {
        const lu: unknown = JSON.parse(brut || "[]");
        journal = Array.isArray(lu) ? (lu as EntreeJournal[]) : [];
      } catch {
        journal = [];
      }
    }

    const me = transforms.get(ctx.selfId);
    if (me && Math.hypot(me.x - t.x, me.z - t.z) > LECTURE_MAX && dessine) return;

    const tenus = new Map<number, string>();
    for (const [, cord] of cordsView.entries()) tenus.set(cord.line, players.get(cord.holder)?.name ?? "quelqu'un");
    const appels: AppelAuTableau[] = [];
    for (const [, c] of calls.entries()) {
      appels.push({ line: c.line, caller: c.caller, city: c.city, dest: c.dest, reste: c.reste ?? PATIENCE_S, cordon: tenus.get(c.line) });
    }
    appels.sort((a, b) => a.line - b.line);

    const sig = signature(appels, journal);
    if (sig === dessine) return;
    // Un nouvel appel ou un nouveau dénouement s'écrit : petit crissement de feutre (pas la jauge).
    const avant = dessine;
    dessine = sig;
    if (!premierDessin && avant && sig.replace(/"reste":\d+/g, "") !== avant.replace(/"reste":\d+/g, "")) joue("ecriture", 0.35, id);
    premierDessin = false;

    if (!fond) {
      fond = document.createElement("canvas");
      fond.width = TAB_L;
      fond.height = TAB_H;
      dessinerFond(fond.getContext("2d")!);
    }
    const g = tab.tex.getContext() as unknown as CanvasRenderingContext2D;
    dessinerTableau(g, fond, appels, journal, PATIENCE_S);
    tab.tex.update();
  };

  // ---------- les étiquettes de la baie : numéros de ligne et noms des postes ----------
  // Un plan posé sur le plateau incliné, dessiné une fois (transparent hors des bandes ivoire).
  const etqTex = new DynamicTexture("standard-etiquettes", { width: ETQ_L, height: ETQ_H }, ctx.scene, true);
  etqTex.hasAlpha = true;
  etqTex.anisotropicFilteringLevel = 8;
  const etqMat = new StandardMaterial("standard-etiquettes-mat", ctx.scene);
  etqMat.diffuseTexture = etqTex;
  etqMat.emissiveColor = new Color3(0.14, 0.12, 0.1);
  etqMat.specularColor = Color3.Black();
  const etq = MeshBuilder.CreatePlane("standard-etiquettes", { width: PLATEAU.largeur, height: PLATEAU.profondeur }, ctx.scene);
  etq.material = etqMat;
  etq.isPickable = false;
  {
    // Même géométrie que le plateau côté serveur (onBoard) : un cran au-dessus de sa face.
    const dy = 0.068;
    etq.position.set(DESK.x, 1.78 + dy * Math.cos(TILT), DESK.z + 0.25 + dy * Math.sin(TILT));
    const versLeHaut = new Vector3(0, Math.sin(TILT), -Math.cos(TILT)); // haut du dessin : le fond du plateau
    // FromLookDirectionLH oriente le -z local (la face visible du plan) vers ce vecteur : le dessus du plateau.
    const dessus = new Vector3(0, Math.cos(TILT), Math.sin(TILT));
    etq.rotationQuaternion = Quaternion.FromLookDirectionLH(dessus, versLeHaut);
    etq.computeWorldMatrix(true);
    etq.freezeWorldMatrix();
  }
  const etiquettes = () => {
    dessinerEtiquettes(etqTex.getContext() as unknown as CanvasRenderingContext2D, {
      largeur: PLATEAU.largeur,
      profondeur: PLATEAU.profondeur,
      pas: 0.3,
      lignes: 6,
      ligneZ: -0.37,
      postes: POSTS,
      posteZ: 0.385,
    });
    etqTex.update();
  };
  etiquettes();

  // ---------- boucle d'affichage ----------
  ctx.onFrame(() => {
    reconcile();

    if (hideAt && performance.now() > hideAt) {
      toast.style.opacity = "0";
      hideAt = 0;
    }

    ringing = new Set();
    for (const [, c] of calls.entries()) ringing.add(c.line);
    heldLine = null;
    const cordLines = new Set<number>();
    for (const [, cord] of cordsView.entries()) {
      cordLines.add(cord.line);
      if (cord.holder === ctx.selfId && !cord.plugged) heldLine = cord.line;
    }

    tableau();

    // Un cordon qui sort de son jack : « clac ».
    if (heldLine !== null && prevHeldLine === null) joue(CLAC, 0.7);
    prevHeldLine = heldLine;

    // Une ligne sonne toujours sans cordon sorti : on re-sonne régulièrement.
    const attendSansCordon = [...ringing].some((line) => !cordLines.has(line));
    if (attendSansCordon && performance.now() - lastRingAt > RING_EVERY_MS) {
      lastRingAt = performance.now();
      sonne();
    }

    const points = ctx.component("operatorScore").get(ctx.selfId)?.points ?? 0;
    const texteHud = `${points} appel${points > 1 ? "s" : ""} patché${points > 1 ? "s" : ""}`;
    if (hud.textContent !== texteHud) hud.textContent = texteHud;

    const me = transforms.get(ctx.selfId);
    const near = !!me && Math.hypot(me.x - DESK.x, me.z - DESK.z) <= RANGE;
    hud.hidden = points === 0 && !near; // pas de « 0 appel patché » loin du standard
    hint.textContent =
      heldLine !== null
        ? `Cordon en main sur la ligne ${heldLine} — clique le poste demandé (clic droit pour rendre)`
        : near && ringing.size
          ? "Lis le tableau blanc : clique la ligne qui sonne, puis le poste demandé"
          : near
            ? "Le standard est silencieux… pour l'instant"
            : "";
    hint.style.opacity = hint.textContent ? "1" : "0";
    hint.hidden = !hint.textContent;
    majSurvol(near);
  });
}
