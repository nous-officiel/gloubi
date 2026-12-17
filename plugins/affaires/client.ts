/**
 * Côté client des affaires : l'écriteau au-dessus de chaque emplacement (à vendre, ou l'état de sa
 * caisse), l'affiche du panneau publicitaire, et la petite fenêtre (E près d'une affaire) pour
 * acheter, vider la caisse, recharger ou réparer. Les bâtiments viennent du serveur (des `shape`).
 */
import { DynamicTexture, Mesh, MeshBuilder, StandardMaterial } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import { type Affaire, AFFAIRES, affaire, caisseMax, eur, eurRond, REGLES } from "./regles.js";
import "./types.js";

const CSS = `
.af-indice { position:absolute; left:50%; bottom:26%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#1f3a2ae6; color:#bff5c8; font:600 14px system-ui, sans-serif; border:1px solid #4a8a5a; pointer-events:none; }
.af { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(420px,94vw); background:#f4fbf3; color:#17331f;
  font:14px/1.45 system-ui, sans-serif; border:3px solid #2e6b3e; border-radius:12px; box-shadow:0 10px 40px #000c; overflow:hidden; }
.af header { display:flex; align-items:center; gap:10px; padding:10px 14px; background:linear-gradient(90deg,#2e6b3e,#4a8a5a); color:#fff; }
.af header h3 { margin:0; font:800 18px system-ui, sans-serif; flex:1; } .af header button { background:none; border:0; color:#fff; font-size:18px; cursor:pointer; }
.af .corps { padding:10px 14px; display:flex; flex-direction:column; gap:6px; }
.af .petit { font-size:12px; color:#4b6b52; } .af .gros { font:700 20px ui-monospace, Menlo, monospace; }
.af .jauge { height:8px; border-radius:4px; background:#d7e8d6; overflow:hidden; } .af .jauge div { height:100%; background:#4a8a5a; }
.af .alerte { padding:6px 10px; border-radius:6px; background:#b3121f; color:#fff; font-weight:700; }
.af .boutons { display:flex; gap:8px; flex-wrap:wrap; }
.af button.ok { padding:6px 12px; border:0; border-radius:6px; background:#4a8a5a; color:#fff; font:700 13px system-ui, sans-serif; cursor:pointer; }
.af button.ok:disabled { opacity:.45; cursor:default; }
.af .msg { min-height:1.4em; padding:4px 14px 10px; font-size:13px; } .af .msg.ko { color:#b3121f; } .af .msg.oui { color:#2e6b3e; }
.af[hidden], .af-indice[hidden] { display:none; }
`;

type Vue = { achetee: boolean; caisse: number; stock: number; panne: boolean; arret: boolean };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

/** L'état d'une affaire en quelques mots. */
function etatTexte(a: Affaire, v: Vue): string {
  if (!v.achetee) return `À vendre : ${eurRond(a.prix)}`;
  if (v.panne) return "Vandalisée : à réparer";
  if (a.entretien === "recharge" && v.stock <= 0) return "Vide : à recharger";
  if (v.arret) return "À l'arrêt : plus de gloubis";
  if (v.caisse >= caisseMax(a)) return `Caisse pleine : ${eurRond(v.caisse)}`;
  return `Caisse : ${eur(v.caisse)}`;
}

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;
  const vues = new Map<string, Vue>();

  // ---------------------------------------------------------------- les écriteaux
  const ecriteaux = new Map<string, { tex: DynamicTexture; plan: Mesh; affiche: string }>();
  for (const a of AFFAIRES) {
    const W = 512;
    const H = 160;
    const tex = new DynamicTexture(`affaire-${a.cle}`, { width: W, height: H }, scene, true);
    const plan = MeshBuilder.CreatePlane(`affaire-${a.cle}`, { width: 2.6, height: 0.8 }, scene);
    plan.position.set(a.x, a.cle === "panneau" ? 8.2 : 3.4, a.z);
    plan.billboardMode = Mesh.BILLBOARDMODE_Y;
    plan.isPickable = false;
    const mat = new StandardMaterial(`affaire-${a.cle}-mat`, scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.specularColor.set(0, 0, 0);
    mat.backFaceCulling = false;
    tex.hasAlpha = true;
    mat.useAlphaFromDiffuseTexture = true;
    plan.material = mat;
    ecriteaux.set(a.cle, { tex, plan, affiche: "" });
  }
  const dessiner = (a: Affaire, v: Vue) => {
    const e = ecriteaux.get(a.cle);
    if (!e) return;
    const texte = etatTexte(a, v);
    const alerte = v.achetee && (v.panne || v.arret || (a.entretien === "recharge" && v.stock <= 0));
    const cle = `${texte}/${alerte}`;
    if (cle === e.affiche) return;
    e.affiche = cle;
    const g = e.tex.getContext() as CanvasRenderingContext2D;
    const W = 512;
    const H = 160;
    g.clearRect(0, 0, W, H);
    g.fillStyle = !v.achetee ? "#fff7e8ee" : alerte ? "#b3121fee" : "#1f3a2aee";
    g.beginPath();
    g.roundRect(4, 4, W - 8, H - 8, 22);
    g.fill();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = !v.achetee ? "#3b2412" : "#ffffff";
    g.font = "bold 40px system-ui, sans-serif";
    g.fillText(`${a.emoji} ${a.nom}`, W / 2, 52, W - 30);
    g.fillStyle = !v.achetee ? "#b3121f" : alerte ? "#ffffff" : "#bff5c8";
    g.font = "bold 44px system-ui, sans-serif";
    g.fillText(texte, W / 2, 112, W - 30);
    e.tex.update();
  };

  // L'affiche du panneau publicitaire (une fois acheté) : de la pub pour la soupe, évidemment.
  const panneau = affaire("panneau")!;
  const affiche = (() => {
    const W = 1024;
    const H = 480;
    const tex = new DynamicTexture("affaire-pub", { width: W, height: H }, scene, true);
    const g = tex.getContext() as CanvasRenderingContext2D;
    g.fillStyle = "#fbf6ea";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#7d5fa8";
    g.fillRect(0, 0, W, 110);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "900 80px Impact, 'Arial Black', system-ui, sans-serif";
    g.fillText("GLOUBI", W / 2, 58);
    g.fillStyle = "#3b2412";
    g.font = "900 76px Impact, 'Arial Black', system-ui, sans-serif";
    g.fillText("LA SOUPE QUI TOUILLE", W / 2, 210);
    g.font = "bold 46px Georgia, serif";
    g.fillStyle = "#b3121f";
    g.fillText("Ici votre publicité : 1 600 € de l'heure", W / 2, 320);
    g.font = "italic 36px Georgia, serif";
    g.fillStyle = "#5b3a24";
    g.fillText("(c'est vous qui encaissez)", W / 2, 400);
    tex.update();
    const plan = MeshBuilder.CreatePlane("affaire-pub", { width: 6.1, height: 2.9 }, scene);
    const angle = Math.atan2(-panneau.x, -panneau.z);
    plan.position.set(panneau.x + Math.sin(angle) * 0.16, 5.8, panneau.z + Math.cos(angle) * 0.16);
    plan.rotation.y = angle + Math.PI; // un plan regarde -z : on le retourne vers la Place
    plan.isPickable = false;
    const mat = new StandardMaterial("affaire-pub-mat", scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.specularColor.set(0, 0, 0);
    plan.material = mat;
    plan.setEnabled(false);
    return plan;
  })();

  // ---------------------------------------------------------------- la fenêtre
  const style = el("style");
  style.textContent = CSS;
  const indice = el("div", "af-indice");
  const fenetre = el("div", "af");
  indice.hidden = fenetre.hidden = true;
  ctx.ui.append(style, indice, fenetre);
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  const titre = el("h3");
  const fermerBtn = el("button", "", "✕");
  const tete = el("header");
  tete.append(titre, fermerBtn);
  const corps = el("div", "corps");
  const msg = el("div", "msg");
  fenetre.append(tete, corps, msg);

  let ouverte: Affaire | undefined;
  let afficheCle = "";
  const bouton = (texte: string, type: string, cle: string, actif = true) => {
    const b = el("button", "ok", texte);
    b.disabled = !actif;
    b.onclick = () => {
      msg.textContent = "…";
      msg.className = "msg";
      ctx.send(type, { cle });
    };
    return b;
  };
  function remplir(force = false) {
    const a = ouverte;
    if (!a) return;
    const v = vues.get(a.cle) ?? { achetee: false, caisse: 0, stock: 0, panne: false, arret: false };
    const cle = `${a.cle}/${v.achetee}/${Math.floor(v.caisse / 100)}/${Math.ceil(v.stock / 60)}/${v.panne}/${v.arret}`;
    if (!force && cle === afficheCle) return;
    afficheCle = cle;
    titre.textContent = `${a.emoji} ${a.nom}`;
    const enfants: HTMLElement[] = [];
    const entretien =
      a.entretien === "recharge"
        ? `Il faut le recharger : il ne vend que ${REGLES.rechargeMin} minutes après chaque recharge.`
        : a.entretien === "panne"
          ? "Elle est vandalisée de temps en temps (une fois par heure en moyenne) : il faut venir la réparer."
          : a.entretien === "gloubis"
            ? `Il consomme ${(a.gloubisParHeure! / 3600).toLocaleString("fr-FR")} gloubis par seconde, pris dans la marmite commune.`
            : "Rien à faire : il rapporte tout seul.";
    if (!v.achetee) {
      enfants.push(
        el("div", "", `Rapporte ${eur(a.parHeure)} par heure, même quand personne n'est connecté (caisse de ${REGLES.caisseHeures} h au plus).`),
        el("div", "petit", entretien),
        el("div", "petit", `Payé par la banque de l'entreprise : une immobilisation dans GloubiCompta, amortie en ${REGLES.dureeAmort} ans.`),
      );
      const b = el("div", "boutons");
      b.append(bouton(`Acheter pour ${eur(a.prix)}`, "acheter", a.cle));
      enfants.push(b);
    } else {
      if (v.panne) enfants.push(el("div", "alerte", "Vandalisée ! Elle ne rapporte plus rien."));
      else if (a.entretien === "recharge" && v.stock <= 0) enfants.push(el("div", "alerte", "Vide ! Il ne vend plus rien."));
      else if (v.arret) enfants.push(el("div", "alerte", "Plus de gloubis dans la marmite : le stand est à l'arrêt."));
      const max = caisseMax(a);
      const jauge = el("div", "jauge");
      const plein = el("div");
      plein.style.width = `${Math.min(100, (v.caisse / max) * 100)}%`;
      jauge.append(plein);
      enfants.push(el("div", "gros", `Caisse : ${eur(v.caisse)}`), jauge, el("div", "petit", `${eur(a.parHeure)} par heure de marche, ${eurRond(max)} au plus dans la caisse. ${entretien}`));
      if (a.entretien === "recharge") enfants.push(el("div", "petit", v.stock > 0 ? `Encore ${Math.ceil(v.stock / 60)} min de vente.` : "Plus rien à vendre."));
      const b = el("div", "boutons");
      b.append(bouton("Vider la caisse", "vider", a.cle, v.caisse >= REGLES.videMin));
      if (a.entretien === "recharge") b.append(bouton("Recharger", "recharger", a.cle, v.stock < REGLES.rechargeMin * 60 - 60));
      if (a.entretien === "panne") b.append(bouton("Réparer", "reparer", a.cle, v.panne));
      enfants.push(b);
    }
    corps.replaceChildren(...enfants);
  }
  const ouvrir = (a: Affaire) => {
    ouverte = a;
    msg.textContent = "";
    fenetre.hidden = false;
    remplir(true);
  };
  const fermer = () => {
    fenetre.hidden = true;
    ouverte = undefined;
    ctx.canvas.focus();
  };
  fermerBtn.onclick = fermer;

  ctx.onMessage<{ ok: boolean; texte: string }>("reponse", ({ ok, texte }) => {
    msg.textContent = texte;
    msg.className = `msg ${ok ? "oui" : "ko"}`;
  });
  ctx.onMessage<{ texte: string; ton: "ok" | "info" | "alerte" | "neutre" }>("annonce", ({ texte, ton }) => {
    ctx.emit("ecran:notif", { texte, ton, duree: 6 });
  });

  // ---------------------------------------------------------------- E, et à chaque image
  let pres: Affaire | undefined;
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code === "Escape" && !fenetre.hidden) return fermer();
      if (e.code !== "KeyE" || e.repeat || !pres) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (fenetre.hidden) ouvrir(pres);
      else fermer();
    } catch (err) {
      console.error("[affaires]", err);
    }
  });

  ctx.onFrame(() => {
    for (const [, c] of ctx.component("affaire").entries()) vues.set(c.cle, { achetee: c.achetee, caisse: c.caisse, stock: c.stock, panne: c.panne, arret: c.arret });
    for (const a of AFFAIRES) {
      const v = vues.get(a.cle);
      if (v) dessiner(a, v);
    }
    affiche.setEnabled(vues.get("panneau")?.achetee === true);

    const moi = ctx.component("transform").get(ctx.selfId);
    let proche: Affaire | undefined;
    let mieux = REGLES.portee;
    if (moi && Math.abs(moi.y) < 4) {
      for (const a of AFFAIRES) {
        const d = Math.hypot(moi.x - a.x, moi.z - a.z);
        if (d <= mieux) [proche, mieux] = [a, d];
      }
    }
    pres = proche;
    if (ouverte && ouverte !== pres) fermer();
    indice.hidden = !pres || !fenetre.hidden;
    if (pres && !indice.hidden) {
      const v = vues.get(pres.cle);
      const t = v?.achetee ? `E : ${pres.nom} (caisse ${eur(v.caisse)})` : `E : acheter ${pres.nom}`;
      if (indice.textContent !== t) indice.textContent = t;
    }
    if (!fenetre.hidden) remplir();
  });
}
