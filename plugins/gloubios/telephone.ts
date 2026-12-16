import { clavier } from "./clavier.js";
import { bonus, flan, pif } from "./bonus.js";
import { galerie } from "./galerie.js";
import { slogan } from "./profils.js";
import "./telephone.css";

const applis = [
  ["💘", "Gloubinder", "#ec3263"], ["🛍️", "Store", "#6a49da"], ["🐌", "Vanessa", "#217455"],
  ["🔥", "GlouP*rn", "#281e32"], ["🧮", "Calcul", "#175175"], ["⚙️", "Réglages", "#505670"],
] as const;
type Appli = typeof bonus[number][1] | typeof applis[number][1] | "Accueil" | "Notifications" | "Récentes";

export function telephone(rencontres: () => void, quitter: () => void, jouer: Parameters<typeof clavier>[1]) {
  const contenu = document.querySelector("main")!;
  const barre = document.createElement("div");
  const nav = document.createElement("nav");
  barre.className = "statut";
  barre.innerHTML = '<button aria-label="Notifications">GloubiOS</button><span>▴▴▴　87% ▰</span>';
  nav.innerHTML = '<button aria-label="Retour">◀</button><button aria-label="Accueil">●</button><button aria-label="Récentes">■</button>';
  document.body.prepend(barre);
  document.body.append(nav);
  let ecran: Appli = "Accueil";
  let precedent: Appli = "Accueil";
  let recent: Appli | undefined;
  let actif = false;
  let discret = false;
  const messages = ["🐌 Vanessa a franchi une feuille morte.", "🛍️ Le Store a mis à jour ses conditions. Personne ne les a lues."];
  let nonLus = messages.length;
  const alertes = barre.querySelector("button")!;
  function badge() {
    alertes.textContent = "GloubiOS　" + (nonLus ? "● " + nonLus : "⌄");
  }
  function notifier(texte: string) {
    messages.unshift(texte);
    messages.length = Math.min(8, messages.length);
    nonLus++;
    badge();
    if (!discret && document.visibilityState === "visible") navigator.vibrate?.(30);
  }
  function bouton(texte: string, action: () => void, parent: HTMLElement = contenu) {
    const b = document.createElement("button");
    b.textContent = texte;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  function reset(classe: string) {
    document.body.className = classe;
    contenu.replaceChildren();
    window.scrollTo(0, 0);
  }
  const installees = new Set<string>();
  for (const [, nom] of bonus) {
    if (localStorage.getItem("gloubios:" + nom)) installees.add(nom);
  }
  function store() {
    document.body.classList.add("boutique");
    contenu.innerHTML = `<header>Gloubi Store</header>
      <section><small>LA SÉLECTION DU MARDI</small><h1>Trois pépites. Zéro utilité.</h1>
      Gratuit · Installation fictive dans GloubiOS</section>`;
    for (const [icone, nom, couleur, note, description] of bonus) {
      const fiche = document.createElement("article");
      fiche.innerHTML = `<span style="background:${couleur}">${icone}</span>
        <div><strong>${nom}</strong><br><small>${note}</small></div><p>${description}</p>`;
      contenu.append(fiche);
      const action = bouton("", () => {
        if (installees.has(nom)) return ouvrir(nom);
        installees.add(nom);
        localStorage.setItem("gloubios:" + nom, "1");
        notifier(icone + " " + nom + " est sur ton écran d’accueil.");
        actualiser();
      }, fiche);
      function actualiser() {
        action.textContent = installees.has(nom) ? "Ouvrir" : "Installer";
        action.setAttribute("aria-label", action.textContent + " " + nom);
      }
      actualiser();
    }
    contenu.insertAdjacentHTML("beforeend", `<article><span style="background:#ec3263">💘</span>
      <div><strong>Gloubinder</strong><br><small>Sponsorisé · 1,7 ★</small></div>
      <p>${slogan}<br>« J’ai rencontré mon patron. » — Jean-Michel</p></article>`);
    bouton("Ouvrir", () => ouvrir("Gloubinder"), contenu.querySelector("article:last-child")!).setAttribute("aria-label", "Ouvrir Gloubinder");
    bouton("Télécharger 16 Go de RAM", () => notifier("16 Go de RAM imaginaire ajoutés à votre facture."));
  }
  function heure() {
    const h = contenu.querySelector("time");
    if (h) h.textContent = new Date().toLocaleTimeString("fr-FR", {hour:"2-digit", minute:"2-digit"});
  }
  window.setInterval(heure, 10000);
  function ouvrir(app: Appli) {
    if (!actif) return;
    if (app === "Notifications" || app === "Récentes") {
      if (ecran !== "Notifications" && ecran !== "Récentes") precedent = ecran;
    } else if (app !== "Accueil") recent = app;
    ecran = app;
    reset("os");
    if (app === "Accueil") {
      document.body.classList.add("fond");
      contenu.innerHTML = '<div class="horloge"><time></time>Mardi 32 décembre · ☀ 28°</div><div class="grille"></div>';
      heure();
      const grille = contenu.querySelector<HTMLElement>(".grille")!;
      for (const [icone, nom, couleur] of [...applis, ...bonus.filter(([, nom]) => installees.has(nom))]) {
        const b = bouton(nom, () => ouvrir(nom), grille);
        b.innerHTML = `<span style="background:${couleur}">${icone}</span>${nom}`;
      }
      bouton("🔔  " + messages[0], () => ouvrir("Notifications")).className = "bulle";
      return;
    }
    if (app === "Gloubinder") return rencontres();
    if (app === "Store") return store();
    if (app === "GlouP*rn") {
      document.body.classList.add("galerie");
      return galerie(contenu);
    }
    contenu.innerHTML = "<header></header>";
    contenu.querySelector("header")!.textContent = app;
    if (app === "GloubiZik") return clavier(contenu, jouer);
    if (app === "GloubiFlan") return flan(contenu);
    if (app === "GloubiPif") return pif(contenu);
    if (app === "Récentes") {
      const derniere = recent;
      if (derniere) bouton(derniere, () => ouvrir(derniere));
      else contenu.insertAdjacentHTML("beforeend", "<article>Aucune appli récente. Quelle maîtrise de soi.</article>");
    }
    if (app === "Notifications") {
      nonLus = 0;
      badge();
      for (const texte of messages) {
        const ligne = document.createElement("article");
        ligne.textContent = texte;
        contenu.append(ligne);
      }
    }
    if (app === "Réglages") {
      contenu.insertAdjacentHTML("beforeend", "<article>GloubiOS 0.0.1 · Paramètres fictifs<br>Wi-Fi · Freebox_de_Robert<br>Charisme · 3 %</article>");
      bouton(discret ? "Vibrations : non" : "Vibrations : oui", () => { discret = !discret; ouvrir(app); });
      bouton("Mode sombre", () => {
        document.body.classList.add("noir");
        window.setTimeout(() => document.body.classList.remove("noir"), 1500);
      });
      bouton("Réinitialiser ma vie", () => {
        notifier("Réinitialisation refusée. Ta garantie a expiré à la naissance.");
        ouvrir("Notifications");
      });
      bouton("Déconnecter", quitter);
    }
    if (app === "Vanessa") {
      const arrivee = Date.now() + 17 * 3600_000;
      const fin = Number(localStorage.getItem("gloubiOS:vanessa") || arrivee);
      localStorage.setItem("gloubiOS:vanessa", String(fin));
      const metres = Math.max(0, (fin - Date.now()) / 3600_000);
      contenu.insertAdjacentHTML("beforeend", `<article><div class="coeur">🐌</div><h1>${metres.toFixed(2)} m</h1>
        <progress max="17" value="${17 - metres}"></progress><p>${metres ? "Vanessa arrive à pied. Au singulier." : "Vanessa est arrivée. Elle cherche une place."}</p></article>`);
      bouton("Contacter Vanessa", () => {
        notifier("🐌 Vanessa se dirige vers son téléphone. Compte trois jours.");
        ouvrir("Notifications");
      });
    }
    if (app === "Calcul") calcul(contenu);
  }
  function retour() {
    ouvrir(ecran === "Notifications" || ecran === "Récentes" ? precedent : "Accueil");
  }
  alertes.onclick = () => ecran === "Notifications" ? retour() : ouvrir("Notifications");
  let y = 0;
  barre.onpointerdown = e => { y = e.clientY; };
  barre.onpointermove = e => {
    if (e.buttons && e.clientY - y > 15) barre.setPointerCapture(e.pointerId);
  };
  barre.onpointerup = e => { if (e.clientY - y > 45) ouvrir("Notifications"); };
  const [back, home, apps] = nav.querySelectorAll("button");
  back!.onclick = retour;
  home!.onclick = () => ouvrir("Accueil");
  apps!.onclick = () => ouvrir("Récentes");
  badge();
  return {
    demarrer() {
      actif = true;
      recent = undefined;
      ouvrir("Accueil");
    },
    accueil: () => ouvrir("Accueil"),
    arreter() { actif = false; reset(""); },
    notifier,
    surFiche: () => actif && ecran === "Gloubinder",
  };
}

function calcul(zone: HTMLElement) {
  let saisie = "0", gauche = 0, op = "";
  zone.insertAdjacentHTML("beforeend", '<article><output>0</output><p>TVA sentimentale · 20 %</p></article><div class="clavier"></div>');
  const resultat = zone.querySelector("output")!;
  const detail = zone.querySelector("p")!;
  for (const touche of "789÷456×123−C0=+") {
    const b = document.createElement("button");
    b.textContent = touche;
    b.onclick = () => {
      if (touche === "C") {
        op = ""; saisie = "0"; detail.textContent = "TVA sentimentale · 20 %";
      } else if (/\d/.test(touche)) {
        saisie = (saisie === "0" ? touche : saisie + touche).slice(0, 10);
      } else if (touche === "=") {
        if (!op) return;
        const n = Number(saisie);
        const brut = op === "+" ? gauche+n : op === "−" ? gauche-n : op === "×" ? gauche*n : gauche/n;
        detail.textContent = Number.isFinite(brut) ? "Brut " + brut + " · TVA 20 % · Frais de dossier 8 GLB" : "Division par zéro transmise au service compétent.";
        saisie = Number.isFinite(brut) ? String(Number((brut*.8 - 8).toFixed(2))) : "0";
        op = "";
      } else {
        gauche = Number(saisie);
        op = touche;
        saisie = "0";
        detail.textContent = gauche + " " + op;
      }
      resultat.textContent = saisie;
    };
    zone.querySelector(".clavier")!.append(b);
  }
}
