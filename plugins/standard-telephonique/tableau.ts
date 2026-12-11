/**
 * Le dessin du tableau blanc du standard (et des étiquettes de la baie), sur un canvas 2D.
 * Rien de Babylon ici : client.ts colle ces dessins sur des plans (DynamicTexture), et ne les
 * redessine que quand le contenu change (`signature`).
 */
import type { EntreeJournal } from "./types.js";

/** Un appel tel qu'écrit au tableau. */
export type AppelAuTableau = {
  line: number;
  caller: string;
  city: string;
  dest: string;
  /** Secondes de patience qui restent. */
  reste: number;
  /** Qui tient un cordon sorti sur cette ligne. */
  cordon?: string;
};

/** Taille du dessin du tableau (même rapport que la surface blanche, 1,9 × 1,3 m). */
export const TAB_L = 1024;
export const TAB_H = 700;

/** Écriture au feutre : Kalam si elle est chargée, une écriture manuscrite du système sinon. */
export const POLICE = "Kalam, 'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive";

const NOIR = "#1d2026";
const BLEU = "#1f4fa8";
const ROUGE = "#c22a22";
const VERT = "#1f7a3a";
const ORANGE = "#d27a12";
const GRIS = "#6b6f78";

type G = CanvasRenderingContext2D;

/** Ce qui change le dessin : s'il n'a pas bougé, on ne redessine pas. */
export function signature(appels: AppelAuTableau[], journal: EntreeJournal[]): string {
  return JSON.stringify([appels, journal]);
}

/** Petit hasard stable (même texte, même tremblé de main) : le tableau ne frémit pas en se redessinant. */
function hasard(graine: string) {
  let h = 2166136261;
  for (let i = 0; i < graine.length; i++) h = Math.imul(h ^ graine.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const police = (px: number) => `700 ${px}px ${POLICE}`;

/** Écrit `texte` en réduisant la police jusqu'à tenir dans `largeur`. Rend la largeur écrite. */
function ecrire(g: G, texte: string, x: number, y: number, px: number, couleur: string, largeur = Infinity, aligne: CanvasTextAlign = "left") {
  let taille = px;
  g.font = police(taille);
  while (taille > px * 0.55 && g.measureText(texte).width > largeur) g.font = police((taille -= 2));
  g.fillStyle = couleur;
  g.textAlign = aligne;
  g.fillText(texte, x, y);
  return Math.min(g.measureText(texte).width, largeur);
}

/** Un trait de feutre un peu tremblé, de (x1, y1) à (x2, y2). */
function trait(g: G, x1: number, y1: number, x2: number, y2: number, couleur: string, epaisseur: number, alea: () => number) {
  const mx = (x1 + x2) / 2 + (alea() - 0.5) * 4;
  const my = (y1 + y2) / 2 + (alea() - 0.5) * 4;
  g.strokeStyle = couleur;
  g.lineWidth = epaisseur;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(x1, y1);
  g.quadraticCurveTo(mx, my, x2, y2);
  g.stroke();
}

function fleche(g: G, x1: number, y: number, x2: number, couleur: string, alea: () => number) {
  trait(g, x1, y, x2, y + (alea() - 0.5) * 3, couleur, 6, alea);
  trait(g, x2 - 16, y - 12, x2 + 1, y, couleur, 6, alea);
  trait(g, x2 - 16, y + 12, x2 + 1, y, couleur, 6, alea);
}

function coche(g: G, x: number, y: number, couleur: string, alea: () => number) {
  trait(g, x - 13, y - 2, x - 3, y + 10, couleur, 6, alea);
  trait(g, x - 3, y + 10, x + 16, y - 16, couleur, 6, alea);
}

function croix(g: G, x: number, y: number, couleur: string, alea: () => number) {
  trait(g, x - 12, y - 13, x + 12, y + 11, couleur, 6, alea);
  trait(g, x + 12, y - 13, x - 12, y + 11, couleur, 6, alea);
}

/** Un rond tracé d'un geste, pas tout à fait fermé. */
function rond(g: G, x: number, y: number, r: number, couleur: string, alea: () => number) {
  const debut = -2.2 + alea() * 0.4;
  g.strokeStyle = couleur;
  g.lineWidth = 5;
  g.lineCap = "round";
  g.beginPath();
  g.ellipse(x, y, r * 1.06, r * 0.94, (alea() - 0.5) * 0.3, debut, debut + Math.PI * 2.08);
  g.stroke();
}

/**
 * Le fond, dessiné une fois : blanc laqué, reflet doux, et les fantômes gris de ce qui a été
 * effacé à l'éponge (un tableau blanc n'est jamais tout à fait blanc).
 */
export function dessinerFond(g: G) {
  const degrade = g.createLinearGradient(0, 0, TAB_L, TAB_H);
  degrade.addColorStop(0, "#fbfbf8");
  degrade.addColorStop(0.55, "#f1f1ec");
  degrade.addColorStop(1, "#e9e9e3");
  g.fillStyle = degrade;
  g.fillRect(0, 0, TAB_L, TAB_H);
  const reflet = g.createLinearGradient(TAB_L * 0.15, 0, TAB_L * 0.55, TAB_H);
  reflet.addColorStop(0, "rgba(255,255,255,0)");
  reflet.addColorStop(0.5, "rgba(255,255,255,.55)");
  reflet.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = reflet;
  g.fillRect(0, 0, TAB_L, TAB_H);
  const alea = hasard("fantomes");
  for (let i = 0; i < 26; i++) {
    const x = alea() * TAB_L;
    const y = 120 + alea() * (TAB_H - 140);
    const l = 60 + alea() * 260;
    g.globalAlpha = 0.035 + alea() * 0.04;
    trait(g, x, y, x + l, y + (alea() - 0.5) * 30, alea() < 0.3 ? BLEU : "#555", 10 + alea() * 14, alea);
  }
  g.globalAlpha = 1;
}

/** Le tableau : en-tête, les appels en cours (qui, d'où, quel poste, patience), le journal. */
export function dessinerTableau(g: G, fond: CanvasImageSource | undefined, appels: AppelAuTableau[], journal: EntreeJournal[], patience: number) {
  if (fond) g.drawImage(fond, 0, 0);
  else dessinerFond(g);
  g.textBaseline = "alphabetic";

  // En-tête.
  const alea = hasard("entete");
  ecrire(g, "Standard", 40, 72, 58, BLEU);
  ecrire(g, "qui demande qui ?", TAB_L - 40, 66, 34, GRIS, 360, "right");
  trait(g, 34, 94, TAB_L * 0.55, 97, BLEU, 5, alea);
  trait(g, TAB_L * 0.55, 97, TAB_L - 36, 92, BLEU, 5, alea);

  // Les appels en cours.
  const HAUT = 112;
  const ZONE = 330;
  if (appels.length === 0) {
    ecrire(g, "Aucun appel en attente.", TAB_L / 2, HAUT + 150, 46, GRIS, TAB_L - 120, "center");
    ecrire(g, "Le standard respire…", TAB_L / 2, HAUT + 205, 36, GRIS, TAB_L - 120, "center");
  }
  const rangee = Math.min(110, ZONE / Math.max(appels.length, 1));
  const echelle = rangee / 110;
  const DROITE = TAB_L - 250; // colonne de droite : cordon et patience
  appels.forEach((a, i) => {
    const haut = HAUT + i * rangee;
    const al = hasard(`${a.line}${a.caller}${a.dest}`);
    g.save();
    g.translate(0, haut);
    g.scale(1, echelle);
    // Le numéro de ligne, entouré en rouge.
    rond(g, 72, 52, 34, ROUGE, al);
    ecrire(g, String(a.line), 72, 68, 46, ROUGE, Infinity, "center");
    // Qui appelle, et d'où.
    const lQui = ecrire(g, a.caller, 128, 42, 42, NOIR, DROITE - 150);
    ecrire(g, `(${a.city})`, 128 + lQui + 14, 42, 30, GRIS, Math.max(40, DROITE - 150 - lQui - 14));
    // Le poste demandé, en rouge et souligné : c'est ce qu'on vient lire.
    fleche(g, 132, 78, 184, NOIR, al);
    const lDest = ecrire(g, a.dest, 200, 96, 52, ROUGE, DROITE - 215);
    trait(g, 198, 106, 200 + lDest, 104 + (al() - 0.5) * 4, ROUGE, 4, al);
    // À droite : qui tient le cordon, et la patience qui reste (une jauge qui se vide).
    if (a.cordon) ecrire(g, `cordon : ${a.cordon}`, TAB_L - 40, 36, 32, VERT, 230, "right");
    const part = Math.max(0, Math.min(1, a.reste / patience));
    const couleur = part > 0.5 ? VERT : part > 0.22 ? ORANGE : ROUGE;
    const jx = TAB_L - 240;
    const jy = 50;
    const jl = 200;
    g.fillStyle = couleur;
    g.globalAlpha = 0.85;
    g.fillRect(jx + 4, jy + 4, (jl - 8) * part, 18);
    g.globalAlpha = 1;
    g.strokeStyle = NOIR;
    g.lineWidth = 3.5;
    g.strokeRect(jx, jy, jl, 26);
    ecrire(g, `encore ${a.reste} s`, TAB_L - 40, 104, 28, couleur === VERT ? GRIS : couleur, 200, "right");
    g.restore();
  });

  // Séparation, puis le journal des derniers appels (les plus vieux s'effacent).
  const al = hasard("journal");
  const ys = HAUT + ZONE + 14;
  for (let x = 40; x < TAB_L - 60; x += 46) trait(g, x, ys + (al() - 0.5) * 3, x + 24, ys + (al() - 0.5) * 3, GRIS, 4, al);
  ecrire(g, "Derniers appels", 40, ys + 42, 32, BLEU);
  journal.slice(0, 4).forEach((e, i) => {
    const y = ys + 88 + i * 46;
    const a = hasard(`${i}${e.caller}${e.issue}`);
    g.globalAlpha = [1, 0.82, 0.64, 0.48][i] ?? 0.4;
    const qui = e.par ? ` · ${e.par}` : "";
    if (e.issue === "patche") {
      coche(g, 56, y - 10, VERT, a);
      ecrire(g, `${e.caller} a eu ${e.dest}${qui}`, 92, y, 32, NOIR, TAB_L - 132);
    } else if (e.issue === "mauvais-poste") {
      croix(g, 56, y - 10, ROUGE, a);
      ecrire(g, `${e.caller} voulait ${e.dest}, pas ${e.vers ?? "?"}${qui}`, 92, y, 32, NOIR, TAB_L - 132);
    } else {
      croix(g, 56, y - 10, ORANGE, a);
      ecrire(g, `${e.caller} a raccroché (attendait ${e.dest})`, 92, y, 32, NOIR, TAB_L - 132);
    }
    g.globalAlpha = 1;
  });
  if (journal.length === 0) {
    g.globalAlpha = 0.6;
    ecrire(g, "rien encore", 92, ys + 88, 30, GRIS);
    g.globalAlpha = 1;
  }
}

// ---------- étiquettes de la baie (rangées de jacks) ----------

/** Taille du dessin des étiquettes : même rapport que le plateau incliné (2,8 × 0,95 m). */
export const ETQ_L = 2048;
export const ETQ_H = 696;

/**
 * Les bandes ivoire sous les jacks, comme sur les vrais standards : les numéros de ligne en
 * haut, les noms des postes en bas. Le reste est transparent. `largeur`/`profondeur` : le
 * plateau en mètres ; `pas` : écart entre deux jacks ; `ligneZ`, `posteZ` : profondeur des
 * bandes (m, depuis le centre, positive vers la salle). Vu de la salle, x monde croît vers la
 * gauche : le jack d'indice 0 (x le plus petit) est à droite du dessin.
 */
export function dessinerEtiquettes(
  g: G,
  m: { largeur: number; profondeur: number; pas: number; lignes: number; ligneZ: number; postes: string[]; posteZ: number },
) {
  g.clearRect(0, 0, ETQ_L, ETQ_H);
  const px = (dx: number) => ((m.largeur / 2 - dx) / m.largeur) * ETQ_L;
  const pz = (dz: number) => ((dz + m.profondeur / 2) / m.profondeur) * ETQ_H;
  const cellule = (m.pas / m.largeur) * ETQ_L;
  const bande = (n: number, z: number, h: number, texte: (i: number) => string[], tailles: number[]) => {
    const x0 = px(((n - 1) / 2) * m.pas) - cellule / 2; // bord gauche du dessin : le dernier jack
    const y0 = pz(z) - h / 2;
    g.fillStyle = "#e2d5b4";
    g.fillRect(x0 - 6, y0, cellule * n + 12, h);
    g.strokeStyle = "#7a5a2a";
    g.lineWidth = 4;
    g.strokeRect(x0 - 6, y0, cellule * n + 12, h);
    g.lineWidth = 2;
    for (let i = 1; i < n; i++) {
      g.beginPath();
      g.moveTo(x0 + i * cellule, y0 + 6);
      g.lineTo(x0 + i * cellule, y0 + h - 6);
      g.stroke();
    }
    g.fillStyle = "#2a1c0c";
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let i = 0; i < n; i++) {
      const lignes = texte(i);
      lignes.forEach((t, k) => {
        let taille = tailles[k] ?? 30;
        g.font = `700 ${taille}px Georgia, 'Times New Roman', serif`;
        while (taille > 14 && g.measureText(t).width > cellule - 14) g.font = `700 ${(taille -= 2)}px Georgia, 'Times New Roman', serif`;
        const y = y0 + h / 2 + (k - (lignes.length - 1) / 2) * (tailles[0]! * 1.05);
        g.fillText(t, x0 + (n - 1 - i + 0.5) * cellule, y);
      });
    }
  };
  bande(m.lignes, m.ligneZ, 74, (i) => [`LIGNE ${i + 1}`], [34]);
  bande(m.postes.length, m.posteZ, 104, (i) => {
    const [nom, num] = (m.postes[i] ?? "").split("-");
    return num ? [nom!, num] : [nom!];
  }, [36, 36]);
}
