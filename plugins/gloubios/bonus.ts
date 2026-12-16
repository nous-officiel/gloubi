export const bonus = [
  ["🎶", "GloubiZik", "#5a2cbc", "Musique · 0 plainte classée", "Quatre instruments et huit notes pour ruiner la tranquillité de la Place."],
  ["🍮", "GloubiFlan", "#ffae32", "Jeu · 4,8 ★", "Démoule le flan à la seconde près. La belle-famille regarde."],
  ["👃", "GloubiPif", "#448870", "Beauté · 3,2 ★", "Crée ton parfum de luxe avec les restes du frigo."],
] as const;

export function flan(zone: HTMLElement) {
  zone.insertAdjacentHTML("beforeend", `<article class="atelier">
    <div>🍮</div><h1>Le grand démoulage</h1>
    <p>Lance la cuisson et démoule à 3 secondes pile. Compte dans ta tête.</p>
    <button>Lancer la cuisson</button><p role="status"></p></article>`);
  const b = zone.querySelector("button")!;
  const bilan = zone.querySelector<HTMLElement>('[role="status"]')!;
  let debut: number | undefined;
  b.onclick = () => {
    const maintenant = performance.now();
    if (debut === undefined) {
      debut = maintenant;
      bilan.textContent = "Le flan te fixe.";
      b.textContent = "Démouler";
      zone.querySelector("article")!.classList.add("cuisson");
      return;
    }
    const duree = Math.round((maintenant - debut) / 10) / 100;
    debut = undefined;
    zone.querySelector("article")!.classList.remove("cuisson");
    const verdict = Math.abs(duree - 3) < .155 ? "Parfait. Ta belle-mère demande un contrôle antidopage."
      : duree < 3 ? "Ça se boit. On va dire que c’est une crème anglaise."
      : "Il est porteur. On peut construire un étage dessus.";
    bilan.textContent = duree.toFixed(2).replace(".", ",") + " s · " + verdict;
    b.textContent = "Recuire un flan";
  };
}

export function pif(zone: HTMLElement) {
  zone.insertAdjacentHTML("beforeend", `<article class="atelier">
    <div>🧴</div><h1>Haute parfumerie</h1>
    <label>Note de tête<select><option>Cornichon</option><option>Camembert</option><option>Surimi</option></select></label>
    <label>Note de fond<select><option>Cave humide</option><option>Siège de bus</option><option>Vestiaire</option></select></label>
    <button>Vaporiser</button><p role="status"></p></article>`);
  const [tete, fond] = zone.querySelectorAll("select");
  const noms = ["Saumure de minuit", "Ligne 404", "Pickleball", "Brie de sous-sol", "Terminus lacté", "Pied de luxe", "Marée basse", "Thon de transport", "Eau de bassin"];
  const effets = ["Vanessa a fait demi-tour. Ça lui a pris six heures.", "Le chauffeur a ouvert toutes les fenêtres.", "Les chaussettes sont sorties seules."];
  zone.querySelector("button")!.onclick = () => {
    const i = fond!.selectedIndex;
    zone.querySelector('[role="status"]')!.textContent = "« " + noms[tete!.selectedIndex * 3 + i] + " » · " + effets[i];
  };
}
