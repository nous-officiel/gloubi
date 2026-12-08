import type { ClientContext } from "@gloubi/client/context";
import "./types.js";

const SEND_EVERY_MS = 50;

// e.key en minuscules -> direction. ZQSD (AZERTY), WASD (QWERTY) et flèches.
const KEYS: Record<string, [x: number, z: number]> = {
  z: [0, 1], w: [0, 1], arrowup: [0, 1],
  s: [0, -1], arrowdown: [0, -1],
  q: [-1, 0], a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
};

/** Vrai si l'utilisateur tape dans un champ (chat…) : on ignore alors le clavier. */
const isTyping = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable === true;
};

export default function setup(ctx: ClientContext) {
  const pressed = new Set<string>();
  let jump = false;

  window.addEventListener("keydown", (e) => {
    if (isTyping()) return;
    const k = e.key.toLowerCase();
    if (k in KEYS) pressed.add(k);
    else if (k === " ") jump = true;
    else return;
    e.preventDefault();
  });
  window.addEventListener("keyup", (e) => pressed.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => pressed.clear());

  // Les directions sont relatives à la caméra : « haut » = s'éloigner de la caméra.
  let sinceLast = 0;
  let wasIdle = true;
  ctx.onFrame((dt) => {
    sinceLast += dt;
    if (sinceLast < SEND_EVERY_MS) return;
    sinceLast = 0;
    let right = 0;
    let fwd = 0;
    if (!isTyping()) for (const k of pressed) [right, fwd] = [right + KEYS[k]![0], fwd + KEYS[k]![1]];
    const idle = right === 0 && fwd === 0 && !jump;
    if (idle && wasIdle) return; // rien à dire
    wasIdle = idle;
    const a = ctx.camera.alpha; // angle de la caméra autour de la cible
    const fx = -Math.cos(a), fz = -Math.sin(a); // vers l'avant (de la caméra vers la cible)
    const rx = -Math.sin(a), rz = Math.cos(a); // vers la droite
    ctx.send("dir", { x: fx * fwd + rx * right, z: fz * fwd + rz * right, jump }, { reliability: "unreliable" });
    jump = false;
  });
}
