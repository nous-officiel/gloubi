/**
 * Le dessin d'un écusson de mission (un succès du programme spatial) sur un canvas 2D : le même
 * trait pour la fenêtre du centre de contrôle, la carte « succès débloqué » et le mur de l'île.
 */
import type { Ecusson, Rang } from "./succes.js";

export const COULEURS_RANG: Record<Rang, { bord: string; clair: string; nom: string }> = {
  bronze: { bord: "#c97b3c", clair: "#f0b98a", nom: "Bronze" },
  argent: { bord: "#b9c6d6", clair: "#f1f6fb", nom: "Argent" },
  or: { bord: "#f5b921", clair: "#fff0a8", nom: "Or" },
};
const ETOILES: Record<Rang, number> = { bronze: 1, argent: 2, or: 3 };

function etoile(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

/** Un écusson rond de rayon `r` centré en (cx, cy). Pas encore gagné : éteint, motif à peine visible. */
export function dessinerEcusson(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, e: Pick<Ecusson, "icone" | "rang" | "quand">) {
  const gagne = e.quand > 0;
  const c = COULEURS_RANG[e.rang];
  g.save();
  // Le bord brodé.
  const bord = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  bord.addColorStop(0, gagne ? c.clair : "#55689a");
  bord.addColorStop(0.5, gagne ? c.bord : "#3a4a75");
  bord.addColorStop(1, gagne ? c.clair : "#55689a");
  g.fillStyle = bord;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();
  // Le fond : un ciel de nuit.
  const fond = g.createRadialGradient(cx, cy - r * 0.3, r * 0.1, cx, cy, r * 0.86);
  fond.addColorStop(0, gagne ? "#1d4f96" : "#17203a");
  fond.addColorStop(1, gagne ? "#071a3d" : "#0d1326");
  g.fillStyle = fond;
  g.beginPath();
  g.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
  g.fill();
  // La couture.
  g.strokeStyle = gagne ? c.clair : "#5b6c9c";
  g.lineWidth = Math.max(1, r * 0.035);
  g.setLineDash([r * 0.09, r * 0.07]);
  g.beginPath();
  g.arc(cx, cy, r * 0.77, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  // Le motif.
  g.globalAlpha = gagne ? 1 : 0.3;
  if (!gagne) g.filter = "grayscale(1)";
  g.font = `${Math.round(r * 0.78)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.fillText(e.icone, cx, cy - r * 0.06);
  g.filter = "none";
  // Les étoiles du rang, en bas.
  g.globalAlpha = gagne ? 1 : 0.35;
  g.fillStyle = gagne ? c.clair : "#4a5a82";
  const n = ETOILES[e.rang];
  for (let i = 0; i < n; i++) etoile(g, cx + (i - (n - 1) / 2) * r * 0.26, cy + r * 0.58, r * 0.1);
  g.restore();
}
