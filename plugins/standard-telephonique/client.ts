import type { ClientContext } from "@gloubi/client/context";

/**
 * Le pupitre du standardiste : HUD (appels en attente, score), panneau avec
 * les lignes qui sonnent à gauche et les postes à droite, un clic sur la
 * ligne, un clic sur le poste, et le câble part. Constantes partagées avec
 * server.ts (DESK, POSTS) : si tu en changes une, change-la des deux côtés.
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

const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const calls = ctx.component("switchboardCall");
  const transforms = ctx.component("transform");

  // ---------- toast de retour (feedback, hangup, ring, bienvenue) ----------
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
  ctx.onMessage<{ text: string }>("ring", ({ text }) => say(text));
  ctx.onMessage<{ text: string }>("hangup", ({ text }) => say(text, false));
  ctx.onMessage<{ ok: boolean; text: string }>("feedback", ({ ok, text }) => say(text, ok));

  // ---------- HUD : score + appels en attente ----------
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

  // ---------- le pupitre ----------
  const panel = document.createElement("div");
  panel.style.cssText =
    "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:min(640px,92vw);padding:14px 18px;display:none;" +
    "background:#2b1d12;border:3px solid #c9a227;border-radius:10px;color:#f3e5c0;font:14px Georgia,serif;box-shadow:0 8px 30px rgba(0,0,0,.6)";
  panel.innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #c9a22766;padding-bottom:6px;margin-bottom:8px">' +
    '<span style="font-variant:small-caps;letter-spacing:2px;font-size:17px">Standard — PTT</span>' +
    '<span data-score style="color:#c9a227"></span></div>' +
    '<div style="display:flex;gap:16px"><div data-lines style="flex:1.4"></div>' +
    '<div data-posts style="flex:1;border-left:1px solid #c9a22766;padding-left:14px"></div></div>' +
    '<div data-note style="margin-top:8px;font-size:12px;color:#c9b08a"></div>';
  ctx.ui.appendChild(panel);
  panel.style.pointerEvents = "auto";

  const linesBox = panel.querySelector<HTMLElement>("[data-lines]")!;
  const postsBox = panel.querySelector<HTMLElement>("[data-posts]")!;
  const noteEl = panel.querySelector<HTMLElement>("[data-note]")!;
  const scoreEl = panel.querySelector<HTMLElement>("[data-score]")!;

  postsBox.innerHTML = '<div style="margin-bottom:6px;font-variant:small-caps;color:#c9b08a">Postes</div>';
  const postButtons = new Map<string, HTMLButtonElement>();
  for (const post of POSTS) {
    const b = document.createElement("button");
    b.textContent = post;
    b.style.cssText =
      "display:block;width:100%;margin:3px 0;padding:4px 8px;text-align:left;cursor:pointer;border-radius:4px;" +
      "background:#3a2a1a;border:1px solid #c9a22755;color:#f3e5c0;font:13px Georgia,serif";
    b.addEventListener("click", () => {
      if (selectedLine === null) {
        noteEl.textContent = "Clique d'abord sur une ligne qui sonne, à gauche.";
        return;
      }
      ctx.send("patch", { line: selectedLine, dest: post });
      selectLine(null);
    });
    postsBox.appendChild(b);
    postButtons.set(post, b);
  }

  let selectedLine: number | null = null;
  const rowByEntity = new Map<string, HTMLDivElement>();
  const buttonByLine = new Map<number, HTMLButtonElement>();

  const selectLine = (line: number | null) => {
    selectedLine = line;
    for (const [n, b] of buttonByLine) b.style.background = n === line ? "#6b4a2f" : "#3a2a1a";
    noteEl.textContent = line === null ? "" : `Câble en main sur la ligne ${line} : clique sur le poste demandé.`;
  };

  const addRow = (call: { line: number; caller: string; city: string; dest: string; reason: string }, entity: string) => {
    const row = document.createElement("div");
    row.dataset.entity = entity;
    row.style.cssText = "display:flex;gap:8px;align-items:center;margin:3px 0";

    const b = document.createElement("button");
    b.textContent = `Ligne ${call.line}`;
    b.style.cssText =
      "flex:none;width:86px;padding:4px 6px;cursor:pointer;border-radius:4px;" +
      "background:#3a2a1a;border:1px solid #c9a227;color:#f3e5c0;font:13px Georgia,serif";
    b.addEventListener("click", () => selectLine(selectedLine === call.line ? null : call.line));

    const label = document.createElement("span");
    label.style.cssText = "flex:1;line-height:1.3";
    label.textContent = `${call.caller} (${call.city}) demande ${call.dest} : « Passez-moi ${call.reason}. »`;

    row.append(b, label);
    linesBox.appendChild(row);
    rowByEntity.set(entity, row);
    buttonByLine.set(call.line, b);
  };

  const removeRow = (entity: string) => {
    const row = rowByEntity.get(entity);
    if (!row) return;
    rowByEntity.delete(entity);
    const line = [...buttonByLine].find(([, b]) => b.parentElement === row)?.[0];
    row.remove();
    if (line !== undefined) {
      buttonByLine.delete(line);
      if (selectedLine === line) selectLine(null);
    }
  };

  // Le composant d'appel peut naître après le setup : on réconcilie les
  // rangées à chaque image plutôt que de compter sur onAdd/onRemove.
  const reconcile = () => {
    const seen = new Set<string>();
    for (const [entity, call] of calls.entries()) {
      seen.add(entity);
      if (!rowByEntity.has(entity)) addRow(call, entity);
    }
    for (const entity of [...rowByEntity.keys()]) if (!seen.has(entity)) removeRow(entity);
  };

  const setOpen = (open: boolean) => {
    panel.style.display = open ? "block" : "none";
    if (!open) selectLine(null);
  };

  window.addEventListener(
    "keydown",
    (e) => {
      try {
        if (isTyping()) return;
        if (e.code === "Escape") { setOpen(false); return; }
        if (e.key.toLowerCase() !== "p" || e.repeat) return;
        setOpen(panel.style.display !== "block");
      } catch {
        /* hors surveillance : on ne laisse rien remonter */
      }
    },
  );

  // ---------- boucle d'affichage ----------
  ctx.onFrame(() => {
    reconcile();

    if (hideAt && performance.now() > hideAt) {
      toast.style.opacity = "0";
      hideAt = 0;
    }

    let waiting = 0;
    for (const [, c] of calls.entries()) waiting += 1;
    const points = ctx.component("operatorScore").get(ctx.selfId)?.points ?? 0;
    scoreEl.textContent = `${points} appel${points > 1 ? "s" : ""} patché${points > 1 ? "s" : ""}`;

    const me = transforms.get(ctx.selfId);
    const near = !!me && Math.hypot(me.x - DESK.x, me.z - DESK.z) <= RANGE;
    hud.textContent = waiting > 0 ? `☎ ${waiting} appel${waiting > 1 ? "s" : ""} en attente` : "☎ Silence, ça respire";
    hint.textContent = waiting > 0 ? "P — ouvrir le standard" : "P — ouvrir le standard (aucun appel)";
    hint.style.opacity = near && panel.style.display !== "block" ? "1" : "0";
    if (panel.style.display === "block" && !near) noteEl.textContent = "Trop loin du standard : le câble n'atteint pas.";
    else if (panel.style.display === "block" && noteEl.textContent === "Trop loin du standard : le câble n'atteint pas.") noteEl.textContent = "";
  });
}
