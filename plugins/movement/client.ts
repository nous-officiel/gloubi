import type { ClientContext } from "@gloubi/client/context";

const SEND_EVERY_MS = 50;

// e.key en minuscules -> direction. ZQSD (AZERTY), WASD (QWERTY) et flèches.
const KEYS: Record<string, [dx: number, dz: number]> = {
  z: [0, 1], w: [0, 1], arrowup: [0, 1],
  s: [0, -1], arrowdown: [0, -1],
  q: [-1, 0], a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
};

export default function setup(ctx: ClientContext) {
  const pressed = new Set<string>();
  const isTyping = () => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  };

  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (k in KEYS && !isTyping()) {
      pressed.add(k);
      e.preventDefault();
    }
  });
  window.addEventListener("keyup", (e) => pressed.delete(e.key.toLowerCase()));
  window.addEventListener("blur", () => pressed.clear());

  // Le client n'envoie que son intention ; le serveur calcule la position.
  let sinceLast = 0;
  ctx.onFrame((dt) => {
    sinceLast += dt;
    if (sinceLast < SEND_EVERY_MS) return;
    sinceLast = 0;
    let dx = 0;
    let dz = 0;
    for (const k of pressed) {
      dx += KEYS[k]![0];
      dz += KEYS[k]![1];
    }
    ctx.send("input", { dx, dz }, { reliability: "unreliable" });
  });
}
