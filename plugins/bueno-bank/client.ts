/**
 * Côté client de la Bueno Bank : l'enseigne sur la façade, la bulle du banquier, et le guichet
 * (touche E près du banquier ou du coffre-fort) : bueno dollars, coffre, repas, prêt, sac.
 * Le Grand Jeûne (coffre vide) : la banderole « COFFRE VIDE DEPUIS X JOURS » sur les colonnes, les
 * slogans des pancartes, les chants et les annonces. Et la pétition (E au pupitre sous le portique),
 * qui s'imprime pour être affichée en vrai.
 * Le bâtiment lui-même vient du serveur (des `shape`).
 */
import { DynamicTexture, Matrix, MeshBuilder, StandardMaterial, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import {
  BANQUIER, BATIMENT, bd, COFFRE, depuisTexte, eur, GUICHET, joursVide, MANIF, ORIGINE, PETITION, PORTEE_COFFRE, PORTEE_GUICHET,
  PORTEE_PUPITRE, prixDollars, prixReassort, prixRepas, PUPITRE, QUETE, REGLES, SNACKS, totalPerdus,
} from "./regles.js";
import type { VueBueno, VuePetition } from "./server.js";
import "./types.js";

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
.bb .vide { padding:8px 10px; margin:4px 0 8px; border-radius:6px; background:#b3121f; color:#fff; font:700 13px system-ui, sans-serif; }
.bb .reassort { margin-top:8px; padding:8px 10px; border-radius:6px; background:#f1e2c8; }
.bb .petition { font-family:Georgia, serif; font-size:14px; line-height:1.5; background:#fffdf6; border:1px solid #e3cfa9; border-radius:6px; padding:10px 12px; margin-bottom:8px; }
.bb .petition h4 { margin:0 0 6px; font:700 16px Georgia, serif; color:#5b3a24; }
.bb textarea { width:100%; box-sizing:border-box; min-height:52px; padding:6px 8px; border:1px solid #c9a978; border-radius:6px; font:13px system-ui, sans-serif; resize:vertical; }
.bb .actions { display:flex; gap:8px; justify-content:flex-end; margin:6px 0 10px; flex-wrap:wrap; }
.bb button.gris { padding:5px 10px; border:0; border-radius:6px; background:#e3cfa9; color:#3b2412; font:600 13px system-ui, sans-serif; cursor:pointer; }
.bb .sig { padding:4px 0; border-bottom:1px solid #f0e2c8; } .bb .sig b { font-family:Georgia, serif; } .bb .sig i { color:#8a6d4a; }
.bb-slogan { position:absolute; transform:translate(-50%,-50%); padding:2px 6px; background:#fff7e8; color:#b3121f; border:1px solid #c9a978;
  font:900 11px/1.15 Impact, "Arial Black", system-ui, sans-serif; text-align:center; max-width:130px; pointer-events:none; }
.bb-chant { position:absolute; left:50%; bottom:110px; transform:translateX(-50%); max-width:min(640px,90vw); padding:6px 14px; border-radius:6px; text-align:center;
  background:rgba(179,18,31,.92); color:#fff; font:700 13px system-ui, sans-serif; pointer-events:none; box-shadow:0 2px 10px #0008; }
.bb-chant i { display:block; font-weight:400; font-style:italic; opacity:.92; }
.bb-annonce { position:absolute; top:150px; left:50%; transform:translateX(-50%); max-width:min(760px,90vw); padding:8px 16px; border-radius:6px;
  background:#b3121f; color:#fff; font:600 14px/1.35 system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center; pointer-events:none; }
.bb-annonce.fin { background:#2e7d32; }
.bb[hidden], .bb-indice[hidden], .bb-bulle[hidden], .bb-chant[hidden], .bb-annonce[hidden] { display:none; }
`;

type Onglet = "dollars" | "quete" | "coffre" | "repas" | "pret" | "sac";
const ONGLETS: Array<[Onglet, string]> = [["dollars", "💵 B$"], ["quete", "🔎 Quête"], ["coffre", "🔐 Coffre"], ["repas", "🍽️ Repas"], ["pret", "✍️ Prêt"], ["sac", "🎒 Sac"]];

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
  // Rangés par le plugin ecran : l'indice en zone d'action, les bueno dollars dans la barre des monnaies.
  const portefeuille = el("div", "bb-portefeuille");
  portefeuille.title = "Tes bueno dollars (Bueno Bank)";
  ctx.emit("ecran:placer", { el: indice, zone: "action" });
  const rangement = { el: portefeuille, zone: "monnaies" as const, ordre: 40, place: false };
  ctx.emit("ecran:placer", rangement);
  if (rangement.place) ctx.send("vue", {});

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
    } else if (onglet === "quete") {
      const n = totalPerdus(compte);
      enfants.push(
        el("div", jeuneDepuis ? "vide" : "petit", jeuneDepuis
          ? "🏦 « J'ai perdu tous mes snacks ! Ils sont éparpillés dans le monde : un peu sur les îles, et surtout en bas, sur l'Île Sauvage. Aidez-moi à les retrouver, je ne peux pas remplir le coffre sans eux. »"
          : "🏦 « Le coffre est plein, merci à tous ! Gardez l'œil ouvert : s'il se vide, je compterai encore sur vous. »"),
        el("div", "petit", `Les snacks perdus brillent par terre : passe dessus pour les ramasser, puis rapporte-les ici. Quand ${QUETE.objectif} snacks sont rendus (par tout le monde), le coffre est rempli et la manif s'arrête.`),
      );
      if (jeuneDepuis) enfants.push(ligne(el("span", "nom", "📦 Snacks rendus au banquier"), el("span", "prix", `${quete} / ${QUETE.objectif}`)));
      const poches = SNACKS.filter((s) => (compte.perdus[s.cle] ?? 0) > 0).map((s) => `${s.emoji} ${s.nom} × ${compte.perdus[s.cle]}`);
      enfants.push(el("div", "", poches.length ? `Dans tes poches : ${poches.join(", ")}.` : "Tu n'as aucun snack perdu dans les poches."));
      enfants.push(ligne(el("span", "nom", ""), bouton(n > 0 ? `Rendre ${n} snack${n > 1 ? "s" : ""}` : "Rendre", () => ctx.send("rendre", {}), n > 0 && !!jeuneDepuis)));
      if (compte.rendus) enfants.push(el("div", "petit", `Tu as rendu ${compte.rendus} snack${compte.rendus > 1 ? "s" : ""} au banquier en tout.`));
    } else if (onglet === "coffre") {
      if (jeuneDepuis) enfants.push(el("div", "vide", `🚨 Le coffre est vide ${depuisTexte(joursVide(jeuneDepuis, Date.now())).toLowerCase()}. Grand Jeûne : la manif est devant la banque.`));
      enfants.push(el("div", "petit", `Le vieux coffre-fort du fond (${REGLES.stockMax} de chaque quand il est plein). Il ne se remplit pas tout seul.`));
      for (const s of SNACKS) {
        const n = stock[s.cle] ?? 0;
        enfants.push(ligne(el("span", "nom", `${s.emoji} ${s.nom}`), el("span", "stock", n ? `${n} en stock` : "épuisé"), el("span", "prix", bd(s.prix)), bouton("Prendre", () => ctx.send("snack", { cle: s.cle }), n > 0 && compte.centimes >= s.prix)));
      }
      const r = el("div", "reassort");
      if (prixReassort(stock) > 0) {
        r.append(
          el("div", "", `🚚 Réassort : remplir tout le coffre coûte ${eur(prixReassort(stock))}, payés par la banque de l'entreprise (achats de marchandises).`),
          el("div", "petit", caisse),
          ligne(el("span", "nom", ""), bouton("Payer le réassort", () => ctx.send("reassort", {}), banque !== null && banque >= prixReassort(stock))),
        );
      } else r.append(el("div", "", "🚚 Le coffre est plein : pas besoin de réassort."));
      enfants.push(r);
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
    const cheques = v.compte.cheques.reduce((s, c) => s + c.dollars, 0);
    portefeuille.textContent = `💵 ${bd(v.compte.centimes)}`;
    portefeuille.title = `Tes bueno dollars (Bueno Bank)${cheques ? ` · chèques à encaisser : -${cheques} B$` : ""}`;
    recuA = performance.now();
    if (!fenetre.hidden) remplir();
  });
  ctx.onMessage<Record<string, number>>("stock", (s) => {
    if (!vue) return;
    vue.stock = s;
    if (!fenetre.hidden && onglet === "coffre") remplir();
  });
  ctx.onMessage<{ ok: boolean; texte: string }>("reponse", ({ ok, texte }) => {
    if (portefeuille.isConnected && fenetre.hidden) ctx.send("vue", {}); // le solde a pu bouger
    const m = pet.hidden ? msg : petMsg; // la pétition ou le guichet
    m.textContent = texte;
    m.className = `msg ${ok ? "oui" : "ko"}`;
  });

  let finBulle = 0;
  ctx.onMessage<{ texte: string }>("dit", ({ texte }) => {
    bulle.textContent = texte;
    finBulle = performance.now() + 6000;
  });
  ctx.onMessage<{ nom: string; snack: string; emoji: string }>("miam", ({ nom, snack, emoji }) => {
    const n = { texte: `${nom} mange un ${snack}.`, icone: emoji, duree: 4.5, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    const d = el("div", "", `${emoji} ${nom} mange un ${snack}.`);
    miam.append(d);
    setTimeout(() => (d.style.opacity = "0"), 4500);
    setTimeout(() => d.remove(), 5100);
  });

  // ---------------------------------------------------------------- le Grand Jeûne
  /** Moment où le coffre s'est vidé (0 s'il est plein) et signatures, lus sur l'entité `buenoJeune`. */
  let jeuneDepuis = 0;
  let signatures = 0;
  let quete = 0;

  // La banderole tendue devant les colonnes : « COFFRE VIDE DEPUIS X JOURS ».
  const banderole = (() => {
    const W = 1024;
    const H = 128;
    const tex = new DynamicTexture("bueno-banderole", { width: W, height: H }, scene, true);
    const plan = MeshBuilder.CreatePlane("bueno-banderole", { width: 12, height: 1.5 }, scene);
    plan.position.set(ORIGINE.x, ORIGINE.y + 4.3, ORIGINE.z + BATIMENT.P / 2 + BATIMENT.portique / 2 + 1.25);
    plan.rotation.y = Math.PI;
    plan.isPickable = false;
    const mat = new StandardMaterial("bueno-banderole-mat", scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.specularColor.set(0, 0, 0);
    mat.backFaceCulling = false;
    plan.material = mat;
    plan.setEnabled(false);
    let affiche = "";
    return (jours: number | null, n: number, q: number) => {
      const cle = jours === null ? "" : `${jours}/${n}/${q}`;
      if (cle === affiche) return;
      affiche = cle;
      plan.setEnabled(jours !== null);
      if (jours === null) return;
      const g = tex.getContext() as CanvasRenderingContext2D;
      g.fillStyle = "#fff7e8";
      g.fillRect(0, 0, W, H);
      g.strokeStyle = "#b3121f";
      g.lineWidth = 8;
      g.strokeRect(6, 6, W - 12, H - 12);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#b3121f";
      g.font = "900 58px Impact, 'Arial Black', system-ui, sans-serif";
      g.fillText(`COFFRE VIDE ${depuisTexte(jours)}`, W / 2, 50);
      g.fillStyle = "#5b3a24";
      g.font = "bold 28px Georgia, serif";
      g.fillText(`Snacks perdus retrouvés : ${q} / ${QUETE.objectif}  ·  Pétition : ${n} signature${n > 1 ? "s" : ""}`, W / 2, 100);
      tex.update();
    };
  })();

  const slogans = el("div");
  const chant = el("div", "bb-chant");
  const annonce = el("div", "bb-annonce");
  chant.hidden = annonce.hidden = true;
  const queteEl = el("div", "bb-quete");
  queteEl.hidden = true;
  ctx.ui.append(slogans, chant, annonce);
  // Le chant de la manif et la quête des snacks perdus : dans « En cours » (plugin ecran).
  ctx.emit("ecran:placer", { el: chant, zone: "encours", ton: "alerte" });
  ctx.emit("ecran:placer", { el: queteEl, zone: "encours", ton: "info" }); // sans ecran : pas affichée (la banderole le dit)
  let finChant = 0;
  let finAnnonce = 0;
  let texteChant = "";
  ctx.onMessage<{ texte: string }>("chant", ({ texte }) => {
    texteChant = texte;
    finChant = performance.now() + 7000;
  });
  ctx.onMessage<{ texte: string; type: string }>("annonce", ({ texte, type }) => {
    const n = { texte, icone: "🏦", ton: type === "fin" ? ("ok" as const) : ("alerte" as const), duree: 9, vue: false };
    ctx.emit("ecran:notif", n);
    if (n.vue) return;
    annonce.textContent = texte;
    annonce.className = `bb-annonce ${type}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 9000;
  });

  // ---------------------------------------------------------------- la pétition
  const pet = el("div", "bb");
  pet.hidden = true;
  ctx.ui.append(pet);
  const petFermer = el("button", "", "✕");
  const petTete = el("header");
  petTete.append(el("h3", "", "📜 La pétition"), petFermer);
  const petCorps = el("div", "corps");
  const petMsg = el("div", "msg");
  pet.append(petTete, petCorps, petMsg);
  const saisie = el("textarea");
  saisie.maxLength = PETITION.motMax;
  saisie.placeholder = "Un mot avec ta signature (facultatif) : ton snack préféré, ta colère, ta faim…";
  saisie.addEventListener("keydown", (e) => e.stopPropagation()); // E, Échap… s'écrivent, sans piloter le jeu
  let vuePet: VuePetition | undefined;
  let saisieTouchee = false;
  saisie.oninput = () => void (saisieTouchee = true);

  function remplirPetition() {
    const v = vuePet;
    const texte = el("div", "petition");
    texte.append(el("h4", "", PETITION.titre), el("div", "", PETITION.texte));
    if (!v) return void petCorps.replaceChildren(texte, el("div", "petit", "On cherche le registre…"));
    const etat = v.videDepuis
      ? `Le coffre du jeu est vide ${depuisTexte(joursVide(v.videDepuis, Date.now())).toLowerCase()}.`
      : "Le coffre du jeu est plein en ce moment, mais la pétition reste ouverte.";
    if (!saisieTouchee) saisie.value = v.mot;
    const signer = el("button", "ok", v.signe ? "Mettre à jour ma signature" : "✍️ Signer");
    signer.onclick = () => {
      petMsg.textContent = "…";
      petMsg.className = "msg";
      saisieTouchee = false;
      ctx.send("signer", { mot: saisie.value });
    };
    const imprimer = el("button", "gris", "🖨️ Imprimer la pétition");
    imprimer.onclick = () => imprimerPetition(v);
    const actions = el("div", "actions");
    if (v.signe) {
      const retirer = el("button", "gris", "Retirer ma signature");
      retirer.onclick = () => ctx.send("retirer", {});
      actions.append(retirer);
    }
    actions.append(imprimer, signer);
    const liste = el("div");
    liste.append(el("div", "petit", `${v.signatures.length} signature${v.signatures.length > 1 ? "s" : ""}. ${etat}`));
    for (const sig of [...v.signatures].reverse()) {
      const l = el("div", "sig");
      l.append(el("b", "", sig.nom), ` · ${new Date(sig.a).toLocaleDateString("fr-FR")}`);
      if (sig.mot) l.append(" · ", el("i", "", `« ${sig.mot} »`));
      liste.append(l);
    }
    petCorps.replaceChildren(texte, saisie, actions, liste);
  }

  /** La pétition en page imprimable (nouvel onglet, ou un fichier .html si le navigateur bloque l'onglet). */
  function imprimerPetition(v: VuePetition) {
    const doc = document.implementation.createHTMLDocument(PETITION.titre);
    const style = doc.createElement("style");
    style.textContent = `body{font:15px/1.5 Georgia,serif;color:#222;max-width:720px;margin:32px auto;padding:0 20px}
h1{font-size:26px;margin:0 0 4px;color:#5b3a24}.sous{color:#b3121f;font-weight:bold;margin-bottom:14px}
table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #bbb;padding:6px 4px;text-align:left;vertical-align:top}
th{font-size:13px;text-transform:uppercase;color:#5b3a24}.pied{margin-top:20px;font-size:12px;color:#777}`;
    doc.head.append(style);
    const t = (tag: string, texte: string, cls = "") => {
      const e = doc.createElement(tag);
      e.textContent = texte;
      if (cls) e.className = cls;
      return e;
    };
    doc.body.append(t("h1", `🍫 ${PETITION.titre}`));
    if (v.videDepuis) doc.body.append(t("div", `Dans le jeu, le coffre de la Bueno Bank est vide ${depuisTexte(joursVide(v.videDepuis, Date.now())).toLowerCase()}.`, "sous"));
    doc.body.append(t("p", PETITION.texte));
    const table = doc.createElement("table");
    const tete = doc.createElement("tr");
    for (const h of ["#", "Signataire", "Date", "Mot"]) tete.append(t("th", h));
    table.append(tete);
    v.signatures.forEach((sig, i) => {
      const tr = doc.createElement("tr");
      tr.append(t("td", String(i + 1)), t("td", sig.nom), t("td", new Date(sig.a).toLocaleDateString("fr-FR")), t("td", sig.mot));
      table.append(tr);
    });
    doc.body.append(table, t("div", `${v.signatures.length} signature${v.signatures.length > 1 ? "s" : ""}, recueillies dans gloubi, au pupitre de la Bueno Bank. Imprimé le ${new Date().toLocaleDateString("fr-FR")}.`, "pied"));
    const html = `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const w = window.open(url, "_blank");
    if (w) {
      w.addEventListener("load", () => {
        try {
          w.print();
        } catch {
          /* l'onglet reste ouvert : Ctrl+P */
        }
      });
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.download = "petition-bueno-bank.html";
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    petMsg.textContent = w ? "La pétition s'ouvre dans un nouvel onglet, prête à imprimer." : "La pétition est téléchargée (petition-bueno-bank.html) : ouvre-la et imprime-la.";
    petMsg.className = "msg oui";
  }

  const ouvrirPetition = () => {
    petMsg.textContent = "";
    saisieTouchee = false;
    pet.hidden = false;
    ctx.send("petition", {});
    remplirPetition();
  };
  const fermerPetition = () => {
    pet.hidden = true;
    ctx.canvas.focus();
  };
  petFermer.onclick = fermerPetition;
  ctx.onMessage<VuePetition>("petition", (v) => {
    vuePet = v;
    if (!pet.hidden) remplirPetition();
  });
  ctx.onMessage<{ texte: string }>("trouve", ({ texte }) => {
    const d = el("div", "", texte);
    miam.append(d);
    setTimeout(() => (d.style.opacity = "0"), 5500);
    setTimeout(() => d.remove(), 6100);
  });
  ctx.onMessage<{ nom: string; n: number }>("signe", ({ nom, n }) => {
    const d = el("div", "", `✍️ ${nom} signe la pétition de la Bueno Bank (${n} signature${n > 1 ? "s" : ""}).`);
    miam.append(d);
    setTimeout(() => (d.style.opacity = "0"), 4500);
    setTimeout(() => d.remove(), 5100);
  });

  // ---------------------------------------------------------------- E, et à chaque image
  let pres: Onglet | "petition" | undefined;
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code === "Escape" && !fenetre.hidden) return fermer();
      if (e.code === "Escape" && !pet.hidden) return fermerPetition();
      if (e.code !== "KeyE" || e.repeat || !pres) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (pres === "petition") return pet.hidden ? ouvrirPetition() : fermerPetition();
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
  /** Position à l'écran (px CSS) d'un point du monde, ou null s'il est derrière la caméra. */
  const ecran = (x: number, y: number, z: number) => {
    const w = ctx.engine.getRenderWidth();
    const h = ctx.engine.getRenderHeight();
    const p = Vector3.Project(proj.set(x, y, z), Matrix.IdentityReadOnly, scene.getTransformMatrix(), ctx.camera.viewport.toGlobal(w, h));
    if (p.z < 0 || p.z > 1) return null;
    const echelle = (largeurCss ||= ctx.canvas.clientWidth) / w;
    return { x: p.x * echelle, y: p.y * echelle };
  };
  ctx.onFrame(() => {
    const maintenant = performance.now();
    // L'état du jeûne (une seule entité).
    jeuneDepuis = 0;
    signatures = 0;
    quete = 0;
    for (const [, j] of ctx.component("buenoJeune").entries()) {
      jeuneDepuis = j.depuis;
      signatures = j.signatures;
      quete = j.quete;
    }
    banderole(jeuneDepuis ? joursVide(jeuneDepuis, Date.now()) : null, signatures, quete);
    const texteQuete = jeuneDepuis ? `🍫 Coffre de la Bueno Bank vide : snacks perdus rendus ${quete} / ${QUETE.objectif}` : "";
    queteEl.hidden = !texteQuete;
    if (queteEl.textContent !== texteQuete) queteEl.textContent = texteQuete;
    if (finAnnonce && maintenant > finAnnonce) annonce.hidden = !(finAnnonce = 0);

    const moi = ctx.component("transform").get(ctx.selfId);
    const d = (p: { x: number; z: number }) => (moi && Math.abs(moi.y - ORIGINE.y) < 4 ? Math.hypot(moi.x - p.x, moi.z - p.z) : Infinity);
    pres = d(COFFRE) <= PORTEE_COFFRE ? "coffre" : d(GUICHET) <= PORTEE_GUICHET ? "dollars" : d(PUPITRE) <= PORTEE_PUPITRE ? "petition" : undefined;
    if (pres !== "coffre" && pres !== "dollars" && !fenetre.hidden) fermer();
    if (pres !== "petition" && !pet.hidden) fermerPetition();
    const texteIndice =
      pres === "coffre" ? "E : ouvrir le coffre-fort" : pres === "petition" ? "E : signer la pétition de la Bueno Bank" : "E : parler au banquier de la Bueno Bank";
    indice.hidden = !pres || !fenetre.hidden || !pet.hidden;
    if (!indice.hidden && indice.textContent !== texteIndice) indice.textContent = texteIndice;
    // Le compte à rebours du repas avance tout seul.
    if (!fenetre.hidden && onglet === "repas" && vue?.digestion) {
      const minute = Math.ceil(Math.max(0, vue.digestion - (maintenant - recuA)) / 60_000);
      if (minute !== minuteAffichee) remplir();
      minuteAffichee = minute;
    }

    // Les chants du cortège, et les slogans des pancartes, quand on est dans le coin.
    const fenetreOuverte = !fenetre.hidden || !pet.hidden; // rien par-dessus le guichet ou la pétition
    const procheManif = !!jeuneDepuis && !fenetreOuverte && d(MANIF.centre) < 22;
    const montrerChant = procheManif && finChant > maintenant;
    chant.hidden = !montrerChant;
    if (montrerChant) {
      const t = `📣 « ${texteChant} »|Coffre vide ${depuisTexte(joursVide(jeuneDepuis, Date.now())).toLowerCase()} · snacks retrouvés ${quete}/${QUETE.objectif} · ${signatures} signature${signatures > 1 ? "s" : ""}`;
      if (chant.dataset.t !== t) {
        chant.dataset.t = t;
        const [a, b] = t.split("|");
        chant.replaceChildren(a!, el("i", "", b!));
      }
    }
    let n = 0;
    if (!fenetreOuverte && d(MANIF.centre) < 40) {
      const transforms = ctx.component("transform");
      for (const [id, p] of ctx.component("pancarteBueno").entries()) {
        const t = ctx.pose(id) ?? transforms.get(id);
        const e = t && ecran(t.x, t.y, t.z);
        if (!e) continue;
        const div = (slogans.children[n++] as HTMLElement | undefined) ?? slogans.appendChild(el("div", "bb-slogan"));
        if (div.textContent !== p.slogan) div.textContent = p.slogan;
        div.style.left = `${e.x}px`;
        div.style.top = `${e.y}px`;
      }
    }
    // Les snacks perdus proches : une étiquette qui brille au-dessus.
    if (moi) {
      const transforms = ctx.component("transform");
      for (const [id, sp] of ctx.component("snackPerdu").entries()) {
        const t = transforms.get(id);
        if (!t || Math.hypot(t.x - moi.x, t.y - moi.y, t.z - moi.z) > 28) continue;
        const def = SNACKS.find((s) => s.cle === sp.cle);
        const e = ecran(t.x, t.y, t.z);
        if (!def || !e) continue;
        const div = (slogans.children[n++] as HTMLElement | undefined) ?? slogans.appendChild(el("div", "bb-slogan"));
        const texte = `✨ ${def.emoji} ${def.nom} perdu`;
        if (div.textContent !== texte) div.textContent = texte;
        div.style.left = `${e.x}px`;
        div.style.top = `${e.y - 26}px`;
      }
    }
    while (slogans.childElementCount > n) slogans.lastElementChild!.remove();

    // La bulle au-dessus du banquier, si on est dans le coin.
    const p = finBulle > maintenant && d(BANQUIER) < 16 ? ecran(BANQUIER.x, ORIGINE.y + 2.5, BANQUIER.z) : null;
    bulle.hidden = !p;
    if (!p) return;
    bulle.style.left = `${p.x}px`;
    bulle.style.top = `${p.y}px`;
  });
}
