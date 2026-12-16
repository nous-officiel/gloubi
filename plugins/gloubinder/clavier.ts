import { couleurs, gamme, instruments, type Note } from "./musique.js";

export function clavier(zone: HTMLElement, jouer: (n: Note) => Promise<string>) {
  document.body.classList.add("zik");
  zone.innerHTML = `<header>GloubiZik</header>
    <small>Le talent est facultatif. Les voisins aussi.</small>
    <section class="instruments"></section>
    <div class="scene-zik"><strong>♪</strong><span role="status">Le son sort de ton personnage sur le PC.</span></div>
    <section class="touches"></section>
    <small>Sur le PC, clique dans le jeu pour activer le son. U pour régler les instruments.</small>`;
  const choix = zone.querySelector(".instruments")!;
  const info = zone.querySelector('[role="status"]')!;
  const affiche = zone.querySelector("strong")!;
  let instrument = 0;
  let numero = 0;
  for (const [i, nom] of instruments.entries()) {
    const b = document.createElement("button");
    b.textContent = nom;
    b.setAttribute("aria-pressed", String(i === instrument));
    b.onclick = () => {
      instrument = i;
      for (const autre of choix.children) autre.setAttribute("aria-pressed", String(autre === b));
    };
    choix.append(b);
  }
  for (const [note, nom] of gamme.entries()) {
    const b = document.createElement("button");
    b.style.background = couleurs[note]!;
    b.textContent = nom;
    const touche = async () => {
      const frappe = ++numero;
      affiche.textContent = nom;
      affiche.style.color = couleurs[note]!;
      info.textContent = instruments[instrument]!;
      const erreur = await jouer({ instrument, note });
      if (erreur && frappe === numero) info.textContent = erreur;
    };
    b.onpointerdown = e => { if (e.button === 0) void touche(); };
    b.onclick = e => { if (e.detail === 0) void touche(); };
    zone.querySelector(".touches")!.append(b);
  }
}
