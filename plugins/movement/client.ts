import { Matrix, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import "./types.js";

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

const versMonde = new Matrix();
const dir = new Vector3();

export default function setup(ctx: ClientContext) {
  const pressed = new Set<string>();
  // L'entrée « move » part au serveur à chaque pas (le cœur s'en charge) : on la tient à jour
  // dès qu'une touche change (pas d'image de retard) et à chaque image (la caméra tourne).
  const input = ctx.input("move");

  /** Direction voulue, relative à la caméra : « haut » = s'éloigner d'elle. */
  const refresh = () => {
    let right = 0;
    let fwd = 0;
    if (!isTyping()) for (const k of pressed) [right, fwd] = [right + KEYS[k]![0], fwd + KEYS[k]![1]];
    const a = ctx.camera.alpha; // angle de la caméra autour de la cible
    const fx = -Math.cos(a), fz = -Math.sin(a); // vers l'avant (de la caméra vers la cible)
    const rx = -Math.sin(a), rz = Math.cos(a); // vers la droite
    let x = fx * fwd + rx * right;
    let z = fz * fwd + rz * right;
    const len = Math.hypot(x, z);
    if (len > 1) [x, z] = [x / len, z / len]; // en diagonale, pas plus vite (le serveur le vérifie aussi)
    // Les angles de la caméra se comptent autour de son haut (le haut local, sur la planète) :
    // on ramène la direction dans le monde.
    Matrix.RotationAlignToRef(Vector3.UpReadOnly, ctx.camera.upVector, versMonde);
    Vector3.TransformNormalFromFloatsToRef(x, 0, z, versMonde, dir);
    input.x = dir.x;
    input.y = dir.y;
    input.z = dir.z;
  };

  window.addEventListener("keydown", (e) => {
    if (isTyping()) return;
    const k = e.key.toLowerCase();
    if (k in KEYS) pressed.add(k);
    // Un appui = un saut : le booléen part avec la prochaine entrée puis retombe à false.
    else if (k === " ") input.jump = true;
    else return;
    e.preventDefault();
    refresh();
  });
  window.addEventListener("keyup", (e) => {
    pressed.delete(e.key.toLowerCase());
    refresh();
  });
  window.addEventListener("blur", () => {
    pressed.clear();
    refresh();
  });
  ctx.onFrame(refresh);
}
