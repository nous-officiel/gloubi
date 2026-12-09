/**
 * Les gestes du contrôleur : le serveur choisit (composant `controleur.geste`), le client
 * joue l'animation correspondante du modèle `assets/controleur.glb`.
 * `vitesse` : à quelle allure il avance (u/s) ; `vitesseAnim` : l'allure pour laquelle
 * l'animation a été faite (mesurée sur le pied d'appui). Le client accélère l'animation
 * d'autant, pour que les pieds ne glissent pas.
 */
export const GESTES = {
  /** Il entre en douce, accroupi, en se retournant d'un coup. */
  scan: { anim: "Walking_Scan_with_Sudden_Look_Back", vitesse: 0.61, vitesseAnim: 0.61 },
  /** Il trotte vers le bureau compta. */
  marche: { anim: "Walking", vitesse: 2.2, vitesseAnim: 1.43 },
  /** Bloqué par un barrage : il parlemente. */
  palabre: { anim: "Agree_Gesture", vitesse: 0, vitesseAnim: 0 },
  /** Il épluche les comptes en gesticulant. */
  examen: { anim: "Agree_Gesture", vitesse: 0, vitesseAnim: 0 },
  /** Une amende : il jubile. */
  joie: { anim: "Cheer_with_Both_Hands", vitesse: 0, vitesseAnim: 0 },
  /** Une grosse amende : salto vrillé. */
  triomphe: { anim: "_360_Power_Spin_Jump", vitesse: 0, vitesseAnim: 0 },
  /** Rien à redire : il repart en marmonnant. */
  bredouille: { anim: "Agree_Gesture", vitesse: 0, vitesseAnim: 0 },
  /** Il a renoncé devant le barrage : il détale. */
  fuite: { anim: "Running", vitesse: 5.3, vitesseAnim: 5.33 },
} as const;

export type Geste = keyof typeof GESTES;

/** Durée de l'entrée en douce (une boucle de l'animation). */
export const DUREE_SCAN = 6.7;
/** À partir de là (centimes), l'amende mérite un salto. */
export const GROSSE_AMENDE = 50_000;
