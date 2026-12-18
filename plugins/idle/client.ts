/**
 * Gloubi Idle côté client : touche I pour ouvrir/fermer la fenêtre du clicker, Échap pour fermer.
 * En haut : la marmite (gloubis / capacité, chaleur, niveau) et le gros bouton pour touiller.
 * En bas, des onglets : Machines, Améliorations, Marché (gloubi coins, ventes à la compta), Vidange (prestige).
 * Le serveur décide de tout ; ici on affiche et on envoie des intentions.
 */
import type { ClientContext } from "@gloubi/client/context";
import type {} from "../ecran/types.js";
import type { IdleView } from "./game.js";
import type {} from "../son/types.js";
import { distXZ, MARMITE, STIR_RADIUS } from "./lieu.js";
import { createScene3d } from "./scene3d.js";
import {
  CAPACITY_GROWTH, COURS_MAX, COURS_MIN, COURS_MOYEN, ESSENCE_BONUS, euros, fmt, FRAPPES, GLOUBIS_PAR_COIN, LEVEL_GROWTH, LOTS, prixHT, valeurCoin,
} from "./game.js";

const isTyping = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = css;
  e.textContent = text;
  return e;
}

/**
 * Une bulle de gloubi en CSS (l'emoji 🫧 est trop récent : beaucoup de navigateurs
 * l'affichent comme un carré vide).
 */
function bubble(size: number, css = ""): HTMLSpanElement {
  return el(
    "span",
    `display:inline-block;width:${size}px;height:${size}px;border-radius:50%;vertical-align:-0.15em;` +
      "background:radial-gradient(circle at 32% 30%,#fff 0 14%,#e3c2ff 22%,#a34bff 70%,#6b22c9);" +
      "box-shadow:0 0 4px rgba(176,108,255,.8);" + css,
  );
}

/**
 * Une ligne « quantité libre » : un champ nombre, un bouton Max (rempli avec ce qu'on peut) et le
 * bouton qui envoie. Entrée dans le champ = clic sur le bouton.
 */
function quantiteLibre(bord: string, fond: string, max: () => number, envoyer: (n: number) => void) {
  const btnCss = `padding:6px 8px;border-radius:6px;border:1px solid ${bord};background:${fond};color:#fff;font:12px sans-serif;cursor:pointer`;
  const row = el("div", "display:flex;gap:4px");
  const input = el("input", `width:80px;padding:5px 6px;border-radius:6px;border:1px solid ${bord};background:rgba(0,0,0,.35);color:#fff;font:12px sans-serif`);
  input.type = "number";
  input.min = "1";
  input.step = "1";
  input.placeholder = "Combien ?";
  const maxBtn = el("button", btnCss, "Max");
  maxBtn.title = "Tout ce qu'on peut";
  const go = el("button", btnCss + ";flex:1");
  const quantite = () => {
    const n = Math.floor(Number(input.value));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const valider = () => {
    const n = quantite();
    if (n > 0) envoyer(n);
  };
  maxBtn.addEventListener("click", () => {
    input.value = String(Math.max(0, max()));
  });
  go.addEventListener("click", valider);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // les touches du jeu (I, E, Échap…) ne partent pas pendant qu'on tape
    if (e.key === "Enter") valider();
    if (e.key === "Escape") input.blur();
  });
  row.append(input, maxBtn, go);
  return { row, input, go, quantite };
}

/** Pause minimale entre deux touillages d'un même joueur (le serveur applique la même). */
const STIR_EVERY_MS = 1000; // 1 touillage par seconde (le serveur tolère 900 ms)

const BTN =
  "display:flex;justify-content:space-between;align-items:center;gap:6px;width:100%;padding:6px 8px;border-radius:6px;" +
  "border:1px solid #6a4a99;background:#3a2160;color:#fff;font:12px sans-serif;cursor:pointer;text-align:left";

/** Une barre de progression : [fond, remplissage]. */
function bar(color: string): [HTMLDivElement, HTMLDivElement] {
  const back = el("div", "height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden");
  const fill = el("div", `height:100%;width:0;background:${color};transition:width .3s`);
  back.appendChild(fill);
  return [back, fill];
}

export default function setup(ctx: ClientContext) {
  // ---------------------------------------------------------------- fenêtre
  const panel = el(
    "div",
    "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:min(400px,92vw);max-height:90vh;overflow:auto;" +
      "display:none;pointer-events:auto;padding:12px 14px;border-radius:12px;background:rgba(25,12,45,.94);" +
      "border:2px solid #b06cff;color:#fff;font:13px/1.4 sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);user-select:none",
  );
  const head = el("div", "display:flex;justify-content:space-between;align-items:center");
  const title = el("b", "font-size:16px");
  title.append(bubble(16, "margin-right:6px"), "Gloubi Idle");
  const levelTag = el("span", "margin-left:8px;padding:1px 7px;border-radius:9px;background:#b06cff;font-size:12px;font-weight:bold");
  const titleBox = el("div");
  titleBox.append(title, levelTag);
  const close = el("button", "background:none;border:none;color:#fff;font-size:18px;cursor:pointer", "✕");
  close.title = "Fermer (Échap ou I)";
  head.append(titleBox, close);

  // Marmite : quantité / capacité, production, chaleur, niveau.
  const count = el("div", "margin-top:6px;font-size:24px;font-weight:bold;text-align:center");
  const capText = el("div", "text-align:center;font-size:11px;opacity:.75");
  const [capBar, capFill] = bar("linear-gradient(90deg,#8f5bd6,#e3c2ff)");
  const rate = el("div", "margin-top:4px;text-align:center;opacity:.85");
  const heatRow = el("div", "margin-top:6px;display:flex;align-items:center;gap:6px;font-size:11px");
  const heatLabel = el("span", "width:120px");
  const [heatBar, heatFill] = bar("linear-gradient(90deg,#4aa3ff,#ffb84a,#ff5a3a)");
  heatBar.style.flex = "1";
  heatRow.append(heatLabel, heatBar);
  const levelRow = el("div", "margin-top:4px;display:flex;align-items:center;gap:6px;font-size:11px");
  const levelLabel = el("span", "width:120px");
  const [lvlBar, lvlFill] = bar("#ffd84d");
  lvlBar.style.flex = "1";
  levelRow.append(levelLabel, lvlBar);

  const stir = el(
    "button",
    "display:block;margin:10px auto 4px;width:104px;height:104px;border-radius:50%;border:4px solid #e3c2ff;cursor:pointer;" +
      "background:radial-gradient(circle at 35% 30%,#d79bff,#7a2fd0);transition:transform .06s;position:relative",
  );
  stir.append(
    bubble(40, "position:absolute;left:22px;top:26px"),
    bubble(22, "position:absolute;left:56px;top:20px"),
    bubble(16, "position:absolute;left:52px;top:52px"),
  );
  stir.title = "Touiller la marmite : des gloubis, et la marmite se réchauffe (à côté de la marmite)";
  const clickInfo = el("div", "text-align:center;font-size:11px;opacity:.8");
  const pop = el("div", "min-height:18px;text-align:center;color:#ffd84d;transition:opacity .6s;opacity:0");

  // Onglets.
  const tabs = el("div", "margin-top:6px;display:flex;gap:4px");
  const body = el("div", "margin-top:6px;display:flex;flex-direction:column;gap:4px;min-height:150px");
  const pages: Record<string, HTMLDivElement> = {};
  const tabButtons: Record<string, HTMLButtonElement> = {};
  let currentTab = "machines";
  const showTab = (key: string) => {
    currentTab = key;
    for (const [k, p] of Object.entries(pages)) p.style.display = k === key ? "flex" : "none";
    for (const [k, b] of Object.entries(tabButtons)) b.style.background = k === key ? "#b06cff" : "#3a2160";
  };
  for (const [key, label] of [["machines", "⚙️ Machines"], ["upgrades", "✨ Améliorations"], ["market", "🪙 Marché"], ["prestige", "🌀 Vidange"]]) {
    const b = el("button", "flex:1;padding:5px 2px;border-radius:6px;border:1px solid #6a4a99;color:#fff;font:11px sans-serif;cursor:pointer", label);
    b.addEventListener("click", () => showTab(key!));
    tabButtons[key!] = b;
    tabs.appendChild(b);
    const page = el("div", "flex-direction:column;gap:4px");
    pages[key!] = page;
    body.appendChild(page);
  }
  const hint = el("div", "margin-top:8px;opacity:.55;font-size:11px;text-align:center", "Marmite commune à tous les joueurs · I pour fermer");
  panel.append(head, count, capText, capBar, rate, heatRow, levelRow, stir, clickInfo, pop, tabs, body, hint);
  ctx.ui.appendChild(panel);

  // ---------- onglet Machines (+ agrandir la marmite)
  const capBtn = el("button", BTN + ";border-color:#c79a3a;background:#4a3415");
  const capName = el("span");
  const capPrice = el("span", "font-weight:bold");
  capBtn.append(capName, capPrice);
  capBtn.addEventListener("click", () => ctx.send("capacity", {}));
  pages.machines!.appendChild(capBtn);
  const machineRows = new Map<string, { btn: HTMLButtonElement; name: HTMLSpanElement; price: HTMLSpanElement }>();

  // ---------- onglet Améliorations
  const upgradeRows = new Map<string, { btn: HTMLButtonElement; name: HTMLSpanElement; price: HTMLSpanElement }>();
  const upgradesEmpty = el("div", "opacity:.6;font-size:12px");
  pages.upgrades!.appendChild(upgradesEmpty);

  // ---------- onglet Marché
  const coinsText = el("div", "font-weight:bold;color:#ffd84d");
  const frappeInfo = el("div", "opacity:.7;font-size:11px", `Frappe des gloubi coins avec les gloubis de la marmite : ${GLOUBIS_PAR_COIN} gloubis = 1 GC, toujours.`);
  const frappeRow = el("div", "display:flex;gap:4px");
  const frappeButtons = FRAPPES.map((coins) => {
    const b = el("button", "flex:1;padding:6px 4px;border-radius:6px;border:1px solid #c79a3a;background:#4a3415;color:#fff;font:12px sans-serif;cursor:pointer");
    b.title = `Frapper ${fmt(coins)} gloubi coin${coins > 1 ? "s" : ""} avec ${fmt(coins * GLOUBIS_PAR_COIN)} gloubis`;
    b.addEventListener("click", () => ctx.send("frapper", { coins }));
    frappeRow.appendChild(b);
    return { coins, b };
  });
  // Ou le nombre qu'on veut : un champ, « Max » et le bouton qui frappe.
  let gloubisVus = 0;
  const frappeLibre = quantiteLibre("#c79a3a", "#4a3415", () => Math.floor(gloubisVus / GLOUBIS_PAR_COIN), (coins) => ctx.send("frapper", { coins }));
  frappeLibre.input.title = "Nombre de gloubi coins à frapper";
  const coursText = el("div", "font-weight:bold;margin-top:4px");
  const canvas = el("canvas", "width:100%;height:70px;border-radius:6px;background:rgba(0,0,0,.25)");
  canvas.width = 360;
  canvas.height = 70;
  const marketInfo = el("div", "opacity:.7;font-size:11px", "Les gloubi coins se vendent en euros au cours du moment. Plus la courbe est HAUTE, plus chaque GC rapporte. Vente HT + TVA 20 %, encaissée en banque dans GloubiCompta.");
  const sellRow = el("div", "display:flex;gap:4px");
  const sellButtons = LOTS.map((lot) => {
    const b = el("button", "flex:1;padding:6px 4px;border-radius:6px;border:1px solid #4a8a5a;background:#1f4a2c;color:#fff;font:12px sans-serif;cursor:pointer");
    b.title = `Vendre ${fmt(lot)} gloubi coins : une ligne de vente dans GloubiCompta`;
    b.addEventListener("click", () => ctx.send("sell", { lot }));
    sellRow.appendChild(b);
    return { lot, b };
  });
  const venteLibre = quantiteLibre("#4a8a5a", "#1f4a2c", () => Math.floor(v?.coins ?? 0), (lot) => ctx.send("sell", { lot }));
  venteLibre.input.title = "Nombre de gloubi coins à vendre";
  pages.market!.append(coinsText, frappeInfo, frappeRow, frappeLibre.row, coursText, canvas, marketInfo, sellRow, venteLibre.row);

  // ---------- onglet Vidange
  const prestigeText = el("div", "font-size:12px");
  const prestigeGain = el("div", "font-weight:bold;color:#ffd84d");
  const voteBtn = el("button", BTN + ";justify-content:center;font-size:13px;border-color:#ff7ad9;background:#5a1f4a");
  const voteInfo = el("div", "font-size:11px;opacity:.75;text-align:center");
  let myVote = false;
  voteBtn.addEventListener("click", () => {
    myVote = !myVote;
    ctx.send("vote", { yes: myVote });
  });
  pages.prestige!.append(prestigeText, prestigeGain, voteBtn, voteInfo);
  showTab("machines");

  // ---------------------------------------------------------------- badge quand c'est fermé
  // À droite sous le standard (le bas de l'écran est pris par les notes des autres plugins).
  const badge = el(
    "div",
    "position:absolute;top:52px;right:8px;padding:6px 10px;border-radius:8px;background:rgba(25,12,45,.75);" +
      "border:1px solid #b06cff;color:#fff;font:13px/1.5 sans-serif;text-align:right",
  );
  const badgeCount = el("div", "font-weight:bold");
  const badgeText = document.createTextNode("");
  badgeCount.append(bubble(13, "margin-right:5px"), badgeText);
  const badgeHint = el("div", "opacity:.9");
  const key = el(
    "kbd",
    "display:inline-block;padding:0 6px;margin:0 3px;border-radius:4px;border:1px solid #e3c2ff;background:#3a2160;font:bold 12px monospace",
    "I",
  );
  badgeHint.append("Appuie sur", key, "pour ouvrir le clicker");
  badge.append(badgeCount, badgeHint);
  ctx.ui.appendChild(badge);
  // Avec le plugin ecran : les gloubis et les gloubi coins dans la barre des monnaies (I rappelé au survol).
  const rangeGloubis = { el: badge, zone: "monnaies" as const, ordre: 20, place: false };
  ctx.emit("ecran:placer", rangeGloubis);
  const coinsEl = el("div", "", "");
  coinsEl.title = "Gloubi coins de la marmite (100 gloubis = 1 coin, à vendre à la compta dans l'onglet Marché)";
  if (rangeGloubis.place) {
    badgeHint.hidden = true;
    badge.title = "Gloubis de la marmite · touche I : ouvrir le clicker";
    ctx.emit("ecran:placer", { el: coinsEl, zone: "monnaies", ordre: 30 });
  }

  // ---------------------------------------------------------------- ouverture
  panel.addEventListener("keydown", (e) => e.stopPropagation());
  let open = false;
  const setOpen = (v: boolean) => {
    open = v;
    panel.style.display = v ? "block" : "none";
    if (!v && panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  close.addEventListener("click", () => setOpen(false));
  window.addEventListener("keydown", (e) => {
    try {
      if (e.code === "Escape" && open) return setOpen(false);
      if (e.code !== "KeyI" || e.repeat || isTyping()) return;
      setOpen(!open);
    } catch {
      /* hors surveillance : on ne laisse rien remonter */
    }
  });

  // ---------------------------------------------------------------- état reçu
  let v: IdleView | undefined;
  let receivedAt = 0;
  let extra = 0; // gloubis de nos clics pas encore confirmés par le serveur
  let popUntil = 0;

  const showPop = (text: string) => {
    pop.textContent = text;
    pop.style.opacity = "1";
    popUntil = performance.now() + 3000;
  };

  const row = (map: Map<string, { btn: HTMLButtonElement; name: HTMLSpanElement; price: HTMLSpanElement }>, key: string, page: HTMLElement, onClick: (e: MouseEvent) => void) => {
    let r = map.get(key);
    if (r) return r;
    const btn = el("button", BTN);
    const name = el("span");
    const price = el("span", "font-weight:bold;white-space:nowrap");
    btn.append(name, price);
    btn.addEventListener("click", onClick);
    page.appendChild(btn);
    r = { btn, name, price };
    map.set(key, r);
    return r;
  };

  const drawCours = (hist: number[]) => {
    const g = canvas.getContext("2d");
    if (!g) return;
    const { width: w, height: h } = canvas;
    g.clearRect(0, 0, w, h);
    if (hist.length < 2) return;
    const y = (c: number) => 6 + ((c - COURS_MIN) / (COURS_MAX - COURS_MIN)) * (h - 12); // bas = cours bas = bon
    g.strokeStyle = "rgba(255,255,255,.15)";
    g.beginPath();
    g.moveTo(0, y(COURS_MOYEN));
    g.lineTo(w, y(COURS_MOYEN));
    g.stroke();
    g.strokeStyle = "#7dff9a";
    g.lineWidth = 2;
    g.beginPath();
    hist.forEach((c, i) => {
      const x = (i / (hist.length - 1)) * w;
      if (i === 0) g.moveTo(x, y(c));
      else g.lineTo(x, y(c));
    });
    g.stroke();
  };

  const render = (gloubis: number, heat: number) => {
    if (!v) return;
    levelTag.textContent = `niv. ${v.level}`;
    count.textContent = `${fmt(gloubis)} gloubis`;
    const full = gloubis >= v.capacity - 0.5;
    capText.textContent = full ? `⚠️ La marmite déborde ! (${fmt(v.capacity)} max) : agrandis-la` : `capacité ${fmt(v.capacity)}`;
    capText.style.color = full ? "#ff8a6a" : "";
    capFill.style.width = `${Math.min(100, (gloubis / v.capacity) * 100)}%`;
    const heatMult = 0.25 + 0.75 * heat;
    rate.textContent = `+${fmt(v.baseRate * heatMult)} / s${v.essence ? ` · essence ×${(1 + v.essence * ESSENCE_BONUS).toFixed(2)}` : ""}`;
    heatLabel.textContent = `${heat > 0.66 ? "🔥 Bouillante" : heat > 0.33 ? "♨️ Tiède" : "🧊 Froide"} (${Math.round(heatMult * 100)} %)`;
    heatFill.style.width = `${heat * 100}%`;
    const prev = v.level > 1 ? v.nextLevel / LEVEL_GROWTH : 0;
    levelLabel.textContent = `Niveau ${v.level + 1} à ${fmt(v.nextLevel)}`;
    lvlFill.style.width = `${Math.min(100, Math.max(0, ((v.total - prev) / (v.nextLevel - prev)) * 100))}%`;
    clickInfo.textContent = near
      ? `+${fmt(v.clickValue)} par touillage (1 par seconde)${v.frenzy > 1 ? ` · 🌪️ frénésie ×${v.frenzy} : la marmite chauffe ${v.frenzy}× plus vite` : ""} · ou maintiens E`
      : "Pour touiller, va sur l'Île du Gloubi (passerelle au nord-ouest de la Place)";

    if (currentTab === "machines") {
      capName.textContent = `🍲 Agrandir la marmite (→ ${fmt(v.capacity * CAPACITY_GROWTH)})`;
      capPrice.textContent = fmt(v.capacityPrice);
      capBtn.style.opacity = gloubis >= v.capacityPrice ? "1" : ".45";
      for (const m of v.machines) {
        const r = row(machineRows, m.key, pages.machines!, (e) => ctx.send("buy", { machine: m.key, count: e.shiftKey ? 10 : 1 }));
        r.btn.title = "Clic : acheter 1 · Maj+clic : acheter 10";
        const locked = v.level < m.level;
        r.name.textContent = locked ? `🔒 ${m.label} (niveau ${m.level})` : `${m.label} ×${m.owned}  (+${fmt(m.rate)}/s)`;
        r.price.textContent = locked ? "" : fmt(m.price);
        r.btn.style.opacity = !locked && gloubis >= m.price ? "1" : ".45";
        r.btn.style.display = m.level <= v.level + 1 ? "flex" : "none"; // on devine seulement la suivante
      }
    } else if (currentTab === "upgrades") {
      let shown = 0;
      for (const u of v.upgrades) {
        const r = row(upgradeRows, u.key, pages.upgrades!, () => ctx.send("upgrade", { key: u.key }));
        const visible = !u.owned && u.level <= v.level;
        r.btn.style.display = visible ? "flex" : "none";
        if (!visible) continue;
        shown++;
        r.name.textContent = `${u.label} : ${u.desc}`;
        r.price.textContent = fmt(u.cost);
        r.btn.style.opacity = gloubis >= u.cost ? "1" : ".45";
      }
      const owned = v.upgrades.filter((u) => u.owned).length;
      upgradesEmpty.textContent = shown ? `${owned} amélioration(s) déjà achetée(s).` : `Rien de neuf pour l'instant : monte de niveau. (${owned} déjà achetée(s))`;
    } else if (currentTab === "market") {
      coinsText.textContent = `🪙 ${fmt(v.coins)} gloubi coin${v.coins > 1 ? "s" : ""}`;
      for (const { coins, b } of frappeButtons) {
        b.textContent = `${fmt(coins * GLOUBIS_PAR_COIN)} → ${fmt(coins)} GC`;
        b.style.opacity = gloubis >= coins * GLOUBIS_PAR_COIN ? "1" : ".4";
      }
      gloubisVus = gloubis;
      const nFrappe = frappeLibre.quantite();
      frappeLibre.go.textContent = nFrappe > 0 ? `Frapper : ${fmt(nFrappe * GLOUBIS_PAR_COIN)} → ${fmt(nFrappe)} GC` : "Frapper";
      frappeLibre.go.style.opacity = nFrappe > 0 && gloubis >= nFrappe * GLOUBIS_PAR_COIN ? "1" : ".4";
      coursText.textContent = `Cours du gloubi coin : 1 GC = ${valeurCoin(v.cours)} HT`;
      for (const { lot, b } of sellButtons) {
        b.textContent = `${fmt(lot)} GC → ${euros(prixHT(lot, v.cours))}`;
        b.style.opacity = v.coins >= lot ? "1" : ".4";
      }
      const nVente = venteLibre.quantite();
      venteLibre.go.textContent = nVente > 0 ? `Vendre : ${fmt(nVente)} GC → ${euros(prixHT(nVente, v.cours))}` : "Vendre";
      venteLibre.go.style.opacity = nVente > 0 && v.coins >= nVente ? "1" : ".4";
    } else if (currentTab === "prestige") {
      prestigeText.textContent =
        `Vider la marmite remet gloubis, machines, améliorations, capacité et niveau à zéro, mais donne de l'essence de gloubi : ` +
        `+${ESSENCE_BONUS * 100} % de production par point, pour toujours. Il faut que la majorité des joueurs connectés votent. ` +
        `Essence actuelle : ${v.essence} · vidanges : ${v.vidanges}.`;
      prestigeGain.textContent = v.essenceGain >= 1 ? `Vider maintenant rapporterait +${v.essenceGain} essence.` : `Pas encore assez : il faut produire 1 M de gloubis depuis la dernière vidange.`;
      voteBtn.textContent = myVote ? "✅ Je vote pour vider (cliquer pour retirer)" : "🌀 Voter pour la Grande Vidange";
      voteBtn.style.opacity = v.essenceGain >= 1 ? "1" : ".45";
      voteInfo.textContent = `${v.votes} vote(s) sur ${v.votesNeeded} nécessaires`;
    }
  };

  ctx.onMessage<IdleView>("state", (s) => {
    const coursChanged = !v || v.coursHist.length !== s.coursHist.length || v.cours !== s.cours;
    v = s;
    receivedAt = performance.now();
    extra = 0;
    if (coursChanged) drawCours(s.coursHist);
    if (s.votes === 0) myVote = false; // après une vidange, les votes repartent de zéro
    scene3d.update(s);
  });
  // Sons (plugin son) : fort pour ce que je fais, discret pour les autres, et seulement si je suis
  // à la marmite ou dans le panneau.
  const son = (nom: string, volume: number, hauteur = 1) => ctx.emit("son:jouer", { son: nom, volume, hauteur });
  const moi = (name: string) => name === ctx.component("player").get(ctx.selfId)?.name;
  const sonDe = (name: string, nom: string, volume: number) => {
    if (moi(name)) son(nom, volume);
    else if (open || near) son(nom, volume * 0.4);
  };
  ctx.onMessage<{ name: string; gain: number }>("pop", ({ name, gain }) => {
    showPop(`${name} touille : +${fmt(gain)}`);
    if (near) son("bulle", 0.2, 0.8 + Math.random() * 0.4);
  });
  ctx.onMessage<{ name: string; label: string; count: number }>("bought", ({ name, label, count }) => {
    showPop(`${name} achète ${count} × ${label}`);
    sonDe(name, "achat", 0.6);
  });
  ctx.onMessage<{ name: string; lot: number; ttc: number }>("sold", ({ name, lot, ttc }) => {
    showPop(`${name} vend ${fmt(lot)} gloubi coins : ${euros(ttc)} TTC en compta`);
    sonDe(name, "vente", 0.7);
  });
  ctx.onMessage<{ name: string; coins: number }>("frappe", ({ name, coins }) => {
    showPop(`${name} frappe ${fmt(coins)} gloubi coin${coins > 1 ? "s" : ""}`);
    sonDe(name, "achat", 0.5);
  });
  ctx.onMessage<{ text: string }>("sell-error", ({ text }) => {
    showPop(text);
    son("erreur", 0.5);
  });
  ctx.onMessage<{ text: string }>("news", ({ text }) => {
    showPop(text);
    ctx.emit("ecran:notif", { texte: text, icone: "🫧", ton: "info" });
    son("annonce", 0.5);
  });

  // ---------------------------------------------------------------- touiller (près de la marmite seulement)
  const scene3d = createScene3d(ctx);
  ctx.onMessage<{ gain: number }>("vidange-fx", () => {
    scene3d.vidange();
    son("vidange", 0.8);
  });

  let near = false;
  let holdingE = false;
  let lastStir = 0;
  const stirOnce = () => {
    if (!near || performance.now() - lastStir < STIR_EVERY_MS) return;
    ctx.send("click", {});
    // Retour immédiat ; le serveur corrige au prochain état.
    if (v) extra += v.clickValue;
    lastStir = performance.now();
    son("bulle", 0.5, 0.8 + Math.random() * 0.4);
    stir.style.transform = "scale(.92)";
    setTimeout(() => (stir.style.transform = ""), 70);
  };
  stir.addEventListener("click", stirOnce);
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyE" && !isTyping()) holdingE = true;
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "KeyE") holdingE = false;
  });
  window.addEventListener("blur", () => (holdingE = false));

  // Indice au sol : « Maintiens E pour touiller ».
  const stirHint = el(
    "div",
    "position:absolute;left:50%;bottom:22%;transform:translateX(-50%);padding:6px 12px;border-radius:8px;display:none;" +
      "background:rgba(25,12,45,.8);border:1px solid #b06cff;color:#fff;font:14px sans-serif",
  );
  const eKey = el("kbd", "display:inline-block;padding:0 6px;margin:0 4px;border-radius:4px;border:1px solid #e3c2ff;background:#3a2160;font:bold 13px monospace", "E");
  stirHint.append("Maintiens", eKey, "pour touiller la marmite");
  ctx.ui.appendChild(stirHint);
  ctx.emit("ecran:placer", { el: stirHint, zone: "action" });

  // ---------------------------------------------------------------- chaque image
  ctx.onFrame((dtMs) => {
    const me = ctx.pose(ctx.selfId);
    near = !!me && distXZ(me, MARMITE) <= STIR_RADIUS && Math.abs(me.y - MARMITE.y) < 4;
    stirHint.style.display = near && !open ? "block" : "none";
    stir.disabled = !near;
    stir.style.filter = near ? "" : "grayscale(1) opacity(.5)";
    stir.style.cursor = near ? "pointer" : "not-allowed";
    if (near && holdingE) stirOnce(); // au rythme de STIR_EVERY_MS
    if (!v) return;
    const now = performance.now();
    const dt = (now - receivedAt) / 1000;
    // Entre deux états du serveur, on extrapole pour voir le compteur monter (sans dépasser la capacité).
    const heat = Math.max(0, v.heat - v.cooling * dt);
    const shown = Math.min(v.capacity, v.gloubis + extra + v.baseRate * (0.25 + 0.75 * heat) * dt);
    const texteBadge = `${fmt(shown)} gloubis · niv. ${v.level}`;
    if (badgeText.textContent !== texteBadge) badgeText.textContent = texteBadge;
    badge.style.display = open && !rangeGloubis.place ? "none" : "block";
    const texteCoins = `🪙 ${fmt(v.coins)} GC`;
    if (coinsEl.textContent !== texteCoins) coinsEl.textContent = texteCoins;
    if (popUntil && now > popUntil) {
      pop.style.opacity = "0";
      popUntil = 0;
    }
    if (open) render(shown, heat);
    scene3d.frame(dtMs, heat, shown / v.capacity, shown, near && now - lastStir < 400);
  });
}
