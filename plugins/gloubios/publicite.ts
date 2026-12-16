import { Color3, DynamicTexture, MeshBuilder, StandardMaterial } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { slogan } from "./profils.js";
import type qrcode from "qrcode-generator";

const pubs = [
  ["GHISLAINE, 42", "Tu déclares tes revenus ?", "👩‍💼"],
  ["12 ESCARGOTS LIBRES", "Ils arrivent. Tu as le temps.", "🐌"],
  ["SABRINA VEUT DU SÉRIEUX", "25 ans. Taux fixe à 4,87 %.", "🏦"],
  ["CHANTAL EST TOUT PRÈS", "Tu l’as sûrement déjà sentie.", "💐"],
  ["ROBERT T’ATTEND", "Viens avec trois amis.", "🧑‍💼"],
  ["94 % COMPATIBLES", "Vous acceptez les cookies.", "🍪"],
] as const;

// Décor local sur la Place. Aucun secret dans les composants synchronisés.
export function abribus(ctx: ClientContext, demander: () => void) {
  const x = 7, z = -13;
  const metal = new StandardMaterial("abribus", ctx.scene);
  metal.diffuseColor = Color3.FromHexString("#242145");
  const rose = new StandardMaterial("banquette", ctx.scene);
  rose.diffuseColor = Color3.FromHexString("#ff4779");
  function bloc(dx: number, y: number, dz: number, width: number, height: number, depth: number, mat = metal) {
    const m = MeshBuilder.CreateBox("abribus", { width, height, depth }, ctx.scene);
    m.position.set(x + dx, y, z + dz);
    m.material = mat;
    m.isPickable = false;
  }
  for (const dx of [-3.6, -.15, 1.28]) bloc(dx, 2, 0, .13, 4, .15);
  bloc(-1.16, 4, .48, 5.4, .19, 2, rose);
  bloc(-1.85, .56, .52, 3.2, .15, .78, rose);
  bloc(-1.85, 1, .2, 3.2, .55, .12, rose);
  for (const dx of [-3, -.7]) bloc(dx, .25, .48, .15, .5, .6);
  bloc(0, 1.98, 0, 2.64, 3.75, .2);

  function panneau(dx: number, y: number, largeur: number, hauteur: number, w: number, h: number) {
    const m = MeshBuilder.CreatePlane("pub-gloubinder", { width: largeur, height: hauteur }, ctx.scene);
    m.position.set(x + dx, y, z + .12);
    m.rotation.y = Math.PI;
    m.isPickable = false;
    const texture = new DynamicTexture("pub", {width:w, height:h}, ctx.scene, true);
    const mat = new StandardMaterial("affiche", ctx.scene);
    mat.disableLighting = true;
    mat.emissiveTexture = texture;
    m.material = mat;
    return texture;
  }
  const horaires = panneau(-2.51, 3.35, 2.1, .84, 640, 256);
  horaires.drawText("BUS 404 · LA PLACE", null, 85, "bold 55px sans-serif", "white", "#17132c", true, false);
  horaires.drawText("Prochain : 847 min", null, 160, "bold 48px monospace", "#ffcb41", null, true, false);
  horaires.drawText("Trafic perturbé depuis 1987", null, 218, "34px sans-serif", "white", null);
  const texture = panneau(0, 1.98, 2.45, 3.55, 768, 1112);
  const c = texture.getContext() as CanvasRenderingContext2D;
  let qr: ReturnType<typeof qrcode> | undefined;
  let indice = 0;
  let proche = false;
  function peindre() {
    const [nom, phrase, emoji] = pubs[indice]!;
    c.fillStyle = "#fb2376";
    c.fillRect(0, 0, 768, 1112);
    c.textAlign = "center";
    function ligne(t: string, y: number, taille: number, couleur = "white") {
      c.fillStyle = couleur;
      c.font = "900 " + taille + "px sans-serif";
      c.fillText(t, 384, y, 730);
    }
    ligne("♥ GLOUBINDER ♥", 84, 78, "#fffa7e");
    ligne(slogan, 132, 26);
    ligne("✦   " + emoji + "   ✦", 270, 148);
    ligne(nom, 353, 54);
    ligne(phrase, 422, 43, "#33102f");
    c.fillStyle = "#242145";
    c.fillRect(0, 440, 768, 672);
    c.fillStyle = "white";
    c.fillRect(144, 460, 480, 480);
    if (qr) {
      const n = qr.getModuleCount();
      const taille = Math.floor(480 / (n + 8));
      const marge = (480 - n * taille) / 2;
      c.fillStyle = "black";
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (qr.isDark(i, j)) c.fillRect(144 + marge + j * taille, 460 + marge + i * taille, taille, taille);
      }
    } else {
      ligne("📱", 733, 180);
      ligne(proche ? "E · OUVRIR" : "APPROCHE-TOI", 855, 46, "#35142a");
    }
    ligne("GLOUBIOS · RELIER MON TÉLÉPHONE", 1010, 38, "#fffa7e");
    ligne("E / U · Afficher le QR privé en grand", 1070, 29);
    texture.update();
  }
  peindre();
  ctx.onFrame(() => {
    const p = ctx.pose(ctx.selfId);
    const ici = !!p && Math.hypot(p.x - x, p.y - 1, p.z - z) < 4;
    const pub = Math.floor(performance.now() / 40000) % pubs.length;
    if (ici === proche && pub === indice) return;
    if (ici && !proche && !qr) demander();
    proche = ici;
    indice = pub;
    peindre();
  });
  return {
    proche: () => proche,
    code(valeur?: typeof qr) { qr = valeur; peindre(); },
  };
}
