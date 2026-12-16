/**
 * Côté client de la Bueno Bank : l'enseigne sur la façade, la bulle du banquier, et le guichet
 * (touche E près du banquier ou du coffre-fort) : bueno dollars, coffre, repas, prêt, sac.
 * Le bâtiment lui-même vient du serveur (des `shape`).
 */
import { DynamicTexture, Matrix, MeshBuilder, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import { BANQUIER, BATIMENT, bd, COFFRE, eur, GUICHET, ORIGINE, PORTEE_COFFRE, PORTEE_GUICHET, prixDollars, prixRepas, REGLES, SNACKS } from "./regles.js";
import type { VueBueno } from "./server.js";

const CSS = `
.bb-indice { position:absolute; left:50%; bottom:26%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#4a2f1de6; color:#ffd166; font:600 14px system-ui, sans-serif; border:1px solid #f4a23c; pointer-events:none; }
.bb-bulle { position:absolute; transform:translate(-50%,-100%); max-width:280px; padding:6px 10px; border-radius:10px;
  background:#fff7e8; color:#3b2412; font:600 13px/1.3 system-ui, sans-serif; box-shadow:0 2px 8px #0008; pointer-events:none; border:1px solid #f4a23c; }
.bb-miam { position:absolute; left:12px; bottom:120px; display:flex; flex-direction:column; gap:4px; pointer-events:none; }
.bb-miam div { padding:4px 10px; border-radius:6px; background:#4a2f1dd9; color:#fff; font:13px system-ui, sans-serif; transition:opacity .5s; }
.bb { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(560px,95vw); max-height:86vh; display:flex; flex-direction:column;
  background:#fff9ee; color:#3b2412; font:14px/1.4 system-ui, sans-serif; border:3px solid #5b3a24; border-radius:12px; box-shadow:0 10px 40px #000c; overflow:hidden; }
.bb header { display:flex; align-items:center; gap:10px; padding:10px 14px; background:linear-gradient(90deg,#5b3a24,#8a5a33); color:#fff; }
.bb header h3 { margin:0; font:800 19px system-ui, sans-serif; flex:1; } .bb header .solde { font:700 16px ui-monospace, Menlo, monospace; color:#ffd166; }
.bb header button { background:none; border:0; color:#fff; font-size:18px; cursor:pointer; }
.bb nav { display:flex; gap:2px; padding:6px 8px 0; background:#f1e2c8; }
.bb nav button { flex:1; padding:6px 4px; border:0; border-radius:6px 6px 0 0; background:#e3cfa9; color:#5b3a24; font:600 13px system-ui, sans-serif; cursor:pointer; }
.bb nav button.on { background:#fff9ee; }
.bb .corps { padding:10px 14px; overflow:auto; }
.bb .ligne { display:flex; align-items:center; gap:8px; padding:4px 0; border-bottom:1px solid #f0e2c8; }
.bb .ligne .nom { flex:1; } .bb .ligne .prix { font:600 13px ui-monospace, Menlo, monospace; min-width:70px; text-align:right; }
.bb .ligne .stock { font-size:11px; color:#8a6d4a; min-width:56px; text-align:right; }
.bb button.ok { padding:5px 10px; border:0; border-radius:6px; background:#f4a23c; color:#3b2412; font:700 13px system-ui, sans-serif; cursor:pointer; }
.bb button.ok:disabled { opacity:.45; cursor:default; }
.bb .petit { font-size:12px; color:#8a6d4a; margin:6px 0; }
.bb .cheque { border:1px dashed #5b3a24; border-radius:6px; padding:8px 10px; margin:6px 0; background:#fffdf6; display:flex; align-items:center; gap:10px; font-family:Georgia, serif; }
.bb .cheque b { color:#b3121f; font-size:17px; }
.bb .msg { min-height:1.4em; padding:6px 14px 10px; font-size:13px; } .bb .msg.ko { color:#b3121f; } .bb .msg.oui { color:#2e7d32; }
.bb[hidden], .bb-indice[hidden], .bb-bulle[hidden] { display:none; }
`;

type Onglet = "dollars" | "coffre" | "repas" | "pret" | "sac";
const ONGLETS: Array<[Onglet, string]> = [["dollars", "💵 B$"], ["coffre", "🔐 Coffre"], ["repas", "🍽️ Repas"], ["pret", "✍️ Prêt"], ["sac", "🎒 Sac"]];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", texte = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = texte;
  return e;
};

export default function setup(ctx: ClientContext) {
  const { scene } = ctx;

  // ---------------------------------------------------------------- l'enseigne
  {
    const W = 1024;
    const H = 96;
    const tex = new DynamicTexture("bueno-enseigne", { width: W, height: H }, scene, true);
    const g = tex.getContext() as CanvasRenderingContext2D;
    g.fillStyle = "#fbf6ea";
    g.fillRect(0, 0, W, H);
    g.font = "bold 74px Georgia, 'Times New Roman', serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#5b3a24";
    g.fillText("BUENO  BANK", W / 2, H / 2 + 4);
    g.fillStyle = "#f4a23c";
    g.fillText("B$", 70, H / 2 + 4);
    g.fillText("B$", W - 70, H / 2 + 4);
    tex.update();
    const plan = MeshBuilder.CreatePlane("bueno-enseigne", { width: BATIMENT.L - 1.6, height: 0.8 }, scene);
    plan.position.set(ORIGINE.x, ORIGINE.y + BATIMENT.H + 0.85, ORIGINE.z + BATIMENT.P / 2 + BATIMENT.portique + 0.31);
    plan.rotation.y = Math.PI; // le plan regarde -z par défaut : on le tourne vers la Place
    plan.isPickable = false;
    const mat = new StandardMaterial("bueno-enseigne-mat", scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.specularColor.set(0, 0, 0);
    plan.material = mat;
  }

  // ---------------------------------------------------------------- l'interface
  const style = el("style");
  style.textContent = CSS;
  const indice = el("div", "bb-indice");
  const bulle = el("div", "bb-bulle");
  const miam = el("div", "bb-miam");
  const fenetre = el("div", "bb");
  indice.hidden = bulle.hidden = fenetre.hidden = true;
  ctx.ui.append(style, indice, bulle, miam, fenetre);

  const solde = el("span", "solde");
  const fermerBtn = el("button", "", "✕");
  const tete = el("header");
  tete.append(el("h3", "", "🏦 Bueno Bank"), solde, fermerBtn);
  const nav = el("nav");
  const corps = el("div", "corps");
  const msg = el("div", "msg");
  fenetre.append(tete, nav, corps, msg);
  const boutonsOnglets = new Map<Onglet, HTMLButtonElement>();
  for (const [cle, titre] of ONGLETS) {
    const b = el("button", "", titre);
    b.onclick = () => montrer(cle);
    nav.append(b);
    boutonsOnglets.set(cle, b);
  }

  let vue: VueBueno | undefined;
  let onglet: Onglet = "dollars";
  /** Moment (performance.now) où `vue.digestion` a été reçu. */
  let recuA = 0;

  const bouton = (texte: string, envoi: () => void, actif = true) => {
    const b = el("button", "ok", texte);
    b.disabled = !actif;
    b.onclick = () => {
      msg.textContent = "…";
      msg.className = "msg";
      envoi();
    };
    return b;
  };
  const ligne = (...enfants: Array<HTMLElement | string>) => {
    const l = el("div", "ligne");
    l.append(...enfants);
    return l;
  };

  function remplir() {
    if (!vue) return void corps.replaceChildren(el("div", "petit", "Le banquier cherche ton dossier…"));
    const { compte, stock, banque } = vue;
    const caisse = banque === null ? "La compta n'est pas là : la banque est fermée." : `Banque de l'entreprise (compte 512) : ${eur(banque)}.`;
    solde.textContent = bd(compte.centimes);
    for (const [cle, b] of boutonsOnglets) b.className = cle === onglet ? "on" : "";
    const enfants: HTMLElement[] = [];
    if (onglet === "dollars") {
      enfants.push(el("div", "petit", `1 bueno dollar = 1 €, payé par la banque de l'entreprise (GloubiCompta). ${caisse}`));
      for (const n of REGLES.paquets) {
        enfants.push(ligne(el("span", "nom", `${n} B$`), el("span", "prix", eur(prixDollars(n))), bouton("Acheter", () => ctx.send("dollars", { n }), banque !== null && banque >= prixDollars(n))));
      }
    } else if (onglet === "coffre") {
      enfants.push(el("div", "petit", `Le vieux coffre-fort du fond. Réassort : un de chaque toutes les ${REGLES.reassort / 60} minutes (${REGLES.stockMax} max).`));
      for (const s of SNACKS) {
        const n = stock[s.cle] ?? 0;
        enfants.push(ligne(el("span", "nom", `${s.emoji} ${s.nom}`), el("span", "stock", n ? `${n} en stock` : "épuisé"), el("span", "prix", bd(s.prix)), bouton("Prendre", () => ctx.send("snack", { cle: s.cle }), n > 0 && compte.centimes >= s.prix)));
      }
    } else if (onglet === "repas") {
      const reste = Math.max(0, vue.digestion - (performance.now() - recuA));
      enfants.push(
        el("div", "", `Offre un repas au banquier : il te donne ${bd(REGLES.repas.gain)}.`),
        el("div", "petit", `Le repas coûte ${eur(prixRepas())}, payés par la banque de l'entreprise. Ensuite il digère ${REGLES.repas.attenteMs / 60_000} minutes. ${caisse}`),
        ligne(el("span", "nom", reste > 0 ? `😴 Il digère encore ${Math.ceil(reste / 60_000)} min` : "🍽️ Il a faim"), bouton("Payer le repas", () => ctx.send("repas", {}), reste <= 0 && banque !== null && banque >= prixRepas())),
      );
    } else if (onglet === "pret") {
      enfants.push(el("div", "petit", `Les B$ arrivent tout de suite sur ton compte. En échange, tu reçois un chèque de -X B$. L'encaisser retire X B$ de ton compte : c'est le remboursement. ${REGLES.chequesMax} chèques en cours au plus.`));
      for (const m of REGLES.prets) enfants.push(ligne(el("span", "nom", `Emprunter ${m} B$`), bouton("Signer", () => ctx.send("pret", { dollars: m }), compte.cheques.length < REGLES.chequesMax)));
      if (compte.cheques.length) enfants.push(el("div", "", "Tes chèques :"));
      for (const ch of compte.cheques) {
        const c = el("div", "cheque");
        const txt = el("span", "nom");
        txt.append(`Bueno Bank · chèque n° ${ch.n} · `, el("b", "", `-${ch.dollars} B$`));
        txt.style.flex = "1";
        c.append(txt, bouton("Encaisser", () => ctx.send("encaisser", { n: ch.n }), compte.centimes >= ch.dollars * 100));
        enfants.push(c);
      }
    } else {
      const contenu = SNACKS.filter((s) => (compte.sac[s.cle] ?? 0) > 0);
      if (!contenu.length) enfants.push(el("div", "petit", "Ton sac est vide. Le coffre-fort est au fond de la banque."));
      for (const s of contenu) enfants.push(ligne(el("span", "nom", `${s.emoji} ${s.nom} × ${compte.sac[s.cle]}`), bouton("Manger", () => ctx.send("manger", { cle: s.cle }))));
      enfants.push(el("div", "petit", `${compte.manges} snack${compte.manges > 1 ? "s" : ""} mangé${compte.manges > 1 ? "s" : ""} en tout. Le sac se garde d'une partie à l'autre.`));
    }
    corps.replaceChildren(...enfants);
  }
  function montrer(o: Onglet) {
    onglet = o;
    remplir();
  }
  const ouvrir = (o: Onglet) => {
    msg.textContent = "";
    fenetre.hidden = false;
    ctx.send("vue", {});
    montrer(o);
  };
  const fermer = () => {
    fenetre.hidden = true;
    ctx.canvas.focus();
  };
  fermerBtn.onclick = fermer;

  ctx.onMessage<VueBueno>("vue", (v) => {
    vue = v;
    recuA = performance.now();
    if (!fenetre.hidden) remplir();
  });
  ctx.onMessage<Record<string, number>>("stock", (s) => {
    if (!vue) return;
    vue.stock = s;
    if (!fenetre.hidden && onglet === "coffre") remplir();
  });
  ctx.onMessage<{ ok: boolean; texte: string }>("reponse", ({ ok, texte }) => {
    msg.textContent = texte;
    msg.className = `msg ${ok ? "oui" : "ko"}`;
  });

  let finBulle = 0;
  ctx.onMessage<{ texte: string }>("dit", ({ texte }) => {
    bulle.textContent = texte;
    finBulle = performance.now() + 6000;
  });
  ctx.onMessage<{ nom: string; snack: string; emoji: string }>("miam", ({ nom, snack, emoji }) => {
    const d = el("div", "", `${emoji} ${nom} mange un ${snack}.`);
    miam.append(d);
    setTimeout(() => (d.style.opacity = "0"), 4500);
    setTimeout(() => d.remove(), 5100);
  });

  // ---------------------------------------------------------------- E, et à chaque image
  let pres: Onglet | undefined;
  window.addEventListener("keydown", (e) => {
    try {
      if (!fenetre.hidden && e.code === "Escape") return fermer();
      if (e.code !== "KeyE" || e.repeat || !pres) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (fenetre.hidden) ouvrir(pres);
      else fermer();
    } catch (err) {
      console.error("[bueno-bank]", err);
    }
  });

  const proj = new Vector3();
  let minuteAffichee = -1;
  let largeurCss = 0;
  ctx.engine.onResizeObservable.add(() => void (largeurCss = 0));
  ctx.onFrame(() => {
    const moi = ctx.component("transform").get(ctx.selfId);
    const d = (p: { x: number; z: number }) => (moi && Math.abs(moi.y - ORIGINE.y) < 4 ? Math.hypot(moi.x - p.x, moi.z - p.z) : Infinity);
    pres = d(COFFRE) <= PORTEE_COFFRE ? "coffre" : d(GUICHET) <= PORTEE_GUICHET ? "dollars" : undefined;
    if (!pres && !fenetre.hidden) fermer();
    const texteIndice = pres === "coffre" ? "E : ouvrir le coffre-fort" : "E : parler au banquier de la Bueno Bank";
    indice.hidden = !pres || !fenetre.hidden;
    if (!indice.hidden && indice.textContent !== texteIndice) indice.textContent = texteIndice;
    // Le compte à rebours du repas avance tout seul.
    if (!fenetre.hidden && onglet === "repas" && vue?.digestion) {
      const minute = Math.ceil(Math.max(0, vue.digestion - (performance.now() - recuA)) / 60_000);
      if (minute !== minuteAffichee) remplir();
      minuteAffichee = minute;
    }

    // La bulle au-dessus du banquier, si on est dans le coin.
    const visible = finBulle > performance.now() && d(BANQUIER) < 16;
    bulle.hidden = !visible;
    if (!visible) return;
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(proj.set(BANQUIER.x, ORIGINE.y + 2.5, BANQUIER.z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    const echelle = (largeurCss ||= ctx.canvas.clientWidth) / w;
    bulle.hidden = p.z < 0 || p.z > 1;
    bulle.style.left = `${p.x * echelle}px`;
    bulle.style.top = `${p.y * echelle}px`;
  });
}
