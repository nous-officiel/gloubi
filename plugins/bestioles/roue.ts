/**
 * La roue des bestioles : maintiens B, une roue s'ouvre au centre de l'écran avec ton équipe, les
 * trois lignées que tu portes sur toi (les autres attendent à l'enclos du Village), chacune à sa
 * place (la mémoire des doigts fait le reste). Une forme évoluée prend la place de l'espèce dont
 * elle vient. Un coup de souris vers une part la désigne (elle reste désignée, même si la souris
 * revient au centre), relâcher B l'appelle. Les touches 1 à 3 appellent directement, la molette
 * fait défiler. Chaque part montre la famille (sa couleur), les étoiles du lien et la recharge
 * du pouvoir. Juste après une capture, équipe pleine, la même roue sert à dire qui cède sa place.
 *
 * Ce fichier : la géométrie (pure, testée) et le dessin (DOM). client.ts branche le clavier,
 * la souris et ce qu'on envoie au serveur.
 */
import { type Espece, FAMILLES } from "./especes.js";

/** Au-delà de cette distance au centre (px), la souris désigne une part. */
export const ZONE_MORTE = 26;
/** Le « manche » virtuel (souris capturée) ne va pas plus loin que ça. */
export const MANCHE = 90;
/** Plus court que ça, un appui sur B est un simple appui (le bestiaire) ; plus long, la roue. */
export const APPUI_LONG = 170;

/**
 * La part que désigne un déplacement (dx, dy) depuis le centre, en pixels d'écran (y vers le
 * bas) : 0 en haut, puis dans le sens des aiguilles d'une montre. undefined dans la zone morte.
 */
export function part(dx: number, dy: number, n: number, mort = ZONE_MORTE): number | undefined {
  if (Math.hypot(dx, dy) < mort) return undefined;
  const a = Math.atan2(dx, -dy); // 0 en haut, positif vers la droite
  const pas = (Math.PI * 2) / n;
  return ((Math.round(a / pas) % n) + n) % n;
}

/** Le manche virtuel : on ajoute le mouvement de la souris, borné à `max` px du centre. */
export function pousser(m: { x: number; y: number }, dx: number, dy: number, max = MANCHE) {
  m.x += dx;
  m.y += dy;
  const l = Math.hypot(m.x, m.y);
  if (l > max) {
    m.x *= max / l;
    m.y *= max / l;
  }
  return m;
}

/** La molette : la prochaine part disponible dans un sens (+1 / -1), en partant de `de`. */
export function suivante(de: number | undefined, sens: number, dispo: readonly boolean[]): number | undefined {
  const n = dispo.length;
  let i = de ?? (sens > 0 ? -1 : 0);
  for (let k = 0; k < n; k++) {
    i = (((i + sens) % n) + n) % n;
    if (dispo[i]) return i;
  }
  return undefined;
}

const R = 190; // rayon extérieur (px, repère du SVG)
const r = 74; // rayon intérieur
const SVG = "http://www.w3.org/2000/svg";

/** Une part de couronne, centrée sur l'angle `a` (0 en haut), d'ouverture `ouv`. */
function couronne(a: number, ouv: number, ext: number, int: number) {
  const p = (ang: number, rr: number) => `${(Math.sin(ang) * rr).toFixed(1)} ${(-Math.cos(ang) * rr).toFixed(1)}`;
  const a0 = a - ouv / 2;
  const a1 = a + ouv / 2;
  return `M ${p(a0, int)} L ${p(a0, ext)} A ${ext} ${ext} 0 0 1 ${p(a1, ext)} L ${p(a1, int)} A ${int} ${int} 0 0 0 ${p(a0, int)} Z`;
}

export const CSS_ROUE = `
.bt-roue { position:absolute; left:50%; top:50%; width:0; height:0; pointer-events:none; z-index:5; }
.bt-roue .fond { position:absolute; left:-260px; top:-260px; width:520px; height:520px; border-radius:50%;
  background:radial-gradient(circle, #0a1d14aa 0, #0a1d1466 45%, transparent 70%); }
.bt-roue .anneau { position:absolute; left:-200px; top:-200px; width:400px; height:400px; overflow:visible;
  transform:scale(.82) rotate(-12deg); opacity:0; transition:transform .16s cubic-bezier(.2,1.5,.4,1), opacity .12s; }
.bt-roue.ouverte .anneau { transform:none; opacity:1; }
.bt-roue .part { fill:#0f2a1fd0; stroke:#9be36a55; stroke-width:1.5; transition:fill .1s; }
.bt-roue .part.inconnue { fill:#1a221ec0; stroke:#ffffff18; }
.bt-roue .part.vise { fill:var(--c); fill-opacity:.55; stroke:#fff; stroke-width:2.5; }
.bt-roue .part.actif { stroke:#ffe36b; stroke-width:2.5; }
.bt-roue .bord { fill:none; stroke:#ffffff30; stroke-width:1; }
.bt-roue .case { position:absolute; width:92px; margin-left:-46px; margin-top:-46px; display:flex; flex-direction:column; align-items:center;
  color:#eaffd9; font:600 11px system-ui, sans-serif; text-align:center; text-shadow:0 1px 2px #000c;
  transform:scale(.6); opacity:0; transition:transform .18s cubic-bezier(.2,1.6,.4,1), opacity .12s; }
.bt-roue.ouverte .case { transform:scale(1); opacity:1; }
.bt-roue.ouverte .case.vise { transform:scale(1.18); }
.bt-roue .case .num { position:absolute; left:6px; top:-2px; font:700 10px ui-monospace, monospace; color:#ffffffaa; }
.bt-roue .case b { font-size:12.5px; color:#fff; }
.bt-roue .case small { font-size:10.5px; color:#cfe6c0; }
.bt-roue .case.inconnue { color:#8a9585; } .bt-roue .case.inconnue b { color:#8a9585; }
.bt-roue .icone { position:relative; width:46px; height:40px; margin-bottom:2px; }
.bt-roue .icone .bt-blob { width:46px; height:40px; }
.bt-roue .case.inconnue .bt-blob { background:#3b453f !important; box-shadow:inset -4px -5px 0 #0003; }
.bt-roue .case.inconnue .bt-blob::before, .bt-roue .case.inconnue .bt-blob::after { display:none; }
.bt-roue .icone .rech { position:absolute; inset:-4px; border-radius:50%;
  background:conic-gradient(transparent calc(var(--k,1) * 360deg), #000a 0); }
.bt-roue .icone .s { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font:800 13px system-ui; color:#fff; }
.bt-roue .case .avec { position:absolute; right:4px; top:-4px; font-size:13px; }
.bt-roue .case .etoiles { font-size:10px; letter-spacing:1px; color:#ffe36b; line-height:1; }
.bt-roue .case .etoiles i { font-style:normal; color:#ffffff40; }
.bt-roue .case .evo { position:absolute; left:50%; top:-14px; transform:translateX(-50%); padding:0 5px; border-radius:6px; background:#ffe36b; color:#3a2600;
  font:800 9.5px system-ui; white-space:nowrap; animation:bt-evo 1.2s ease-in-out infinite; }
@keyframes bt-evo { 50% { box-shadow:0 0 10px #ffe36b; } }
.bt-roue .icone .fam { position:absolute; right:-3px; bottom:-1px; width:11px; height:11px; border-radius:50%; border:2px solid #0f2a1f; }
.bt-roue .centre .fam { font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:.06em; }
.bt-roue .centre { position:absolute; left:-70px; top:-70px; width:140px; height:140px; border-radius:50%; display:flex; flex-direction:column;
  align-items:center; justify-content:center; padding:10px; box-sizing:border-box; text-align:center; color:#eaffd9;
  font:600 11.5px/1.3 system-ui, sans-serif; background:radial-gradient(circle, #0f2a1ff2 60%, #0f2a1fc0); border:2px solid var(--c, #9be36a88);
  box-shadow:0 0 22px #000a, 0 0 0 4px #00000030; transform:scale(.6); opacity:0; transition:transform .14s, opacity .1s; }
.bt-roue.ouverte .centre { transform:scale(1); opacity:1; }
.bt-roue .centre b { font-size:15px; color:#fff; }
.bt-roue .centre .pv { color:var(--c, #9be36a); font-weight:800; font-size:12.5px; margin-top:2px; }
.bt-roue .centre .etat { margin-top:3px; font-size:10.5px; color:#cfe6c0; }
.bt-roue .manche { position:absolute; left:-5px; top:-5px; width:10px; height:10px; border-radius:50%; background:#fff; box-shadow:0 0 0 2px #0008, 0 0 8px #fff; }
.bt-roue .aide { position:absolute; width:560px; left:-280px; top:218px; text-align:center; color:#eaffd9; font:600 12px system-ui, sans-serif; text-shadow:0 1px 2px #000; }
.bt-roue .aide kbd { padding:0 5px; border-radius:3px; background:#eaffd9; color:#0f2a1f; font:700 11px ui-monospace, monospace; }
.bt-roue.choisi .anneau, .bt-roue.choisi .case:not(.vise), .bt-roue.choisi .centre { opacity:0; transition:opacity .18s; }
.bt-roue.choisi .case.vise { transform:scale(1.45); opacity:0; transition:transform .22s ease-out, opacity .22s; }

.bt-roue .bandeau { position:absolute; width:560px; left:-280px; top:-262px; text-align:center; padding:6px 0; border-radius:10px; background:#ffe36b; color:#3a2600;
  font:800 14px system-ui, sans-serif; box-shadow:0 4px 18px #0007; }
.bt-roue .case.libre b { color:#cfe6c0; font-weight:600; }
`;

/** Une place de l'équipe : la lignée qui l'occupe et son état. undefined : la place est libre. */
export type Place = { base: Espece; etat: EtatCase } | undefined;

export interface EtatCase {
  /** Combien de bestioles de cette lignée (formes évoluées comprises). */
  n: number;
  /** La forme qu'on appelle depuis cette part (la plus évoluée qu'on ait). */
  forme?: Espece;
  /** Secondes de recharge restantes (0 = prêt), sur combien. */
  reste: number;
  total: number;
  /** Les étoiles du lien (0 à 3), et si elle peut évoluer. */
  niveau: number;
  evoluable: boolean;
}

/** « ★★☆ » : les étoiles du lien, en HTML sûr (pas de texte venu d'ailleurs). */
export const etoiles = (n: number) => `${"★".repeat(n)}<i>${"★".repeat(Math.max(0, 3 - n))}</i>`;

/** Construit la roue (cachée), à `n` places, et rend de quoi la mettre à jour. */
export function creerRoue(parent: HTMLElement, n: number) {
  const ouv = (Math.PI * 2) / n;
  const racine = document.createElement("div");
  racine.className = "bt-roue";
  racine.hidden = true;
  const fond = document.createElement("div");
  fond.className = "fond";
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "anneau");
  svg.setAttribute("viewBox", "-200 -200 400 400");
  const parts: SVGPathElement[] = [];
  for (let i = 0; i < n; i++) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", couronne(i * ouv, ouv - 0.035, R, r));
    p.setAttribute("class", "part");
    svg.append(p);
    parts.push(p);
  }
  const bord = document.createElementNS(SVG, "circle");
  bord.setAttribute("class", "bord");
  bord.setAttribute("r", String(R + 6));
  svg.append(bord);
  racine.append(fond, svg);

  const cases = Array.from({ length: n }, (_, i) => {
    const c = document.createElement("div");
    c.className = "case";
    const rr = (R + r) / 2;
    c.style.left = `${Math.sin(i * ouv) * rr}px`;
    c.style.top = `${-Math.cos(i * ouv) * rr}px`;
    c.style.transitionDelay = `${i * 12}ms`;
    racine.append(c);
    return { el: c, cle: "" };
  });

  const centre = document.createElement("div");
  centre.className = "centre";
  const manche = document.createElement("div");
  manche.className = "manche";
  const aide = document.createElement("div");
  aide.className = "aide";
  aide.innerHTML = `Vise une part à la souris, relâche <kbd>B</kbd> pour l'appeler · <kbd>1</kbd>…<kbd>${n}</kbd> direct · molette · clic droit : annuler`;
  const bandeau = document.createElement("div");
  bandeau.className = "bandeau";
  bandeau.hidden = true;
  racine.append(centre, manche, aide, bandeau);
  parent.append(racine);

  function dessinerCase(i: number, place: Place, actif: boolean) {
    const k = cases[i]!;
    const etat = place?.etat;
    const cle = `${place?.base.cle}|${etat?.n ?? 0}|${etat?.forme?.cle}|${Math.ceil(etat?.reste ?? 0)}|${actif}|${etat?.niveau}|${etat?.evoluable}`;
    if (k.cle === cle) return;
    k.cle = cle;
    const connue = !!place && !!etat?.n;
    k.el.classList.toggle("inconnue", !connue);
    k.el.classList.toggle("libre", !place);
    parts[i]!.classList.toggle("inconnue", !connue);
    parts[i]!.classList.toggle("actif", actif);
    k.el.replaceChildren();
    if (!place || !etat) {
      // Une place libre : la prochaine capture la prendra.
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = String(i + 1);
      const nom = document.createElement("b");
      nom.textContent = "place libre";
      const sous = document.createElement("small");
      sous.textContent = "capture, ou enclos du Village";
      k.el.append(num, nom, sous);
      return;
    }
    const e = etat.forme ?? place.base;
    parts[i]!.style.setProperty("--c", FAMILLES[e.famille].couleur);
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = String(i + 1);
    const icone = document.createElement("div");
    icone.className = "icone";
    const blob = document.createElement("div");
    blob.className = "bt-blob";
    blob.style.background = e.couleur;
    icone.append(blob);
    if (connue) {
      const fam = document.createElement("div");
      fam.className = "fam";
      fam.style.background = FAMILLES[e.famille].couleur;
      icone.append(fam);
    }
    if (connue && etat.reste > 0) {
      const rech = document.createElement("div");
      rech.className = "rech";
      rech.style.setProperty("--k", String(1 - Math.min(1, etat.reste / Math.max(0.1, etat.total))));
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = `${Math.ceil(etat.reste)}`;
      icone.append(rech, s);
    } else if (!connue) {
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = "?";
      icone.append(s);
    }
    const nom = document.createElement("b");
    nom.textContent = connue ? e.nom : "???";
    const sous = document.createElement("small");
    sous.textContent = connue ? `${e.pouvoir.nom} · ×${etat.n}` : "pas encore capturée";
    k.el.append(num, icone, nom);
    if (connue) {
      const et = document.createElement("div");
      et.className = "etoiles";
      et.innerHTML = etoiles(etat.niveau);
      k.el.append(et);
    }
    k.el.append(sous);
    if (connue && etat.evoluable) {
      const evo = document.createElement("span");
      evo.className = "evo";
      evo.textContent = "peut évoluer";
      k.el.append(evo);
    }
    if (actif) {
      const avec = document.createElement("span");
      avec.className = "avec";
      avec.textContent = "★";
      avec.title = "avec toi";
      k.el.append(avec);
    }
  }

  let centreCle = "";
  return {
    racine,
    ouvrir() {
      racine.classList.remove("choisi");
      racine.hidden = false;
      void racine.offsetWidth; // relancer les transitions
      racine.classList.add("ouverte");
    },
    fermer(choisi: boolean) {
      racine.classList.remove("ouverte");
      if (choisi) {
        racine.classList.add("choisi");
        setTimeout(() => {
          if (!racine.classList.contains("ouverte")) racine.hidden = true;
        }, 230);
      } else racine.hidden = true;
    },
    /**
     * À chaque image, roue ouverte. `places` : l'équipe, place par place ; `vise` : la part
     * désignée ; `manche` : le point virtuel (px) ; `echange` : le nom de la bestiole qui attend
     * qu'on lui cède une place (la roue sert alors à dire laquelle part à l'enclos).
     */
    maj(places: readonly Place[], actif: string, vise: number | undefined, m: { x: number; y: number } | undefined, echange = "") {
      const avec = (p: Place) => !!p && !!actif && (actif === p.base.cle || actif === p.base.evolution);
      for (let i = 0; i < n; i++) {
        const p = places[i];
        dessinerCase(i, p, avec(p));
        const v = vise === i;
        cases[i]!.el.classList.toggle("vise", v);
        parts[i]!.classList.toggle("vise", v && !!p?.etat.n);
      }
      manche.hidden = !m;
      if (m) manche.style.transform = `translate(${m.x}px, ${m.y}px)`;
      const texte = echange ? `Qui laisse sa place à ${echange} ? Elle ira l'attendre à l'enclos.` : "";
      if (bandeau.textContent !== texte) bandeau.textContent = texte;
      bandeau.hidden = !echange;
      const place = vise !== undefined ? places[vise] : places.find(avec);
      const base = place?.base;
      const et = place?.etat;
      const e = et?.forme ?? base;
      const reste = Math.ceil(et?.reste ?? 0);
      const cle = `${e?.cle}|${et?.n ?? 0}|${reste}|${actif}|${vise}|${et?.niveau}|${echange}`;
      if (cle === centreCle) return;
      centreCle = cle;
      centre.replaceChildren();
      centre.style.setProperty("--c", e && et?.n ? FAMILLES[e.famille].couleur : "#9be36a88");
      const ligne = (classe: string, texte: string, tag: "div" | "b" = "div") => {
        const d = document.createElement(tag);
        d.className = classe;
        d.textContent = texte;
        centre.append(d);
      };
      if (!e || !et?.n) {
        ligne("", vise !== undefined ? "Place libre" : "Aucune bestiole", "b");
        ligne("etat", vise !== undefined ? "ta prochaine capture la prendra" : "vise une part");
      } else if (echange) {
        ligne("fam", `${FAMILLES[e.famille].nom} · ${"★".repeat(et.niveau)}`);
        ligne("", e.nom, "b");
        ligne("etat", "part à l'enclos");
        ligne("pv", `${echange} prend sa place`);
      } else {
        ligne("fam", `${FAMILLES[e.famille].nom} · ${"★".repeat(et.niveau)}`);
        ligne("", e.nom, "b");
        ligne("pv", e.pouvoir.nom);
        ligne("etat", `${e.passif.nom} : ${e.passif.texte}`);
        ligne("etat", e.cle === actif ? "déjà avec toi" : reste > 0 ? `recharge : ${reste} s` : "pouvoir prêt");
        if (et.evoluable) ligne("etat", "★★★ : elle peut évoluer (bestiaire, B)");
      }
    },
  };
}
