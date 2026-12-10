import type { ClientContext } from "@gloubi/client/context";
import { Matrix, MeshBuilder, StandardMaterial, Vector3, type Mesh } from "@babylonjs/core";

/**
 * Le patching se fait en 3D, comme sur une vraie baie de brassage : clique
 * sur le jack d'une ligne qui sonne pour en sortir un cordon, puis sur le
 * jack du poste pour le brancher (clic droit pour rendre le cordon). Le
 * carnet à gauche rappelle qui demande quoi ; le serveur valide tout.
 *
 * Constantes partagées avec server.ts (DESK, POSTS) : si tu en changes une,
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

type Jack = { kind: string; index: number };

// Sons (paramètres ZzFX, joués par le plugin son) : la sonnerie répète le
// coup de marteau sur la cloche (repeatTime serré + bruit d'attaque).
const SONNERIE = [1.1, 0, 1120, 0.002, 0.22, 0.2, 1, 1.9, 0, 0, 0, 0, 0.05, 0.7, 0, 0.1];
const CLAC = [0.5, 0, 520, 0, 0.008, 0.05, 0, 1, 0, 0, 0, 0, 0, 0.5];
const FICHE = [0.6, 0, 890, 0, 0.012, 0.09, 1, 1, 0, 0, 340, 0.06, 0, 0.3];
const COUP_NET = [0.7, 0, 190, 0, 0.015, 0.12, 3, 1, 0, 0, 0, 0, 0, 0.8];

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
  const joue = (son: number[], volume = 1, sur?: string) => ctx.emit("son:jouer", { son, volume, sur });

  // Un « dring-dring » : la sonnerie part du jack de la ligne qui sonne.
  const sonne = () => {
    const line = [...calls.entries()].map(([, c]) => c.line)[0];
    const sur = line !== undefined ? jackByLine.get(line) : undefined;
    joue(SONNERIE, 0.9, sur);
    setTimeout(() => joue(SONNERIE, 0.9, sur), 380);
  };
  let lastRingAt = 0;
  let prevHeldLine: number | null = null;

  ctx.onMessage<{ text: string }>("ring", ({ text }) => {
    say(text);
    lastRingAt = performance.now();
    sonne();
  });
  ctx.onMessage<{ text: string }>("hangup", ({ text }) => {
    say(text, false);
    joue(COUP_NET, 0.8);
  });

  // ---------- HUD : score, appels en attente, carnet, indice, étiquette ----------
  const hud = document.createElement("div");
  hud.style.cssText =
    "position:absolute;top:12px;right:12px;padding:6px 12px;border-radius:6px;background:rgba(26,16,8,.7);" +
    "color:#f3e5c0;font:13px Georgia,serif;text-align:right";
  ctx.ui.appendChild(hud);

  const carnet = document.createElement("div");
  carnet.style.cssText =
    "position:absolute;top:52px;right:12px;padding:6px 12px;border-radius:6px;background:rgba(26,16,8,.7);" +
    "color:#f3e5c0;font:13px Georgia,serif;white-space:pre-line;text-align:right";
  ctx.ui.appendChild(carnet);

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
  // Souris capturée (pointer lock, voir le plugin caméra) : clientX/clientY restent
  // figés au point de capture. On vise alors le centre de l'écran, comme le viseur
  // du plugin combat ; sans capture, la position du pointeur reste ce qu'elle était.
  const verrouille = () => document.pointerLockElement === ctx.canvas;
  const pointeur = (e: { clientX: number; clientY: number }) =>
    verrouille()
      ? { x: ctx.engine.getRenderWidth() / 2, y: ctx.engine.getRenderHeight() / 2 }
      : { x: e.clientX, y: e.clientY };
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
    const hit = ctx.scene.pick(x, y, (mesh) => mesh.name.startsWith("shape-"));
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
      if (moved > 6 && !verrouille()) return; // c'était un tour de caméra, pas un clic
      const p = pointeur(e);
      const hit = jackUnder(p.x, p.y);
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
  ctx.canvas.addEventListener("pointermove", (e) => {
    try {
      const p = pointeur(e);
      const hit = jackUnder(p.x, p.y);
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
      tooltip.style.left = `${verrouille() ? window.innerWidth / 2 : e.clientX + 14}px`;
      tooltip.style.top = `${verrouille() ? window.innerHeight / 2 + 18 : e.clientY + 10}px`;
    } catch {
      /* hors surveillance */
    }
  });

  // ---------- boucle d'affichage ----------
  ctx.onFrame(() => {
    reconcile();

    if (hideAt && performance.now() > hideAt) {
      toast.style.opacity = "0";
      hideAt = 0;
    }

    const lines: { line: number; dest: string; caller: string; city: string }[] = [];
    ringing = new Set();
    for (const [, c] of calls.entries()) {
      lines.push({ line: c.line, dest: c.dest, caller: c.caller, city: c.city });
      ringing.add(c.line);
    }
    heldLine = null;
    const cordLines = new Set<number>();
    for (const [, cord] of cordsView.entries()) {
      cordLines.add(cord.line);
      if (cord.holder === ctx.selfId && !cord.plugged) heldLine = cord.line;
    }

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
    hud.textContent = `${points} appel${points > 1 ? "s" : ""} patché${points > 1 ? "s" : ""}`;

    carnet.textContent = lines.length
      ? lines.map((c) => `☎ L${c.line} → ${c.dest}\n   ${c.caller} (${c.city})`).join("\n")
      : "☎ Silence, ça respire";

    const me = transforms.get(ctx.selfId);
    const near = !!me && Math.hypot(me.x - DESK.x, me.z - DESK.z) <= RANGE;
    hint.textContent =
      heldLine !== null
        ? `Cordon en main sur la ligne ${heldLine} — clique le poste demandé (clic droit pour rendre)`
        : near && lines.length
          ? "Clique un jack qui sonne pour sortir un cordon, puis le poste demandé"
          : near
            ? "Le standard est silencieux… pour l'instant"
            : "";
    hint.style.opacity = hint.textContent ? "1" : "0";
  });
}
