import { concert } from "./concert.js";
import type { ClientContext } from "@gloubi/client/context";
import { Mesh, MeshBuilder, DynamicTexture, StandardMaterial, Color3 } from "@babylonjs/core";
import { abribus } from "./publicite.js";
import qrcode from "qrcode-generator";
import { longueurCode, profils } from "./profils.js";

export default function setup(ctx: ClientContext) {
  const panel = document.createElement("section");
  panel.style.cssText = "position:absolute;inset:0;margin:auto;z-index:60;width:min(350px,86vw);height:fit-content;max-height:90vh;overflow:auto;background:#fff6ef;color:#301530;border-radius:26px;text-align:center;padding:18px;font:16px system-ui;box-shadow:0 12px 70px #24062488";
  panel.innerHTML = '<strong style="font-size:26px;color:#bb1749">📱 GloubiOS</strong><p></p><a><img alt="QR privé GloubiOS" style="width:288px;image-rendering:pixelated;max-width:100%"></a><div style="font:bold 20px monospace;letter-spacing:1px"></div><p></p><button>Fermer (J)</button> <button>Déconnecter</button> <button>Nouveau QR</button>';
  const [titre, aide] = panel.querySelectorAll("p");
  const lien = panel.querySelector("a")!;
  const code = panel.querySelector("div")!;
  const image = panel.querySelector("img")!;
  const [fermer, fin, renouveler] = panel.querySelectorAll("button");
  for (const b of [fermer!, fin!, renouveler!]) b.style.cssText = "border:0;background:#451839;color:white;font:bold 14px system-ui;border-radius:20px;padding:10px;cursor:pointer";
  titre!.textContent = "Relie ton téléphone à ta partie.";
  panel.hidden = true;
  ctx.ui.append(panel);
  concert(ctx, panel);

  const toast = document.createElement("div");
  toast.style.cssText = "position:absolute;bottom:19%;left:50%;transform:translateX(-50%);background:#491536;color:white;border-radius:18px;padding:12px 20px;font:bold 16px system-ui;text-align:center;pointer-events:none";
  toast.hidden = true;
  ctx.ui.append(toast);
  let jusqua = 0;
  let lie = false;
  const arret = abribus(ctx, () => {
    if (!lie && panel.hidden) ctx.send("ouvrir", {});
  });
  function dire(texte: string) {
    toast.textContent = texte;
    toast.hidden = false;
    jusqua = performance.now() + 5500;
  }
  function effacer() {
    arret.code();
    renouveler!.hidden = true;
    code.textContent = "";
    lien.hidden = true;
    lien.removeAttribute("href");
    image.removeAttribute("src");
  }
  function basculer() {
    panel.hidden = !panel.hidden;
    if (panel.hidden) {
      if (!lie) ctx.send("fin", {});
      return;
    }
    document.exitPointerLock?.();
    effacer();
    fin!.hidden = !lie;
    aide!.textContent = "Connexion à GloubiOS…";
    ctx.send("ouvrir", {});
  }
  renouveler!.onclick = () => ctx.send("ouvrir", { renouveler: true });
  fermer!.onclick = basculer;
  fin!.onclick = () => ctx.send("fin", {});
  window.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey || document.activeElement?.matches("input,textarea,[contenteditable=true]")) return;
    // Le meneur du mode stratégie a déjà un raccourci J pendant la partie.
    if (e.code === "KeyJ") {
      for (const [, partie] of ctx.component("partie").entries()) {
        if (partie.phase === "bataille" && partie.lanceur === ctx.selfId) return;
      }
    }
    if ((e.code === "KeyE" && arret.proche()) || e.code === "KeyJ" || (!panel.hidden && e.key === "Escape")) basculer();
  });
  ctx.onMessage<{ secret: string; duree: number }>("qr", ({ secret, duree }) => {
    const url = new URL("/gloubios.html", location.origin);
    url.hash = secret.slice(0, longueurCode);
    const qr = qrcode(0, "M");
    qr.addData(url.href);
    qr.make();
    arret.code(qr);
    renouveler!.hidden = false;
    image.src = qr.createDataURL(8);
    lien.href = url.href;
    lien.target = "_blank";
    lien.rel = "noopener noreferrer";
    lien.hidden = false;
    code.textContent = secret.slice(0, longueurCode).toUpperCase().match(/.{4}/g)!.join(" ");
    aide!.textContent = "Scanne puis touche le lien proposé, ou saisis le code sur ton téléphone. Garde ce panneau ouvert. QR privé valable encore " + Math.ceil(duree / 1000) + " s à l’ouverture.";
  });
  ctx.onMessage("lie", () => {
    const nouveau = !lie;
    lie = true;
    effacer();
    fin!.hidden = false;
    aide!.textContent = "Téléphone connecté pour 30 min. Retrouve tes applis sur l’accueil de GloubiOS.";
    if (nouveau) {
      panel.hidden = true;
      dire("📱 GloubiOS connecté · J pour déconnecter");
    }
  });
  ctx.onMessage("ferme", () => {
    effacer();
    if (lie || !panel.hidden) dire("GloubiOS déconnecté · J pour un nouveau QR");
    lie = false;
    panel.hidden = true;
  });
  ctx.onMessage<{ index: number; choix: number }>("chute", ({ index, choix }) => {
    const p = profils[index]!;
    dire(p.nom.split(",")[0] + " — " + p.choix[choix]![1]);
  });

  // Un rendez-vous visuel par joueur, sans collision ni entité réseau.
  const dates = new Map<string, { mesh: Mesh; debut: number }>();
  ctx.onMessage<{ id: string; index: number }>("rencard", ({ id, index }) => {
    if (!ctx.pose(id)) return;
    dates.get(id)?.mesh.dispose(false, true);
    const mesh = MeshBuilder.CreatePlane("gloubinder", { size: 2 }, ctx.scene);
    mesh.isPickable = false;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const mat = new StandardMaterial("date", ctx.scene);
    mesh.material = mat;
    const tex = new DynamicTexture("portrait", 256, ctx.scene, false);
    tex.hasAlpha = true;
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = Color3.White();
    const p = profils[index]!;
    tex.drawText(p.nom.startsWith("Chantal") ? "💩" : p.portrait, null, 192, "142px sans-serif", "#fff", "transparent", true, false);
    tex.drawText("♥   ♥", null, 58, "bold 56px sans-serif", "#ff326d", null);
    dates.set(id, { mesh, debut: performance.now() });
  });
  ctx.onFrame(() => {
    const now = performance.now();
    if (!toast.hidden && now >= jusqua) toast.hidden = true;
    for (const [id, { mesh, debut }] of dates) {
      const p = ctx.pose(id);
      const t = (now - debut) / 1000;
      if (!p || t > 6) {
        mesh.dispose(false, true);
        dates.delete(id);
      } else {
        mesh.position.set(p.x + Math.cos(t) * 1.65, p.y + 1.2 + Math.sin(4 * t) * 0.22, p.z + Math.sin(t) * 1.65);
      }
    }
  });
}
