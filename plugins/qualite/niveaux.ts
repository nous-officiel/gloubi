/**
 * Les niveaux de qualité et la règle qui choisit entre eux. Sans Babylon ni DOM, pour les tests.
 */

export interface Niveau {
  nom: string;
  /** Pixels rendus pour un pixel affiché, sur chaque axe (1 = pleine définition). */
  resolution: number;
  ombres: number;
  halo: boolean;
}

/** Du plus beau au plus léger. Chaque cran retire quelque chose qui coûte vraiment. */
export const NIVEAUX: readonly Niveau[] = [
  { nom: "haute", resolution: 1, ombres: 2048, halo: true },
  { nom: "moyenne", resolution: 1, ombres: 1024, halo: false },
  { nom: "basse", resolution: 0.75, ombres: 1024, halo: false },
  { nom: "minimale", resolution: 0.5, ombres: 0, halo: false },
];

/** En dessous, la machine peine : on baisse d'un cran. */
export const SEUIL_BAS = 42;
/** Au-dessus (pendant longtemps), elle a de la marge : on essaie de remonter. */
export const SEUIL_HAUT = 56;
/** Durée d'une fenêtre de mesure (s). */
export const FENETRE = 2;

/**
 * Décide, fenêtre après fenêtre (images par seconde mesurées), du niveau à prendre.
 * - Deux fenêtres lentes de suite : un cran plus bas.
 * - Cinq fenêtres rapides de suite (10 s) : un cran plus haut, sauf si ce niveau a déjà fait
 *   ramer il y a peu (on ne fait pas le yo-yo).
 * - Si baisser n'a servi à rien (la machine bloque ailleurs : processeur, réseau), on revient en
 *   haute qualité et on n'y touche plus pendant deux minutes : autant que ce soit beau.
 */
export class Regulateur {
  niveau = 0;
  private lentes = 0;
  private rapides = 0;
  /** Images par seconde mesurées au niveau 0, pour juger si baisser a aidé. */
  private reference = 0;
  /** Niveau -> instant (s) jusqu'auquel on ne le retente pas. */
  private interdits = new Map<number, number>();
  private pauseJusqua = 0;
  private derniereBaisse = -Infinity;

  /** Une fenêtre de mesure. Renvoie le nouveau niveau (ou le même). */
  mesure(ips: number, maintenant: number): number {
    if (maintenant < this.pauseJusqua) return this.niveau;
    if (this.niveau === 0) this.reference = this.reference ? this.reference * 0.5 + ips * 0.5 : ips;

    if (ips < SEUIL_BAS) {
      this.rapides = 0;
      if (++this.lentes < 2) return this.niveau;
      this.lentes = 0;
      // Un cran remonté qui rame tout de suite : on ne le retentera pas avant un moment.
      if (maintenant - this.derniereHausse < 15) this.interdits.set(this.niveau, maintenant + 120);
      if (this.niveau < NIVEAUX.length - 1) {
        this.niveau++;
        this.derniereBaisse = maintenant;
        return this.niveau;
      }
      // Tout en bas et toujours lent : baisser n'aide pas, autant revenir à la plus belle image.
      if (this.reference && ips < this.reference * 1.15) {
        this.niveau = 0;
        this.pauseJusqua = maintenant + 120;
        this.interdits.clear();
      }
      return this.niveau;
    }
    this.lentes = 0;
    if (ips >= SEUIL_HAUT && this.niveau > 0) {
      if (++this.rapides < 5) return this.niveau;
      this.rapides = 0;
      const vise = this.niveau - 1;
      if ((this.interdits.get(vise) ?? 0) > maintenant) return this.niveau;
      if (maintenant - this.derniereBaisse < 10) return this.niveau;
      this.niveau = vise;
      this.derniereHausse = maintenant;
      return this.niveau;
    }
    this.rapides = 0;
    return this.niveau;
  }

  private derniereHausse = -Infinity;
}

/**
 * Qui bride la machine : le processeur ou la carte graphique ? Baisser la résolution ne soulage
 * que la carte graphique. Sur une machine bridée par le processeur (le cas le plus courant ici :
 * physique, réseau, préparation des images), elle rendrait l'image floue sans gagner une image.
 *
 * On compare le temps de calcul d'une image côté processeur à l'intervalle entre deux images :
 * s'il en remplit l'essentiel, c'est lui. Sinon, l'image attend la carte graphique. Avec une marge
 * entre les deux seuils, pour ne pas changer d'avis à chaque fenêtre.
 */
export class Goulot {
  /** Faux tant qu'on n'a pas vu la carte graphique faire attendre : pleine résolution. */
  carteGraphique = false;

  /** `msProcesseur` : temps moyen de calcul d'une image ; `ips` : images par seconde mesurées. */
  mesure(msProcesseur: number, ips: number): boolean {
    if (!(ips > 0) || !(msProcesseur > 0)) return this.carteGraphique;
    const part = msProcesseur / (1000 / ips);
    if (part < 0.5) this.carteGraphique = true;
    else if (part > 0.8) this.carteGraphique = false;
    return this.carteGraphique;
  }

  /** La résolution à appliquer pour ce niveau. */
  resolution(niveau: Niveau): number {
    return this.carteGraphique ? niveau.resolution : 1;
  }
}
