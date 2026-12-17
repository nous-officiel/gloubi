/**
 * GloubiCompta, côté client :
 *  - tient une copie du livre (reçue du serveur, puis rejoue chaque opération) ;
 *  - affiche sur chaque écran d'ordinateur (composant `ordinateur`) un résumé
 *    vivant : trésorerie, résultat, dernière écriture ;
 *  - près d'un écran, E ouvre le logiciel en plein écran, Échap le ferme.
 */
import { Color3, DynamicTexture, type Mesh, MeshBuilder, Quaternion, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { creerApp } from "./app.js";
import { appliquer, type Livre, type Operation } from "./livre.js";
import { resumeEcran } from "./rapports.js";
import type { Reponse } from "./server.js";
import { CSS } from "./style.js";
import "./types.js";
import type {} from "../son/types.js";

const PORTEE = 2.8; // distance (au sol) pour utiliser un écran
const TEX_L = 512;
const TEX_H = 320;

const enTrainDeTaper = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement | null)?.isContentEditable === true;
};

const aujourdhui = () => new Date().toISOString().slice(0, 10);

export default function setup(ctx: ClientContext) {
  // ---------------------------------------------------------------- synchronisation du livre
  let livre: Livre | undefined;
  let attenteLivre = false;
  const demanderLivre = () => {
    attenteLivre = true;
    ctx.send("livre", {});
  };

  ctx.onMessage<Livre>("livre", (l) => {
    livre = l;
    attenteLivre = false;
    changement();
  });
  ctx.onMessage<{ rev: number; op: Operation }>("op", ({ rev, op }) => {
    if (!livre || attenteLivre || rev <= livre.rev) return; // pas encore de livre, ou déjà appliquée
    if (rev !== livre.rev + 1) return demanderLivre(); // une opération manquée : on recharge tout
    appliquer(livre, op);
    livre.rev = rev;
    changement();
  });

  let demande = 0;
  const attentes = new Map<number, (r: Reponse) => void>();
  ctx.onMessage<Reponse>("reponse", (r) => {
    if (r.demande === undefined) return;
    attentes.get(r.demande)?.(r);
    attentes.delete(r.demande);
  });

  /** Écran (id d'entité) à portée du joueur local. */
  let proche: string | undefined;

  // ---------------------------------------------------------------- application
  const style = document.createElement("style");
  style.textContent = CSS;
  // Chaque plugin a son calque (position:fixed) empilé dans l'ordre de chargement : la fenêtre
  // GloubiCompta passe au-dessus des étiquettes et annonces des autres plugins.
  ctx.ui.style.zIndex = "5";
  ctx.ui.append(style);

  const app = creerApp({
    livre: () => livre,
    commander(type, payload, fn) {
      const id = ++demande;
      // Une écriture passée claque comme un registre qu'on pose ; un refus, un petit « non ».
      attentes.set(id, (r) => {
        son(r.ok ? "ecriture" : "erreur", 0.5);
        fn?.(r);
      });
      ctx.send(type, { ...payload, demande: id });
    },
    utilisateur: () => ctx.component("player").get(ctx.selfId)?.name ?? "?",
    fermer: () => fermer(),
  });
  ctx.ui.append(app.el);

  const indice = document.createElement("div");
  indice.className = "gc-hint";
  indice.hidden = true;
  indice.textContent = "E : allumer GloubiCompta 3000";
  ctx.ui.append(indice);
  // Avec le plugin ecran : l'indice en zone d'action, et la banque de l'entreprise (512) dans la barre
  // des monnaies, calculée comme `compta:soldes` côté serveur (hors à-nouveaux).
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  const banqueEl = document.createElement("div");
  banqueEl.title = "Banque de l'entreprise (compte 512 de GloubiCompta), partagée par tous";
  ctx.emit("ecran:placer", { el: banqueEl, zone: "monnaies", ordre: 10 });
  const majBanque = () => {
    if (!livre || !banqueEl.isConnected) return;
    let solde = 0;
    for (const e of livre.ecritures) {
      if (e.journal === "AN") continue;
      for (const l of e.lignes) if (l.compte === "512") solde += l.debit - l.credit;
    }
    const texte = `💶 ${(solde / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    if (banqueEl.textContent !== texte) banqueEl.textContent = texte;
    banqueEl.style.color = solde < 0 ? "#ff9a9a" : "";
  };

  const son = (nom: string, volume: number) => ctx.emit("son:jouer", { son: nom, volume });
  const ouvrir = () => {
    if (!livre) demanderLivre();
    son("ouvrir", 0.6);
    app.ouvrir();
    indice.hidden = true;
  };
  const fermer = () => {
    if (app.ouvert) son("fermer", 0.5);
    app.fermer();
    ctx.canvas.focus();
  };

  window.addEventListener("keydown", (e) => {
    try {
      if (e.code !== "KeyE" || e.repeat || app.ouvert || enTrainDeTaper() || !proche) return;
      e.preventDefault();
      ouvrir();
    } catch (err) {
      console.error("[compta]", err);
    }
  });

  // ---------------------------------------------------------------- écrans 3D
  interface Ecran {
    plan: Mesh;
    texture: DynamicTexture;
    mat: StandardMaterial;
    allume: boolean | undefined;
    /** Saisi par la banque (logiciel « saisi ») : écran rouge, inutilisable. */
    saisi: boolean;
  }
  const ecrans = new Map<string, Ecran>();

  const dessiner = (e: Ecran, allume: boolean) => {
    e.allume = allume;
    const g = e.texture.getContext() as unknown as CanvasRenderingContext2D;
    if (e.saisi) {
      g.fillStyle = "#3a0606";
      g.fillRect(0, 0, TEX_L, TEX_H);
      g.strokeStyle = "#ff3b3b";
      g.lineWidth = 10;
      g.strokeRect(14, 14, TEX_L - 28, TEX_H - 28);
      g.fillStyle = "#ff3b3b";
      g.font = "bold 76px sans-serif";
      g.textAlign = "center";
      g.fillText("SAISI", TEX_L / 2, TEX_H / 2 + 6);
      g.font = "bold 22px sans-serif";
      g.fillStyle = "#ffd0d0";
      g.fillText("par la Banque gloubique", TEX_L / 2, TEX_H / 2 + 48);
      g.textAlign = "left";
      e.texture.update();
      return;
    }
    g.fillStyle = "#0c1a33";
    g.fillRect(0, 0, TEX_L, TEX_H);
    g.fillStyle = "#21427a";
    g.fillRect(0, 0, TEX_L, 48);
    g.fillStyle = "#ffd34d";
    g.font = "bold 30px monospace";
    g.fillText("GloubiCompta 3000", 16, 34);
    const r = livre ? resumeEcran(livre, aujourdhui()) : undefined;
    g.fillStyle = "#e6eeff";
    g.font = "22px sans-serif";
    const ligne = (t: string, y: number, couleur = "#e6eeff") => {
      g.fillStyle = couleur;
      g.fillText(t.length > 38 ? `${t.slice(0, 37)}…` : t, 16, y);
    };
    if (r) {
      ligne(`${r.societe} · exercice ${r.exercice}`, 88, "#b8c9ee");
      ligne(`Trésorerie : ${r.tresorerie}`, 134);
      ligne(`Résultat : ${r.resultat}`, 170, r.resultat.startsWith("-") ? "#ff9a9a" : "#7ee08a");
      ligne(`Dernière : ${r.derniere}`, 214, "#9fd0ff");
    } else {
      ligne("Connexion au serveur…", 120);
    }
    g.fillStyle = allume ? "#ffd34d" : "#8ea3cf";
    g.font = "bold 22px sans-serif";
    g.fillText(allume ? "▶ Appuie sur E pour ouvrir" : "Approche-toi pour faire ta compta", 16, 290);
    e.texture.update();
  };

  const creerEcran = (id: string): Ecran => {
    const forme = ctx.component("shape").get(id);
    const plan = MeshBuilder.CreatePlane(`compta-ecran-${id}`, { width: (forme?.sx ?? 1.4) * 0.94, height: (forme?.sy ?? 0.85) * 0.9 }, ctx.scene);
    const texture = new DynamicTexture(`compta-tex-${id}`, { width: TEX_L, height: TEX_H }, ctx.scene, true);
    const mat = new StandardMaterial(`compta-mat-${id}`, ctx.scene);
    mat.diffuseTexture = texture;
    mat.emissiveColor = Color3.White();
    mat.emissiveTexture = texture;
    mat.disableLighting = true;
    plan.material = mat;
    plan.rotationQuaternion = new Quaternion();
    plan.isPickable = false;
    const e: Ecran = { plan, texture, mat, allume: undefined, saisi: ctx.component("ordinateur").get(id)?.logiciel === "saisi" };
    dessiner(e, false);
    return e;
  };
  const detruireEcran = (id: string) => {
    const e = ecrans.get(id);
    if (!e) return;
    e.plan.dispose();
    e.texture.dispose();
    e.mat.dispose();
    ecrans.delete(id);
  };
  // Les champs d'un composant arrivent parfois après onAdd : on (re)synchronise à chaque image, comme render.
  ctx.component("ordinateur").onRemove((_o, id) => detruireEcran(id));

  const decalage = new Vector3();
  const local = new Vector3();
  ctx.onFrame(() => {
    const transforms = ctx.component("transform");
    const moi = transforms.get(ctx.selfId);
    let meilleur: string | undefined;
    let dMin = PORTEE;
    const ordinateurs = ctx.component("ordinateur");
    const affiche = (l: string | undefined) => l === "compta" || l === "saisi";
    for (const [id, o] of ordinateurs.entries()) if (affiche(o.logiciel) && !ecrans.has(id)) ecrans.set(id, creerEcran(id));
    for (const id of ecrans.keys()) if (!affiche(ordinateurs.get(id)?.logiciel)) detruireEcran(id);
    let saisiProche = false;
    let enMarche = 0;
    for (const [id, e] of ecrans) {
      const saisi = ordinateurs.get(id)?.logiciel === "saisi";
      if (saisi !== e.saisi) {
        e.saisi = saisi;
        dessiner(e, false);
      }
      if (!saisi) enMarche++;
      const t = ctx.pose(id) ?? transforms.get(id); // là où l'ordinateur est dessiné
      if (!t) continue;
      // L'écran est collé sur la face -z locale de l'entité (et suit sa rotation).
      const q = e.plan.rotationQuaternion!;
      q.set(t.qx, t.qy, t.qz, t.qw);
      const profondeur = ctx.component("shape").get(id)?.sz ?? 0.08;
      local.set(0, 0, -(profondeur / 2 + 0.006)).rotateByQuaternionToRef(q, decalage);
      e.plan.position.set(t.x + decalage.x, t.y + decalage.y, t.z + decalage.z);
      if (moi) {
        const d = Math.hypot(moi.x - t.x, moi.z - t.z);
        if (saisi) saisiProche ||= d < PORTEE;
        else if (d < dMin) [dMin, meilleur] = [d, id];
      }
    }
    // Tout est saisi pendant qu'on travaille : la fenêtre se ferme.
    if (app.ouvert && enMarche === 0 && ecrans.size > 0) fermer();
    if (meilleur !== proche) {
      for (const id of [proche, meilleur]) {
        const e = id ? ecrans.get(id) : undefined;
        if (e) dessiner(e, id === meilleur);
      }
      proche = meilleur;
    }
    const texteIndice = proche ? "E : allumer GloubiCompta 3000" : "🔒 Ordinateur saisi par la banque";
    if (indice.textContent !== texteIndice) indice.textContent = texteIndice;
    indice.hidden = (!proche && !saisiProche) || app.ouvert;
  });

  /** Le livre a changé : écrans et application se mettent à jour. */
  function changement() {
    majBanque();
    for (const [id, e] of ecrans) dessiner(e, id === proche);
    app.maj();
  }

  demanderLivre();
}
