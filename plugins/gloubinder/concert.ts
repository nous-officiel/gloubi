import { DynamicTexture, Mesh, MeshBuilder, StandardMaterial } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { couleurs, type Note } from "./musique.js";

// 32 sons déterministes pour le cache de son, une fréquence distincte par touche.
function timbre({ note, instrument }: Note) {
  const hz = [262, 294, 330, 349, 392, 440, 494, 523][note]!;
  switch (instrument) {
    case 1: return [.28, 0, hz, .055, .18, .085, 2, 1.4];
    case 2: return [.55, 0, hz / 3, .01, .13, .16, 3, .7, -.16, 0, 0, 0, .046, .12];
    case 3: return [.42, 0, hz * 2, .008, .05, .09, 0, .42, -1.5, 0, 0, 0, .078, .02];
    default: return [.5, 0, hz, .005, .045, .55, 0, .8];
  }
}

export function concert(ctx: ClientContext, panneau: HTMLElement) {
  const cle = "gloubios:muet";
  let muet = localStorage.getItem(cle) === "1";
  const bouton = document.createElement("button");
  bouton.style.cssText = "display:block;margin:10px auto 0;border:none;border-radius:20px;padding:10px;color:#451839;background:#f1dfed;cursor:pointer";
  const libelle = () => { bouton.textContent = muet ? "Activer GloubiZik" : "Couper GloubiZik"; };
  libelle();
  bouton.onclick = () => {
    muet = !muet;
    libelle();
    localStorage.setItem(cle, muet ? "1" : "0");
  };
  panneau.append(bouton);

  const couleursNotes = new Map<number, StandardMaterial>();
  function couleur(note: number) {
    const existante = couleursNotes.get(note);
    if (existante) return existante;
    const mat = new StandardMaterial("solfege", ctx.scene);
    const tex = new DynamicTexture("croche", 128, ctx.scene, false);
    tex.hasAlpha = true;
    tex.drawText("♪", null, 104, "bold 112px sans-serif", couleurs[note]!, "transparent");
    mat.disableLighting = true;
    mat.opacityTexture = mat.emissiveTexture = tex;
    couleursNotes.set(note, mat);
    return mat;
  }
  // Réutiliser les plans même pendant un concert de groupe.
  const voix: { mesh: Mesh; id: string; debut: number; dx: number }[] = [];
  ctx.onMessage<Note & { id: string }>("note", n => {
    if (muet || !ctx.pose(n.id)) return;
    ctx.emit("son:jouer", { son: timbre(n), sur: n.id });
    let v = voix.find(a => !a.mesh.isEnabled());
    if (!v) {
      if (voix.length >= 24) return;
      const mesh = MeshBuilder.CreatePlane("gloubizik", { size: .95 }, ctx.scene);
      mesh.isPickable = false;
      mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
      v = { mesh, id: "", debut: 0, dx: 0 };
      voix.push(v);
    }
    v.id = n.id;
    v.debut = performance.now();
    v.dx = (n.note - 3.5) * .32;
    v.mesh.material = couleur(n.note);
    v.mesh.setEnabled(true);
  });
  ctx.onFrame(() => {
    const now = performance.now();
    for (const v of voix) {
      if (!v.mesh.isEnabled()) continue;
      const p = ctx.pose(v.id);
      const t = (now - v.debut) / 850;
      if (!p || t >= 1 || muet) v.mesh.setEnabled(false);
      else {
        v.mesh.position.set(p.x + v.dx + .16 * Math.sin(6*t), p.y + 1.65 + 1.6*t, p.z);
        v.mesh.visibility = 1 - t*t;
      }
    }
  });
}
