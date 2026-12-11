/**
 * Le Centre spatial gloubique (client) :
 *  - près du pupitre, touche E : la fenêtre du centre de contrôle (conception de la fusée avec son
 *    bilan en direct, contrats, lancement, télémétrie, courbes, trajectoire et orbite, journal) ;
 *  - pour tout le monde pendant un vol : un bandeau de suivi, les annonces, le grand écran de l'île ;
 *  - les flammes et la fumée des moteurs (entités `tuyere`), et les sons (plugin son).
 * La fusée elle-même est faite de `shape` (plugin render) que le serveur déplace.
 */
import { Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Quaternion, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../son/types.js";
import { type Contrat, euros, prixHT, TVA } from "./contrats.js";
import { CONTROLE, ECRAN, PORTEE_CONTROLE } from "./lieu.js";
import { bilan, type Conception, type Evenement, LIMITES, MODELES, MOTEURS, moteur, normaliserConception, orbite, RESERVOIRS, TERRE } from "./physique.js";
import type { EtatMission, Historique, Records, Telemetrie } from "./server.js";
import "./types.js";

const WARPS = [1, 2, 5, 10, 25, 50, 100];
const DV_ORBITE = 9_300;

interface Etat {
  etat: EtatMission;
  compte: number;
  warp: number;
  conception: Conception;
  contrats: Contrat[];
  contrat: string;
  payee: boolean;
  lanceur: string;
  records: Records;
  historique: Historique[];
  enVol: Conception | null;
}

const CSS = `
.fz { font:13px/1.35 system-ui, sans-serif; color:#e8f1ff; }
.fz [hidden] { display:none !important; }
.fz-indice { position:absolute; left:50%; bottom:26%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#0b1830e6; color:#7fd8ff; font:600 14px system-ui, sans-serif; border:1px solid #2f7dd1; pointer-events:none; }
.fz-annonce { position:absolute; top:150px; left:50%; transform:translateX(-50%); max-width:min(760px,90vw); padding:8px 16px; border-radius:6px;
  background:#0b1830; color:#fff; font:600 14px/1.35 system-ui, sans-serif; box-shadow:0 2px 14px #000a; text-align:center; pointer-events:none; border:1px solid #2f7dd1; }
.fz-annonce.succes { background:#0f4d2a; border-color:#3ddc84; } .fz-annonce.echec { background:#6b1010; border-color:#ff5252; } .fz-annonce.alerte { background:#5c4200; }
.fz-hud { position:absolute; bottom:62px; left:50%; transform:translateX(-50%); padding:5px 14px; border-radius:8px; background:#06101fd9;
  border:1px solid #2f7dd1; font:600 13px ui-monospace, Menlo, monospace; pointer-events:none; white-space:nowrap; }
.fz-hud b { color:#7fd8ff; } .fz-compte { font-size:22px; color:#ffcf40; }
.fz-fen { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:min(1040px,97vw); height:min(700px,94vh); display:flex; flex-direction:column;
  background:#081226f5; border:1px solid #2f7dd1; border-radius:10px; box-shadow:0 12px 50px #000d; pointer-events:auto; }
.fz-tete { display:flex; align-items:center; gap:6px; padding:8px 12px; border-bottom:1px solid #1d3b66; }
.fz-tete h2 { margin:0 12px 0 0; font:700 16px system-ui, sans-serif; color:#7fd8ff; letter-spacing:.5px; }
.fz-tete .esp { flex:1; }
.fz button { background:#163056; color:#e8f1ff; border:1px solid #2f7dd1; border-radius:5px; padding:5px 10px; font:600 12px system-ui, sans-serif; cursor:pointer; }
.fz button:hover:not(:disabled) { background:#21477f; } .fz button:disabled { opacity:.45; cursor:default; }
.fz button.actif { background:#2f7dd1; } .fz button.go { background:#178a3c; border-color:#3ddc84; font-size:15px; padding:8px 18px; }
.fz button.stop { background:#9b1c1c; border-color:#ff5252; }
.fz-corps { flex:1; overflow:auto; padding:10px 12px; }
.fz input, .fz select { background:#0e1d38; color:#e8f1ff; border:1px solid #2a4c7d; border-radius:4px; padding:3px 5px; font:12px system-ui, sans-serif; }
.fz input[type=number] { width:78px; }
.fz table { border-collapse:collapse; } .fz td, .fz th { padding:3px 6px; text-align:left; border-bottom:1px solid #15294a; }
.fz th { color:#7fd8ff; font-weight:600; font-size:12px; }
.fz .num { text-align:right; font-family:ui-monospace, Menlo, monospace; }
.fz .ko { color:#ff7373; } .fz .ok { color:#5ee39a; } .fz .att { color:#ffcf40; } .fz .gris { color:#8aa0c0; }
.fz-grille { display:grid; grid-template-columns:repeat(4, 1fr); gap:6px; }
.fz-tm { background:#0e1d38; border:1px solid #1d3b66; border-radius:6px; padding:4px 8px; }
.fz-tm .l { font-size:11px; color:#8aa0c0; } .fz-tm .v { font:700 17px ui-monospace, Menlo, monospace; }
.fz-cols { display:flex; gap:12px; } .fz-cols > div { flex:1; min-width:0; }
.fz canvas { background:#030a17; border:1px solid #1d3b66; border-radius:6px; width:100%; display:block; }
.fz-journal { height:170px; overflow:auto; background:#030a17; border:1px solid #1d3b66; border-radius:6px; padding:4px 8px; font:12px ui-monospace, Menlo, monospace; }
.fz-journal .etape { color:#7fd8ff; } .fz-journal .alerte { color:#ffcf40; } .fz-journal .succes { color:#5ee39a; } .fz-journal .echec { color:#ff7373; }
.fz-msg { min-height:1.3em; margin:6px 0; } .fz-aide { color:#8aa0c0; font-size:12px; margin:4px 0 10px; }
.fz h3 { margin:12px 0 6px; font:700 13px system-ui, sans-serif; color:#7fd8ff; text-transform:uppercase; letter-spacing:.6px; }
.fz-contrat { display:block; padding:6px 8px; margin:4px 0; border:1px solid #1d3b66; border-radius:6px; cursor:pointer; }
.fz-contrat.choisi { border-color:#3ddc84; background:#0f2e22; }
.fz-ecran-bas { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:8px; }
`;

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], "style">> & { style?: string } = {}, ...enfants: Array<Node | string>) => {
  const e = document.createElement(tag);
  const { style, ...reste } = props;
  Object.assign(e, reste);
  if (style) e.setAttribute("style", style);
  e.append(...enfants);
  return e;
};
const fmt = (n: number, d = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const km = (m: number) => `${fmt(m / 1000, m < 100_000 ? 1 : 0)} km`;
const vitesse = (ms: number) => (ms >= 1000 ? `${fmt(ms / 1000, 2)} km/s` : `${fmt(ms)} m/s`);
const tonnes = (kg: number) => (kg >= 1000 ? `${fmt(kg / 1000, kg < 10_000 ? 1 : 0)} t` : `${fmt(kg)} kg`);
const horloge = (t: number) => {
  const s = Math.max(0, Math.floor(t));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  return `T+${hh ? `${hh}:` : ""}${String(mm).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
const PHASES: Record<string, string> = { maintien: "Maintien au sol", ascension: "Ascension", guidage: "Guidage", orbite: "En orbite", chute: "Retombée", termine: "Terminé" };
const RESULTATS: Record<string, string> = {
  orbite: "✅ En orbite",
  suborbital: "↘ Suborbital",
  crash: "💥 Écrasée",
  explosion: "💥 Explosion",
  clouee: "🪨 Clouée au sol",
  evasion: "🌌 Évasion",
  abandon: "🧨 Sauvegarde",
};

export default function setup(ctx: ClientContext) {
  ctx.ui.style.zIndex = "6";
  const racine = h("div", { className: "fz" });
  const style = h("style");
  style.textContent = CSS;
  const indice = h("div", { className: "fz-indice", hidden: true }, "E : centre de contrôle spatial");
  const annonce = h("div", { className: "fz-annonce", hidden: true });
  const hud = h("div", { className: "fz-hud", hidden: true });
  const fen = h("div", { className: "fz-fen", hidden: true });
  racine.append(style, indice, annonce, hud, fen);
  ctx.ui.append(racine);

  let etat: Etat | undefined;
  let trace: Telemetrie[] = [];
  let journal: Evenement[] = [];
  let derniere: Telemetrie | undefined;
  let brouillon: Conception = structuredClone(MODELES[0]!);
  let modifie = false;
  let contratChoisi = "";
  let onglet: "conception" | "vol" | "contrats" = "conception";
  let finAnnonce = 0;

  // ---------------------------------------------------------------- la fenêtre
  const msg = h("div", { className: "fz-msg" });
  const corps = h("div", { className: "fz-corps" });
  const boutonsOnglets = {
    conception: h("button", { onclick: () => montrer("conception") }, "🛠️ Conception"),
    vol: h("button", { onclick: () => montrer("vol") }, "🚀 Vol"),
    contrats: h("button", { onclick: () => montrer("contrats") }, "📜 Contrats & records"),
  };
  const fermerBtn = h("button", { onclick: () => fermer() }, "Fermer (Échap)");
  fen.append(h("div", { className: "fz-tete" }, h("h2", {}, "CENTRE SPATIAL GLOUBIQUE"), boutonsOnglets.conception, boutonsOnglets.vol, boutonsOnglets.contrats, h("span", { className: "esp" }), fermerBtn), corps);

  const ouvrir = () => {
    fen.hidden = false;
    montrer(etat && etat.etat !== "pret" ? "vol" : onglet);
  };
  const fermer = () => {
    fen.hidden = true;
    ctx.canvas.focus();
  };
  const montrer = (o: typeof onglet) => {
    onglet = o;
    for (const [k, b] of Object.entries(boutonsOnglets)) b.classList.toggle("actif", k === o);
    msg.textContent = "";
    if (o === "conception") dessinerConception();
    else if (o === "vol") dessinerVol();
    else dessinerContrats();
  };

  // ---------------------------------------------------------------- onglet conception
  const vueBilan = h("div");
  function dessinerConception() {
    const c = brouillon;
    const modeles = h("select", {}, ...MODELES.map((m, i) => h("option", { value: String(i) }, m.nom)));
    const charger = h("button", {
      onclick: () => {
        brouillon = structuredClone(MODELES[Number(modeles.value)] ?? MODELES[0]!);
        modifie = true;
        dessinerConception();
      },
    }, "Charger ce modèle");
    const nom = h("input", { value: c.nom, maxLength: 40, style: "width:200px", oninput: () => ((c.nom = nom.value), changer(false)) });
    const nombre = (valeur: number, min: number, max: number, pas: number, maj: (v: number) => void) => {
      const i = h("input", { type: "number", value: String(valeur), min: String(min), max: String(max), step: String(pas) });
      i.oninput = () => {
        const v = Number(i.value);
        if (Number.isFinite(v)) maj(v);
        changer(false);
      };
      return i;
    };

    const lignes = c.etages.map((e, i) => {
      const mot = h("select", {}, ...MOTEURS.map((m) => h("option", { value: m.id, selected: m.id === e.moteur, title: m.description }, `${m.nom} (${RESERVOIRS[m.ergols].nom})`)));
      mot.onchange = () => ((e.moteur = mot.value), changer(true));
      const diam = h("select", {}, ...LIMITES.diametres.map((d) => h("option", { value: String(d), selected: d === e.diametre }, `${fmt(d, 1)} m`)));
      diam.onchange = () => ((e.diametre = Number(diam.value)), changer(false));
      const suppr = h("button", { disabled: c.etages.length <= 1, onclick: () => (c.etages.splice(i, 1), changer(true)) }, "✕");
      return h("tr", {},
        h("td", {}, `${i + 1}`),
        h("td", {}, mot),
        h("td", {}, nombre(e.nombre, 1, LIMITES.moteurs, 1, (v) => (e.nombre = v))),
        h("td", {}, nombre(e.ergols / 1000, 0.05, LIMITES.ergolsMax / 1000, 1, (v) => (e.ergols = v * 1000))),
        h("td", {}, diam),
        h("td", {}, suppr));
    });
    const ajouter = h("button", {
      disabled: c.etages.length >= LIMITES.etages,
      onclick: () => {
        const dernier = c.etages.at(-1)!;
        c.etages.push({ moteur: "vinchi", nombre: 1, ergols: Math.max(1000, Math.round(dernier.ergols / 5)), diametre: dernier.diametre });
        changer(true);
      },
    }, "+ Étage au-dessus");
    const coiffe = h("input", { type: "checkbox", checked: c.coiffe });
    coiffe.onchange = () => ((c.coiffe = coiffe.checked), changer(false));
    const p = c.plan;
    const envoyer = h("button", { className: "go", onclick: () => ctx.send("concevoir", normaliserConception(brouillon)) }, "Mettre sur le pas de tir");

    corps.replaceChildren(
      h("div", { className: "fz-aide" }, "Conçois ta fusée de bas en haut. Il faut environ 9 300 m/s de Δv pour l'orbite basse, et une poussée d'au moins 1,2 fois le poids au décollage. Les noms ne ressemblent à rien de connu, évidemment."),
      h("div", { className: "fz-ecran-bas" }, modeles, charger, h("span", { className: "esp" }), "Nom : ", nom),
      h("h3", {}, "Étages (du bas vers le haut)"),
      h("table", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "Moteur"), h("th", {}, "Nombre"), h("th", {}, "Ergols (t)"), h("th", {}, "Diamètre"), h("th", {})), ...lignes),
      h("div", { className: "fz-ecran-bas" }, ajouter),
      h("h3", {}, "Charge utile et plan de vol"),
      h("div", { className: "fz-ecran-bas" },
        "Satellite (kg) ", nombre(c.charge, 0, LIMITES.chargeMax, 100, (v) => (c.charge = v)),
        h("label", {}, coiffe, " coiffe"),
        " · Orbite visée (km) ", nombre(p.altitudeCible / 1000, 150, 2000, 10, (v) => (p.altitudeCible = v * 1000)),
        " · Bascule à (m/s) ", nombre(p.vitesseBascule, 10, 300, 5, (v) => (p.vitesseBascule = v)),
        " de (°) ", nombre(p.angleBascule, 0, 25, 0.5, (v) => (p.angleBascule = v)),
        " · Limite (g) ", nombre(p.limiteG, 1.5, 10, 0.5, (v) => (p.limiteG = v))),
      h("h3", {}, "Bilan"),
      vueBilan,
      h("div", { className: "fz-ecran-bas" }, envoyer, msg),
    );
    majBilan();
  }
  const changer = (redessiner: boolean) => {
    modifie = true;
    if (redessiner) dessinerConception();
    else majBilan();
  };
  function majBilan() {
    const c = normaliserConception(brouillon);
    const b = bilan(c);
    const lignes = b.etages.map((e, i) =>
      h("tr", {},
        h("td", {}, `${i + 1}`),
        h("td", { className: "num" }, tonnes(e.masseInitiale)),
        h("td", { className: "num" }, `${fmt(e.dv)} m/s`),
        h("td", { className: `num ${i === 0 && e.twr < 1.2 ? "ko" : e.twr < 0.5 ? "att" : ""}` }, fmt(e.twr, 2)),
        h("td", { className: "num" }, `${fmt(e.combustion)} s`),
        h("td", { className: "num" }, `${fmt(e.longueur, 1)} m`)));
    const alertes: string[] = [];
    if (b.twrDecollage < 1) alertes.push("⛔ Poussée inférieure au poids : la fusée ne décollera pas.");
    else if (b.twrDecollage < 1.2) alertes.push("⚠️ Décollage très mou (poussée/poids < 1,2).");
    if (b.dv < DV_ORBITE) alertes.push(`⚠️ Δv de ${fmt(b.dv)} m/s : trop juste pour l'orbite (vol suborbital probable).`);
    const premier = moteur(c.etages[0]!.moteur);
    if (premier.ispSol < 200) alertes.push(`⚠️ ${premier.nom} au premier étage : sa tuyère est faite pour le vide.`);
    if (!c.coiffe && c.charge > 100) alertes.push("⚠️ Pas de coiffe : le satellite prend l'air de face.");
    const ht = prixHT(b.prix);
    vueBilan.replaceChildren(
      h("table", {}, h("tr", {}, h("th", {}, "Étage"), h("th", {}, "Masse"), h("th", {}, "Δv"), h("th", {}, "Poussée/poids"), h("th", {}, "Combustion"), h("th", {}, "Longueur")), ...lignes),
      h("div", { className: "fz-ecran-bas" },
        h("b", {}, `Δv total ${fmt(b.dv)} m/s`), " · ",
        `masse ${tonnes(b.masse)} · hauteur ${fmt(b.hauteur, 1)} m · `,
        h("b", {}, `prix ${euros(ht)} HT`), h("span", { className: "gris" }, ` (${euros(Math.round(ht * (1 + TVA)))} TTC)`)),
      ...alertes.map((a) => h("div", { className: a.startsWith("⛔") ? "ko" : "att" }, a)),
    );
  }

  // ---------------------------------------------------------------- onglet vol
  const tm = (label: string) => {
    const v = h("div", { className: "v" }, "—");
    return { el: h("div", { className: "fz-tm" }, h("div", { className: "l" }, label), v), v };
  };
  const tms = {
    t: tm("Temps"), phase: tm("Phase"), h: tm("Altitude"), v: tm("Vitesse orbitale"),
    va: tm("Vitesse air / Mach"), q: tm("Pression dynamique"), acc: tm("Accélération"), gaz: tm("Gaz / Poussée"),
    apo: tm("Apogée"), peri: tm("Périgée"), masse: tm("Masse"), etage: tm("Étage / ergols"),
  };
  const courbes = h("canvas", { width: 560, height: 170 });
  const carte = h("canvas", { width: 560, height: 130 });
  const vueOrbite = h("canvas", { width: 300, height: 260 });
  const journalEl = h("div", { className: "fz-journal" });
  const choixContrat = h("select");
  const lancer = h("button", { className: "go", onclick: () => {
    if (modifie) ctx.send("concevoir", normaliserConception(brouillon));
    modifie = false;
    ctx.send("lancer", contratChoisi ? { contrat: contratChoisi } : {});
  } }, "🚀 LANCER");
  const abandon = h("button", { className: "stop", onclick: () => ctx.send("abandon", {}) }, "🧨 Abandon");
  const warps = WARPS.map((w) => h("button", { onclick: () => ctx.send("warp", { facteur: w }) }, `×${w}`));
  const infoLancement = h("span", { className: "gris" });
  choixContrat.onchange = () => (contratChoisi = choixContrat.value);

  function dessinerVol() {
    corps.replaceChildren(
      h("div", { className: "fz-ecran-bas" }, "Contrat : ", choixContrat, lancer, abandon, h("span", {}, " Accélérer : "), ...warps),
      h("div", { className: "fz-ecran-bas" }, infoLancement, msg),
      h("div", { className: "fz-grille", style: "margin-top:8px" }, ...Object.values(tms).map((x) => x.el)),
      h("div", { className: "fz-cols", style: "margin-top:8px" },
        h("div", {}, h("h3", {}, "Altitude et vitesse"), courbes, h("h3", {}, "Profil (altitude / distance au sol)"), carte),
        h("div", { style: "flex:0 0 300px" }, h("h3", {}, "Trajectoire et orbite"), vueOrbite, h("h3", {}, "Journal de bord"), journalEl)),
    );
    majVol();
    majJournal();
    dessinerGraphes();
  }
  function majVol() {
    if (!etat) return;
    const e = etat.etat;
    const c = e === "pret" ? normaliserConception(brouillon) : (etat.enVol ?? etat.conception);
    // Le menu des contrats.
    const options = [h("option", { value: "" }, "Aucun (vol d'essai)"), ...etat.contrats.map((k) => h("option", { value: k.id, selected: k.id === contratChoisi }, `${k.satellite} · ${tonnes(k.masse)} à ${km(k.altitude)} · ${euros(k.prime)} HT (${k.client})`))];
    if (choixContrat.options.length !== options.length || [...choixContrat.options].some((o, i) => o.value !== (options[i] as HTMLOptionElement).value)) {
      choixContrat.replaceChildren(...options);
      if (!etat.contrats.some((k) => k.id === contratChoisi)) contratChoisi = "";
      choixContrat.value = contratChoisi;
    }
    choixContrat.disabled = e !== "pret";
    lancer.disabled = e !== "pret";
    abandon.disabled = e !== "compte" && e !== "vol";
    abandon.textContent = e === "compte" ? "✋ Arrêter le compte" : "🧨 Abandon";
    warps.forEach((b, i) => {
      b.disabled = e !== "vol";
      b.classList.toggle("actif", etat!.warp === WARPS[i]);
    });
    const k = etat.contrats.find((x) => x.id === contratChoisi);
    if (e === "pret") {
      const ht = prixHT(bilan(c).prix);
      infoLancement.textContent = `« ${c.nom} » · ${etat.payee && !modifie ? "déjà payée" : `achat ${euros(ht)} HT, passé en compta (604 / 512)`}${k ? ` · ${k.satellite} demande ${tonnes(k.masse)} à ${km(k.altitude)} ±20 %${c.charge < k.masse ? " ⚠️ charge utile trop légère" : ""}${Math.abs(c.plan.altitudeCible - k.altitude) > k.altitude * 0.1 ? " ⚠️ orbite visée différente" : ""}` : ""}${modifie ? " · (modifiée : sera remise sur le pas de tir)" : ""}`;
    } else {
      infoLancement.textContent = `« ${c.nom} » lancée par ${etat.lanceur}${etat.contrat ? ` · contrat ${etat.contrats.find((x) => x.id === etat!.contrat)?.satellite ?? etat.contrat}` : ""}`;
    }
    const d = derniere;
    const set = (k: keyof typeof tms, v: string) => void (tms[k].v.textContent = v);
    if (!d || e === "pret") {
      for (const x of Object.values(tms)) x.v.textContent = "—";
      set("phase", e === "compte" ? `T-${etat.compte}` : "Sur le pas de tir");
      return;
    }
    set("t", horloge(d.t));
    set("phase", d.resultat ? (RESULTATS[d.resultat] ?? d.resultat) : (PHASES[d.phase] ?? d.phase));
    set("h", km(d.h));
    set("v", vitesse(d.v));
    set("va", `${vitesse(d.va)} · M${fmt(d.mach, 1)}`);
    set("q", `${fmt(d.q / 1000, 1)} kPa`);
    set("acc", `${fmt(d.acc, 2)} g`);
    set("gaz", `${fmt(d.gaz * 100)} % · ${fmt(d.poussee / 1000)} kN`);
    set("apo", d.apo < 0 ? "∞ (évasion)" : km(d.apo));
    set("peri", d.peri < -TERRE.R * 0.9 ? "sous terre" : km(d.peri));
    set("masse", tonnes(d.masse));
    set("etage", `${d.etage + 1} · ${d.ergols.map((x) => `${fmt(x * 100)} %`).join(" / ")}`);
  }
  function majJournal() {
    journalEl.replaceChildren(...journal.map((e) => h("div", { className: e.type }, `${horloge(e.t)}  ${e.texte}`)));
    journalEl.scrollTop = journalEl.scrollHeight;
  }

  function dessinerGraphes() {
    if (fen.hidden || onglet !== "vol") return;
    // Altitude (bleu) et vitesse (orange) en fonction du temps.
    {
      const g = courbes.getContext("2d")!;
      const W = courbes.width;
      const H = courbes.height;
      g.clearRect(0, 0, W, H);
      const tMax = Math.max(60, trace.at(-1)?.t ?? 0);
      const hMax = Math.max(10_000, ...trace.map((p) => p.h)) * 1.1;
      const vMax = Math.max(1_000, ...trace.map((p) => p.v)) * 1.1;
      g.strokeStyle = "#15294a";
      g.lineWidth = 1;
      for (let i = 1; i < 5; i++) {
        g.beginPath();
        g.moveTo(0, (H * i) / 5);
        g.lineTo(W, (H * i) / 5);
        g.stroke();
      }
      const ligne = (couleur: string, f: (p: Telemetrie) => number, max: number) => {
        g.strokeStyle = couleur;
        g.lineWidth = 2;
        g.beginPath();
        trace.forEach((p, i) => {
          const x = (p.t / tMax) * W;
          const y = H - (f(p) / max) * H;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
        g.stroke();
      };
      ligne("#4fc3ff", (p) => p.h, hMax);
      ligne("#ffa94d", (p) => p.v, vMax);
      g.font = "11px system-ui";
      g.fillStyle = "#4fc3ff";
      g.fillText(`altitude (max ${km(hMax / 1.1)})`, 6, 13);
      g.fillStyle = "#ffa94d";
      g.fillText(`vitesse (max ${vitesse(vMax / 1.1)})`, 6, 27);
      g.fillStyle = "#8aa0c0";
      g.fillText(horloge(tMax), W - 60, H - 5);
    }
    // Profil : altitude en fonction de la distance au sol.
    {
      const g = carte.getContext("2d")!;
      const W = carte.width;
      const H = carte.height;
      g.clearRect(0, 0, W, H);
      const solMax = Math.max(20_000, ...trace.map((p) => p.sol)) * 1.05;
      const hMax = Math.max(10_000, ...trace.map((p) => p.h)) * 1.15;
      g.fillStyle = "#123a1f";
      g.fillRect(0, H - 4, W, 4);
      g.strokeStyle = "#1d3b66";
      g.setLineDash([4, 4]);
      if (100_000 < hMax) {
        const y = H - 4 - (100_000 / hMax) * (H - 4);
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
        g.fillStyle = "#8aa0c0";
        g.fillText("ligne de Kármán (100 km)", W - 140, y - 3);
      }
      g.setLineDash([]);
      g.strokeStyle = "#5ee39a";
      g.lineWidth = 2;
      g.beginPath();
      trace.forEach((p, i) => {
        const x = (Math.max(0, p.sol) / solMax) * W;
        const y = H - 4 - (p.h / hMax) * (H - 4);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
      g.fillStyle = "#8aa0c0";
      g.fillText(`${km(solMax / 1.05)} →`, W - 70, H - 8);
    }
    // Vue orbitale : la Terre, la trajectoire (repère inertiel) et l'orbite osculatrice.
    {
      const g = vueOrbite.getContext("2d")!;
      const W = vueOrbite.width;
      const H = vueOrbite.height;
      g.clearRect(0, 0, W, H);
      const d = derniere;
      const o = d ? orbite(d.x, d.y, d.vx, d.vy) : undefined;
      const loin = Math.max(TERRE.R * 1.12, ...trace.map((p) => Math.hypot(p.x, p.y)) , o && !o.evasion && o.apogee < 3e7 ? TERRE.R + o.apogee : 0);
      // On zoome sur le pas de tir tant qu'on est bas et près, sinon on montre toute la Terre.
      const global = !!d && (d.h > 80_000 || d.sol > 400_000);
      const k = global ? (W / 2 - 8) / loin : (W * 0.9) / Math.max(150_000, (d?.h ?? 0) * 2.2, (d?.sol ?? 0) * 1.6);
      const cx = W / 2;
      const cy = global ? H / 2 : H * 0.85 + TERRE.R * k;
      const X = (x: number) => cx + x * k;
      const Y = (y: number) => cy - y * k;
      g.fillStyle = "#0c3b6e";
      g.beginPath();
      g.arc(cx, cy, TERRE.R * k, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#4fc3ff33";
      g.lineWidth = Math.max(1, 100_000 * k);
      g.beginPath();
      g.arc(cx, cy, (TERRE.R + 50_000) * k, 0, Math.PI * 2);
      g.stroke();
      if (o && !o.evasion && o.a > 0 && o.apogee < 5e7) {
        const b = o.a * Math.sqrt(Math.max(0, 1 - o.e * o.e));
        const ccx = -o.a * o.e * Math.cos(o.argPerigee);
        const ccy = -o.a * o.e * Math.sin(o.argPerigee);
        g.strokeStyle = o.perigee > 140_000 ? "#5ee39a" : "#ffcf40";
        g.setLineDash([5, 4]);
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(X(ccx), Y(ccy), o.a * k, b * k, -o.argPerigee, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      g.strokeStyle = "#ffa94d";
      g.lineWidth = 2;
      g.beginPath();
      trace.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y))));
      g.stroke();
      if (d) {
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(X(d.x), Y(d.y), 3.5, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = "#8aa0c0";
      g.font = "11px system-ui";
      g.fillText(global ? "vue de l'espace" : "zoom sur le pas de tir", 6, 13);
      if (o) g.fillText(o.evasion ? "trajectoire d'évasion" : `orbite ${km(Math.max(-TERRE.R, o.perigee))} × ${km(o.apogee)}`, 6, H - 6);
    }
  }

  // ---------------------------------------------------------------- onglet contrats & records
  function dessinerContrats() {
    if (!etat) return void corps.replaceChildren("Connexion au centre spatial…");
    const r = etat.records;
    const contrats = etat.contrats.map((k) => {
      const el = h("label", { className: `fz-contrat${k.id === contratChoisi ? " choisi" : ""}` },
        h("b", {}, `${k.satellite}`), ` pour ${k.client} · `, h("b", {}, tonnes(k.masse)), ` à ${km(k.altitude)} (±20 %) · prime `, h("b", { className: "ok" }, `${euros(k.prime)} HT`),
        h("div", { className: "gris" }, `Raté : pénalité de ${euros(Math.round(k.prime * 0.1))}. Le prix de la fusée, lui, est payé dans tous les cas.`));
      el.onclick = () => {
        contratChoisi = k.id;
        if (etat?.etat === "pret") {
          brouillon.charge = Math.max(brouillon.charge, k.masse);
          brouillon.plan.altitudeCible = k.altitude;
          modifie = true;
        }
        dessinerContrats();
        msg.textContent = `Contrat choisi : charge utile et orbite visée réglées. Vérifie le bilan, puis lance depuis l'onglet Vol.`;
      };
      return el;
    });
    corps.replaceChildren(
      h("div", { className: "fz-aide" }, "Un contrat honoré est payé par le client (écriture 512 / 706 + TVA dans la compta). Raté : pénalité (6711 / 512). Sans contrat, c'est un vol d'essai : on paie la fusée pour la gloire."),
      h("h3", {}, "Contrats proposés"), ...contrats, msg,
      h("h3", {}, "Records"),
      h("table", {},
        h("tr", {}, h("td", {}, "Lancements"), h("td", { className: "num" }, fmt(r.lancements)), h("td", {}, "Orbites / échecs"), h("td", { className: "num" }, `${fmt(r.orbites)} / ${fmt(r.echecs)}`)),
        h("tr", {}, h("td", {}, "Plus haut"), h("td", { className: "num" }, km(r.altitudeMax.valeur)), h("td", { colSpan: 2, className: "gris" }, r.altitudeMax.nom ? `${r.altitudeMax.nom} (${r.altitudeMax.joueur})` : "")),
        h("tr", {}, h("td", {}, "Plus lourd en orbite"), h("td", { className: "num" }, tonnes(r.chargeMax.valeur)), h("td", { colSpan: 2, className: "gris" }, r.chargeMax.nom ? `${r.chargeMax.nom} (${r.chargeMax.joueur})` : "")),
        h("tr", {}, h("td", {}, "Primes encaissées"), h("td", { className: "num ok" }, euros(r.chiffre)), h("td", {}, "Fusées et pénalités"), h("td", { className: "num ko" }, euros(r.depenses)))),
      h("h3", {}, "Derniers vols"),
      h("table", {}, h("tr", {}, h("th", {}, "Fusée"), h("th", {}, "Par"), h("th", {}, "Résultat"), h("th", {}, "Altitude max"), h("th", {}, "Contrat")),
        ...etat.historique.map((v) => h("tr", {}, h("td", {}, v.nom), h("td", {}, v.joueur), h("td", {}, RESULTATS[v.resultat] ?? v.resultat), h("td", { className: "num" }, km(v.altitudeMax)), h("td", { className: v.contrat ? (v.rempli ? "ok" : "ko") : "gris" }, v.contrat ? `${v.rempli ? "✔" : "✘"} ${v.contrat}` : "essai")))),
    );
  }

  // ---------------------------------------------------------------- messages du serveur
  ctx.onMessage<Etat>("etat", (s) => {
    const avant = etat?.etat;
    etat = s;
    if (!modifie) brouillon = structuredClone(s.conception);
    if (s.etat === "compte" && avant !== "compte") {
      trace = [];
      journal = [];
      derniere = undefined;
    }
    if (s.etat === "pret" && avant && avant !== "pret") derniere = undefined;
    if (!fen.hidden) {
      if (onglet === "vol") majVol();
      else if (onglet === "contrats") dessinerContrats();
      if (s.etat === "compte" && avant === "pret") montrer("vol");
    }
  });
  ctx.onMessage<{ trace: Telemetrie[]; evenements: Evenement[] }>("historique-vol", (d) => {
    trace = d.trace;
    journal = d.evenements;
    derniere = trace.at(-1);
  });
  ctx.onMessage<Telemetrie>("telemetrie", (p) => {
    if (derniere && p.t < derniere.t) trace = [];
    trace.push(p);
    if (trace.length > 2400) trace = trace.filter((_, i) => i % 2 === 0);
    derniere = p;
    if (!fen.hidden && onglet === "vol") {
      majVol();
      dessinerGraphes();
    }
  });
  ctx.onMessage<Evenement>("evenement", (e) => {
    journal.push(e);
    if (!fen.hidden && onglet === "vol") majJournal();
  });
  ctx.onMessage<{ ok: boolean; texte: string }>("reponse", ({ ok, texte }) => {
    msg.textContent = texte;
    msg.className = `fz-msg ${ok ? "ok" : "ko"}`;
    if (ok && texte.includes("pas de tir")) modifie = false;
    if (ok && onglet === "conception" && etat) {
      brouillon = structuredClone(etat.conception);
    }
  });
  ctx.onMessage<{ texte: string; type: string }>("annonce", ({ texte, type }) => {
    annonce.textContent = texte;
    annonce.className = `fz-annonce ${type}`;
    annonce.hidden = false;
    finAnnonce = performance.now() + 8000;
  });
  ctx.onMessage<{ warp: number; par: string }>("warp", ({ warp }) => {
    if (etat) etat.warp = warp;
    if (!fen.hidden && onglet === "vol") majVol();
  });
  // Les sons, plus faibles quand on est loin.
  ctx.onMessage<{ nom: string; x: number; y: number; z: number }>("son", ({ nom, x, y, z }) => {
    const moi = ctx.component("transform").get(ctx.selfId);
    const loin = moi ? Math.hypot(moi.x - x, moi.y - y, moi.z - z) : 0;
    const vol = (v: number) => Math.max(0.08, v * (1 - Math.min(1, loin / 500)));
    const sons: Record<string, { son: string; volume: number; hauteur?: number }> = {
      separation: { son: "pop", volume: vol(0.9), hauteur: 0.5 },
      explosion: { son: "explosion", volume: vol(1) },
      decollage: { son: "decollage", volume: vol(0.9) },
      bip: { son: "clic", volume: vol(0.5) },
      contrat: { son: "bonus", volume: 0.8 },
    };
    const s = sons[nom];
    if (s) ctx.emit("son:jouer", s);
  });

  window.addEventListener("keydown", (e) => {
    try {
      if (!fen.hidden && e.code === "Escape") return fermer();
      if (e.code === "KeyV" && !e.repeat && etat && etat.etat !== "pret") {
        const a = document.activeElement;
        if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
        suivre = !suivre;
        return;
      }
      if (e.code !== "KeyE" || e.repeat) return;
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) return;
      if (!fen.hidden) return fermer();
      if (!proche) return;
      e.preventDefault();
      ouvrir();
    } catch (err) {
      console.error("[fusee]", err);
    }
  });

  // ---------------------------------------------------------------- flammes et fumée
  const tex = new DynamicTexture("fz-fumee", { width: 64, height: 64 }, ctx.scene, false);
  {
    const g = tex.getContext() as CanvasRenderingContext2D;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update();
  }
  const matFlamme = new StandardMaterial("fz-flamme", ctx.scene);
  matFlamme.emissiveColor = new Color3(1, 0.55, 0.15);
  matFlamme.diffuseColor = Color3.Black();
  matFlamme.disableLighting = true;
  matFlamme.alpha = 0.85;
  const matCoeur = new StandardMaterial("fz-coeur", ctx.scene);
  matCoeur.emissiveColor = new Color3(1, 0.95, 0.75);
  matCoeur.disableLighting = true;
  matCoeur.alpha = 0.9;
  interface Flamme { noeud: TransformNode; jet: Mesh; coeur: Mesh; fumee: ParticleSystem }
  const flammes = new Map<string, Flamme>();
  const creerFlamme = (id: string): Flamme => {
    const noeud = new TransformNode(`fz-tuyere-${id}`, ctx.scene);
    noeud.rotationQuaternion = new Quaternion();
    const jet = MeshBuilder.CreateCylinder(`fz-jet-${id}`, { height: 1, diameterTop: 1, diameterBottom: 0.15, tessellation: 16 }, ctx.scene);
    jet.material = matFlamme;
    jet.parent = noeud;
    jet.isPickable = false;
    const coeur = MeshBuilder.CreateCylinder(`fz-coeur-${id}`, { height: 1, diameterTop: 0.6, diameterBottom: 0.05, tessellation: 12 }, ctx.scene);
    coeur.material = matCoeur;
    coeur.parent = noeud;
    coeur.isPickable = false;
    const fumee = new ParticleSystem(`fz-fumee-${id}`, 600, ctx.scene);
    fumee.particleTexture = tex;
    fumee.emitter = jet;
    fumee.minEmitBox = new Vector3(-0.2, -0.5, -0.2);
    fumee.maxEmitBox = new Vector3(0.2, -0.5, 0.2);
    fumee.color1 = new Color4(0.95, 0.9, 0.85, 0.5);
    fumee.color2 = new Color4(0.7, 0.7, 0.72, 0.4);
    fumee.colorDead = new Color4(0.5, 0.5, 0.5, 0);
    fumee.minSize = 0.8;
    fumee.maxSize = 2.5;
    fumee.minLifeTime = 1.5;
    fumee.maxLifeTime = 4;
    fumee.minEmitPower = 2;
    fumee.maxEmitPower = 5;
    fumee.direction1 = new Vector3(-0.6, -1, -0.6);
    fumee.direction2 = new Vector3(0.6, -0.6, 0.6);
    fumee.gravity = new Vector3(0, 0.4, 0);
    fumee.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    fumee.emitRate = 0;
    fumee.start();
    return { noeud, jet, coeur, fumee };
  };
  const pose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  let temps = 0;
  const majFlammes = (dt: number) => {
    temps += dt;
    const tu = ctx.component("tuyere");
    for (const [id, f] of flammes) {
      if (!tu.get(id)) {
        f.fumee.dispose();
        f.jet.dispose();
        f.coeur.dispose();
        f.noeud.dispose();
        flammes.delete(id);
      }
    }
    for (const [id, t] of tu.entries()) {
      const p = ctx.pose(id, pose) ?? ctx.component("transform").get(id);
      if (!p) continue;
      let f = flammes.get(id);
      if (!f) flammes.set(id, (f = creerFlamme(id)));
      f.noeud.position.set(p.x, p.y, p.z);
      f.noeud.rotationQuaternion!.set(p.qx, p.qy, p.qz, p.qw);
      const allume = t.allume && t.gaz > 0;
      f.jet.setEnabled(allume);
      f.coeur.setEnabled(allume);
      if (allume) {
        const L = t.taille * (2.2 + 2.5 * t.gaz) * (1 + 0.08 * Math.sin(temps * 0.037 + id.length) + 0.06 * Math.sin(temps * 0.091));
        f.jet.scaling.set(t.taille, L, t.taille);
        f.jet.position.y = -L / 2;
        f.coeur.scaling.set(t.taille * 0.8, L * 0.45, t.taille * 0.8);
        f.coeur.position.y = -L * 0.225;
        f.fumee.minEmitBox.set(-0.3, -0.5, -0.3);
        f.fumee.emitRate = 40 + 120 * t.gaz * Math.min(2, t.taille);
        f.fumee.minSize = t.taille * 1.2;
        f.fumee.maxSize = t.taille * 3.5;
      } else f.fumee.emitRate = 0;
    }
  };

  // ---------------------------------------------------------------- le grand écran de l'île
  const ecranTex = new DynamicTexture("fz-ecran", { width: 1024, height: 576 }, ctx.scene, true);
  const ecranMat = new StandardMaterial("fz-ecran-mat", ctx.scene);
  ecranMat.diffuseTexture = ecranTex;
  ecranMat.emissiveTexture = ecranTex;
  ecranMat.disableLighting = true;
  const ecran = MeshBuilder.CreatePlane("fz-ecran", { width: ECRAN.largeur, height: ECRAN.hauteur }, ctx.scene);
  ecran.material = ecranMat;
  ecran.position.set(ECRAN.x, ECRAN.y, ECRAN.z);
  ecran.rotation.y = ECRAN.rot;
  ecran.isPickable = false;
  let majEcran = 0;
  const dessinerEcran = () => {
    const g = ecranTex.getContext() as CanvasRenderingContext2D;
    const W = 1024;
    const H = 576;
    g.fillStyle = "#04101f";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "#2f7dd1";
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    g.fillStyle = "#7fd8ff";
    g.font = "bold 44px system-ui, sans-serif";
    g.fillText("CENTRE SPATIAL GLOUBIQUE", 34, 70);
    const e = etat?.etat ?? "pret";
    const c = e === "pret" ? etat?.conception : (etat?.enVol ?? etat?.conception);
    g.fillStyle = "#e8f1ff";
    g.font = "bold 40px system-ui, sans-serif";
    g.fillText(c ? `« ${c.nom} »` : "", 34, 135);
    const d = derniere;
    if (e === "pret") {
      g.font = "36px system-ui, sans-serif";
      g.fillText("Sur le pas de tir. Pupitre : touche E.", 34, 220);
      if (c) {
        const b = bilan(c);
        g.fillStyle = "#8aa0c0";
        g.fillText(`Δv ${fmt(b.dv)} m/s · ${tonnes(b.masse)} · ${fmt(b.hauteur, 1)} m`, 34, 280);
        g.fillText(`Prix : ${euros(prixHT(b.prix))} HT`, 34, 335);
      }
    } else if (e === "compte") {
      g.fillStyle = "#ffcf40";
      g.font = "bold 220px ui-monospace, Menlo, monospace";
      g.fillText(`T-${etat?.compte ?? 0}`, 60, 420);
    } else if (d) {
      g.font = "bold 56px ui-monospace, Menlo, monospace";
      g.fillStyle = "#e8f1ff";
      g.fillText(horloge(d.t), 34, 215);
      g.fillStyle = d.resultat === "orbite" ? "#5ee39a" : d.resultat ? "#ff7373" : "#7fd8ff";
      g.fillText(d.resultat ? (RESULTATS[d.resultat] ?? d.resultat) : (PHASES[d.phase] ?? ""), 420, 215);
      g.fillStyle = "#e8f1ff";
      g.font = "44px ui-monospace, Menlo, monospace";
      g.fillText(`Altitude  ${km(d.h)}`, 34, 300);
      g.fillText(`Vitesse   ${vitesse(d.v)}`, 34, 365);
      g.fillText(`Accél.    ${fmt(d.acc, 1)} g   Étage ${d.etage + 1}`, 34, 430);
      g.fillText(`Orbite    ${d.peri > -TERRE.R * 0.9 ? km(Math.max(0, d.peri)) : "—"} × ${d.apo < 0 ? "∞" : km(d.apo)}`, 34, 495);
      if (d.warp > 1) {
        g.fillStyle = "#ffcf40";
        g.fillText(`×${d.warp}`, W - 140, 135);
      }
    }
    ecranTex.update();
  };

  // ---------------------------------------------------------------- suivre la fusée (touche V)
  // Le plugin camera place la caméra derrière le joueur à chaque image ; juste avant le rendu, on
  // la recentre sur la fusée, et on rend ses réglages juste après : il ne voit rien.
  let suivre = false;
  let recul = 40;
  const sauvegarde = { target: new Vector3(), radius: 0, maxZ: 0 };
  const visee = new Vector3();
  let viseeOk = false;
  const cam = ctx.camera as unknown as { target?: Vector3; radius?: number; maxZ: number };
  ctx.scene.onBeforeCameraRenderObservable.add((c) => {
    try {
      if (!suivre || !viseeOk || c !== ctx.camera || !cam.target || cam.radius === undefined) return;
      sauvegarde.target.copyFrom(cam.target);
      sauvegarde.radius = cam.radius;
      sauvegarde.maxZ = cam.maxZ;
      cam.target.copyFrom(visee);
      cam.radius = recul;
      cam.maxZ = Math.max(cam.maxZ, 4000);
      (c as unknown as { getViewMatrix: (force?: boolean) => unknown }).getViewMatrix(true);
      ctx.scene.setTransformMatrix(c.getViewMatrix(), c.getProjectionMatrix(true));
      enSuivi = true;
    } catch (err) {
      console.error("[fusee]", err);
      suivre = false;
    }
  });
  let enSuivi = false;
  ctx.scene.onAfterCameraRenderObservable.add(() => {
    if (!enSuivi || !cam.target) return;
    enSuivi = false;
    cam.target.copyFrom(sauvegarde.target);
    cam.radius = sauvegarde.radius;
    cam.maxZ = sauvegarde.maxZ;
  });

  // ---------------------------------------------------------------- à chaque image
  let proche = false;
  ctx.onFrame((dtMs) => {
    if (finAnnonce && performance.now() > finAnnonce) annonce.hidden = !!(finAnnonce = 0);
    const moi = ctx.component("transform").get(ctx.selfId);
    proche = !!moi && Math.hypot(moi.x - CONTROLE.x, moi.z - CONTROLE.z) <= PORTEE_CONTROLE && Math.abs(moi.y) < 5;
    indice.hidden = !proche || !fen.hidden;
    if (!fen.hidden && !proche && moi && Math.hypot(moi.x - CONTROLE.x, moi.z - CONTROLE.z) > PORTEE_CONTROLE + 6) fermer();

    // Où est la fusée (pour la caméra qui la suit).
    let cs: { x: number; y: number; z: number; taille: number; etat: string } | undefined;
    for (const [, c] of ctx.component("centreSpatial").entries()) cs = c;
    viseeOk = !!cs && cs.taille > 0;
    if (cs && viseeOk) {
      const k = 1 - Math.exp((-8 * dtMs) / 1000);
      visee.x += (cs.x - visee.x) * k;
      visee.y += (cs.y - visee.y) * k;
      visee.z += (cs.z - visee.z) * k;
      if (Math.hypot(cs.x - visee.x, cs.y - visee.y, cs.z - visee.z) > 80) visee.set(cs.x, cs.y, cs.z);
      recul = 18 + cs.taille * 1.6;
    }
    if (etat?.etat === "pret") suivre = false;

    // Bandeau de suivi pour tout le monde.
    const e = etat?.etat;
    if (!etat || e === "pret") hud.hidden = true;
    else {
      hud.hidden = false;
      const nom = (etat.enVol ?? etat.conception).nom;
      const d = derniere;
      const texte =
        e === "compte"
          ? `🚀 ${nom} : décollage dans T-${etat.compte}`
          : d
            ? `🚀 ${nom} · ${horloge(d.t)} · ${km(d.h)} · ${vitesse(d.v)}${d.resultat ? ` · ${RESULTATS[d.resultat] ?? d.resultat}` : ""}${d.warp > 1 ? ` · ×${d.warp}` : ""}`
            : `🚀 ${nom}`;
      const complet = `${texte}  ·  V : ${suivre ? "revenir au joueur" : "suivre la fusée"}`;
      if (hud.textContent !== complet) hud.textContent = complet;
    }

    majFlammes(dtMs);
    majEcran -= dtMs;
    if (majEcran <= 0) {
      majEcran = 250;
      // Redessiner et renvoyer 1024×576 pixels à la carte graphique ne sert que si on le voit.
      const plans = ctx.scene.frustumPlanes;
      const vu = !plans?.length || (ecran.isInFrustum(plans) && Vector3.Distance(ctx.camera.globalPosition, ecran.position) < 120);
      if (vu) dessinerEcran();
    }
  });
}
