import type { Note } from "./musique.js";
import { longueurCode, profils, slogan } from "./profils.js";
import "./mobile.css";
import { telephone } from "./telephone.js";

const page = document.querySelector("main")!;
const stockage = "gloubinder:mobile";
let nouveau = location.hash.slice(1);
if (nouveau) history.replaceState(null, "", location.pathname);
let secret = nouveau || sessionStorage.getItem(stockage);
let tour = 0;
let occupe = false;
let derniere: string | undefined;
const os = telephone(() => afficher(derniere), () => void envoyer("fin"), jouer);

// Les accords peuvent partir ensemble. Ne jamais rejouer une frappe en retard.
let enVol = 0;
async function jouer(n: Note): Promise<string> {
  const cle = secret;
  if (!cle || enVol >= 4) return "Le standard sature, ralentis un peu.";
  enVol++;
  try {
    const res = await fetch("/api/plugins/gloubinder", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: cle, action: "note", ...n }),
      signal: AbortSignal.timeout(2000),
    });
    if (res.status === 403 && secret === cle) appairer("La liaison avec le PC a pris fin.");
    if (!res.ok) return "Note perdue en chemin.";
    return (await res.json()).attente ? "Le chef demande une pause." : "";
  } catch {
    return "Note perdue en chemin.";
  } finally {
    enVol--;
  }
}

function bouton(texte: string, clic: () => void, secondaire = false) {
  const b = document.createElement("button");
  b.textContent = texte;
  b.classList.toggle("secondaire", secondaire);
  b.onclick = clic;
  page.append(b);
}

function entete() {
  page.innerHTML = '<header>♥ Gloubinder</header><small></small>';
  page.querySelector("small")!.textContent = slogan;
}

function appairer(message: string) {
  os.arreter();
  secret = null;
  nouveau = "";
  sessionStorage.removeItem(stockage);
  page.innerHTML = "<header>GloubiOS</header>";
  page.insertAdjacentHTML("beforeend", `
    <form>
      <h1>Relier le téléphone</h1>
      <p role="status"></p>
      <label for="code">Code sous le QR sur le PC</label>
      <input id="code" placeholder="AB12 CD34 EF56" autocomplete="off" spellcheck="false"
        autocapitalize="characters" maxlength="16" required>
      <button>Me connecter</button>
      <small>Sur le PC, appuie sur J et garde le QR affiché. Le code expire après 3 minutes.</small>
    </form>`);
  const form = page.querySelector("form")!;
  const info = form.querySelector("p")!;
  info.textContent = message;
  form.onsubmit = e => {
    e.preventDefault();
    if (occupe) return;
    const code = form.querySelector("input")!.value.replace(/[\s-]/g, "").toLowerCase();
    if (code.length !== longueurCode || !/^[0-9a-f]+$/.test(code)) {
      info.textContent = "Recopie les 12 caractères (0 à 9 et A à F).";
      return;
    }
    nouveau = secret = code;
    void envoyer("lier");
  };
}

function afficher(reponse?: string, attente?: boolean) {
  derniere = reponse;
  entete();
  const index = Math.floor(tour / 2) - (reponse ? 1 : 0);
  const p = profils[index % profils.length]!;
  const carte = document.createElement("article");
  // Seul le catalogue local sert à construire la carte.
  carte.innerHTML = '<div class="portrait"></div><h1></h1><p></p>';
  carte.querySelector(".portrait")!.textContent = p.portrait;
  carte.querySelector("h1")!.textContent = p.nom;
  carte.querySelector("p")!.textContent = reponse ?? (tour % 2 ? p.question : p.bio);
  page.append(carte);
  if (reponse) {
    bouton("Au suivant →", () => afficher());
  } else if (tour % 2) {
    p.choix.forEach(([texte], choix) => bouton(texte, () => envoyer("repondre", choix)));
  } else {
    carte.style.touchAction = "pan-y";
    let x = 0;
    carte.onpointerdown = e => {
      if (!e.isPrimary) return;
      carte.setPointerCapture(e.pointerId);
      x = e.clientX;
    };
    carte.onpointermove = e => {
      if (!carte.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - x;
      carte.style.transform = "translateX(" + dx + "px) rotate(" + dx / 15 + "deg)";
    };
    carte.onlostpointercapture = () => { carte.style.transform = ""; };
    carte.onpointerup = e => {
      if (!carte.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX - x;
      if (Math.abs(dx) > 60) void envoyer(dx > 0 ? "aimer" : "passer");
    };
    bouton("← Passer", () => envoyer("passer"), true);
    bouton("♥ Matcher", () => envoyer("aimer"));
  }
  const note = document.createElement("small");
  note.setAttribute("role", "status");
  note.textContent = attente ? "Doucement, Cupidon reprend son souffle. Réessaie dans un instant."
    : reponse ? "Regarde ton personnage sur le PC !"
    : tour % 2 ? "Ta réponse invite ce profil dans le jeu pendant 6 secondes."
    : "Profils fictifs · Glisse à droite pour matcher.";
  page.append(note);
  bouton("Accueil GloubiOS", os.accueil, true);
}

async function envoyer(action: string, choix?: number) {
  if (occupe) return;
  if (!secret) return appairer("Aucun code reçu. Tu peux le saisir ici sans rescanner.");
  occupe = true;
  try {
    const res = await fetch("/api/plugins/gloubinder", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, action, tour, choix }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 403) {
      return appairer(action === "lier"
        ? "Code refusé, expiré ou déjà utilisé. Si le PC indique « connecté », déconnecte-le avec J puis redemande un QR."
        : "La liaison avec le PC a pris fin.");
    }
    if (res.status === 404) return appairer("GloubiOS est indisponible sur ce serveur.");
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (data.fin) return appairer("Téléphone déconnecté.");
    if (data.secret) {
      nouveau = "";
      secret = data.secret;
      sessionStorage.setItem(stockage, data.secret);
    }
    tour = data.tour;
    derniere = data.reponse;
    if (action === "lier" || action === "etat") os.demarrer();
    else if (os.surFiche()) afficher(derniere, data.attente);
    if (data.reponse) os.notifier("💘 Ton rendez-vous a débarqué sur le PC. Fais semblant d’être surpris.");
  } catch {
    page.innerHTML = "<header>GloubiOS</header><article>Connexion au jeu interrompue.</article>";
    bouton("Réessayer", () => envoyer(nouveau ? "lier" : "etat"));
  } finally {
    occupe = false;
  }
}
page.innerHTML = "<header>GloubiOS</header>";
void envoyer(nouveau ? "lier" : "etat");
