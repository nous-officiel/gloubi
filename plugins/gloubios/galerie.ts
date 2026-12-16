/** Clichés fictifs dessinés localement. La mosaïque masque toujours un objet banal. */
const scenes = [
  ["Gérard se fait pétrir la baguette", "🥖", "Boulangerie du Rond-Point · 05 h 12", "#9d3e64", "#ffb54e"],
  ["Chantal sort ses grosses boules", "🎳", "Bowling municipal · piste 6", "#434290", "#f3848d"],
  ["Robert s’astique le manche", "🧹", "Local des agents d’entretien · 23 h 41", "#105c68", "#9ada6d"],
  ["Monique passe à la casserole", "🍳", "Concours d’omelettes · quart de finale", "#81372a", "#6ccac4"],
] as const;

export function galerie(zone: HTMLElement) {
  zone.innerHTML = '<header>Glou<b>P*rn</b></header><small>Les dossiers chauds de la Place · Tout public, sauf les pixels.</small>';
  for (const [titre, objet, lieu, fond, peau] of scenes) {
    const bouton = document.createElement("button");
    bouton.className = "photo";
    bouton.innerHTML = '<canvas width="560" height="320"></canvas><strong></strong><small>Toucher pour lever la censure</small>';
    bouton.querySelector("strong")!.textContent = titre;
    const c = bouton.querySelector("canvas")!.getContext("2d")!;
    const lumiere = c.createRadialGradient(320, 80, 20, 320, 80, 400);
    lumiere.addColorStop(0, fond);
    lumiere.addColorStop(1, "#100d20");
    c.fillStyle = lumiere;
    c.fillRect(0, 0, 560, 320);
    function rond(x: number, y: number, r: number, couleur: string | CanvasGradient) {
      c.fillStyle = couleur;
      c.beginPath();
      c.arc(x, y, r, 0, 2 * Math.PI);
      c.fill();
    }
    for (let i = 0; i < 16; i++) rond(i * 42, 30 + 18 * Math.sin(i), 8, "#ffe9a8");
    // Portrait de Gloubi en bleu de travail, éclairé par les lampions.
    rond(155, 322, 128, "#3462ab");
    const teint = c.createRadialGradient(112, 78, 4, 150, 140, 123);
    teint.addColorStop(0, "#fff5d6");
    teint.addColorStop(.4, peau);
    teint.addColorStop(1, "#532345");
    rond(150, 140, 120, teint);
    for (const x of [141, 211]) {
      rond(x, 120, 26, "white");
      rond(x + 12, 127, 12, "#1c1232");
      rond(x + 14, 122, 4, "white");
    }
    for (const x of [101, 238]) rond(x, 162, 15, "#fa5b7777");
    rond(179, 174, 13, "#3d1c30");
    c.fillStyle = "#392034";
    c.fillRect(0, 267, 560, 53);
    c.font = "152px sans-serif";
    c.fillText(objet, 290, 252);
    for (const x of [278, 485]) rond(x, 236, 32, peau);
    const original = c.getImageData(248, 100, 272, 176);
    const miniature = document.createElement("canvas");
    miniature.width = 17;
    miniature.height = 11;
    miniature.getContext("2d")!.drawImage(c.canvas, 248, 100, 272, 176, 0, 0, 17, 11);
    c.imageSmoothingEnabled = false;
    let masque = true;
    function afficher() {
      if (masque) c.drawImage(miniature, 248, 100, 272, 176);
      else c.putImageData(original, 248, 100);
      bouton.querySelector("small")!.textContent = masque ? "Toucher pour lever la censure" : lieu;
      bouton.setAttribute("aria-pressed", String(!masque));
    }
    afficher();
    bouton.onclick = () => { masque = !masque; afficher(); };
    zone.append(bouton);
  }
}
