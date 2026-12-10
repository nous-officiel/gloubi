/**
 * Les PNJ guides et ce qu'ils racontent. Partagé par server.ts (où ils se tiennent, à quoi ils
 * ressemblent) et client.ts (la conversation). Fonctions et données pures : testables sans serveur.
 *
 * Ton idée mérite son guide ? Ajoute une entrée à PNJS : une clé, un nom, où il se tient, ses
 * touches et ses réponses. Place-le à plus de 3 m de tout ce qui s'ouvre déjà avec E (le test
 * guide.test.ts le vérifie pour les lieux connus), sinon E ouvrirait les deux.
 */
import { LIEUX } from "../ile-sauvage/terrain.js";

export type Chapeau = "pointu" | "haut-de-forme" | "casquette" | "beret" | "casque" | "chignon";

export interface Pnj {
  /** Identifiant (composant `pnj`). */
  cle: string;
  nom: string;
  /** Ce qu'il fait, sous son nom. */
  role: string;
  /** Composant défini par le plugin qu'il présente : sans lui (plugin éteint), le PNJ ne vient pas. */
  requiert?: string;
  /**
   * Où il se tient, à plat. `y` : le dessus du sol sous ses pieds (l'archipel flotte, rien n'y
   * est converti). Sans `y`, il est sur l'Île Sauvage : le sol se calcule et il est posé sur la planète.
   */
  x: number;
  y?: number;
  z: number;
  /** Le point qu'il regarde (à plat). */
  regarde: { x: number; z: number };
  allure: { corps: string; chapeau: Chapeau; couleur: string };
  /** Ce qu'il dit quand on vient lui parler. */
  salut: string;
  /** Les touches de son lieu : [touche, ce qu'elle fait]. */
  touches: Array<[string, string]>;
  /** Les questions qu'on peut lui poser, et ses réponses. */
  questions: Array<{ q: string; r: string }>;
}

/** Distance (m) pour lui parler avec E. */
export const PORTEE = 2.6;

// Le phare de l'Île Sauvage : le PNJ se tient à côté du Rayon (calculé comme dans ile-sauvage/server.ts).
const phare = LIEUX.find((l) => l.sorte === "phare");
const PHARE = phare
  ? (() => {
      const c = Math.cos(phare.rot);
      const s = Math.sin(phare.rot);
      return { x: phare.x - 7 * s + 5.5 * c, z: phare.z + 7 * c + 5.5 * s, regarde: { x: phare.x - 7 * s, z: phare.z + 7 * c } };
    })()
  : { x: 0, z: 0, regarde: { x: 1, z: 0 } };

export const PNJS: Pnj[] = [
  {
    cle: "accueil",
    nom: "Gloubinette",
    role: "Hôtesse d'accueil de la Place",
    x: -5,
    y: 0,
    z: -5,
    regarde: { x: 0, z: 0 },
    allure: { corps: "#ff7ad9", chapeau: "pointu", couleur: "#ffd166" },
    salut: "Bienvenue à Gloubi ! Ici, tout le monde ajoute ses idées en vrac. Chaque lieu a son guide comme moi : va leur parler, touche E.",
    touches: [
      ["ZQSD / flèches", "se déplacer"],
      ["Espace", "sauter (et ouvrir le parachute en tombant)"],
      ["Molette", "zoomer la caméra"],
      ["Entrée", "écrire dans le chat"],
      ["I", "ouvrir la marmite à gloubis, de n'importe où"],
      ["O", "voir les objectifs communs"],
      ["G", "faire grève (ou reprendre le travail)"],
    ],
    questions: [
      {
        q: "Où aller ?",
        r: "Autour de la Place, des passerelles et des ponts mènent aux îles. Au nord, la Tour du Vertige. À l'est, l'Île aux Champignons (et, tout en haut, l'Île Céleste). Au sud, la Fosse à Balles. À l'ouest, le Flipper Géant. Au nord-ouest, l'Île du Gloubi et sa marmite. Au nord-est, le Centre spatial. Sur la Place même : le service compta au fond, le standard téléphonique, le syndicat et le tremplin des santiags volantes.",
      },
      {
        q: "Et si je saute dans le vide ?",
        r: "Tu tombes 150 m plus bas sur l'Île Sauvage. Espace pendant la chute ouvre le parachute (il s'ouvre tout seul près du sol après une grande chute). Là-bas, on se bat et on fouille les maisons. Pour remonter : le Rayon, au pied du phare.",
      },
      {
        q: "C'est quoi les gloubis ?",
        r: "La monnaie de la marmite commune. Appuie sur I : tu vois la marmite, tu achètes des machines qui produisent toutes seules, et tu vends les gloubis à la compta au cours du jour. Pour touiller, il faut être sur l'Île du Gloubi (E).",
      },
      {
        q: "On a des objectifs ?",
        r: "Oui, communs à tout le monde : touche O. Vaincre le Maestro, produire des gloubis, lancer des fusées… À 100 %, un bouton apparaît sur l'Île Céleste et relance la partie en plus dur (prestige).",
      },
      {
        q: "Je suis payé ?",
        r: "Oui ! Tant que tu es connecté, tu es salarié : une paie toutes les 5 minutes, passée en compta. Si les comptables ne versent pas les salaires, tu te mets en grève. Va voir le délégué syndical, à gauche de la Place.",
      },
      {
        q: "Un bandeau rouge s'affiche…",
        r: "C'est un plugin qui a planté : il s'éteint et le bandeau dit lequel et pourquoi. Le reste du jeu continue. Préviens la personne qui l'a ajouté !",
      },
    ],
  },
  {
    cle: "compta",
    nom: "Bernard Débit",
    role: "Chef du service compta",
    requiert: "ordinateur",
    x: 2,
    y: 0,
    z: 3.4,
    regarde: { x: 0, z: 0 },
    allure: { corps: "#3b5b92", chapeau: "casquette", couleur: "#1b2a44" },
    salut: "Ah, du renfort ! Derrière moi, les écrans de GloubiCompta 3000. Tout l'argent du jeu passe par ici : ventes de gloubis, fusées, salaires, amendes…",
    touches: [
      ["E devant un écran", "ouvrir GloubiCompta"],
      ["Échap", "fermer le logiciel"],
      ["E au guichet", "répondre au banquier (quand il est là)"],
      ["E au kiosque", "embaucher Gisèle Bilan, l'expert-comptable"],
    ],
    questions: [
      {
        q: "Comment on s'en sert ?",
        r: "Approche-toi d'un des trois écrans et appuie sur E. Le tableau de bord donne la trésorerie et le résultat. Pour saisir, passe par la saisie assistée : facture de vente ou d'achat (avec TVA), encaissement, paiement. Une écriture validée ne se modifie plus : on l'extourne. Les autres plugins écrivent tout seuls dedans.",
      },
      {
        q: "Qu'est-ce que je dois faire en priorité ?",
        r: "Verser les salaires (assistant « Versement de salaire ») sinon tout le monde fait grève, déclarer et payer la TVA, et ne pas laisser la banque (compte 512) à découvert. Le contrôleur fiscal passe de temps en temps : ce qu'il trouve de travers, il le transforme en amende.",
      },
      {
        q: "Le banquier ?",
        r: "Si le compte 512 est à découvert, un monsieur en haut-de-forme arrive au guichet, à droite des bureaux. E pour lui répondre : il propose un prêt, remboursé par échéances toutes les 5 minutes. Refuse deux fois, ou laisse passer des échéances impayées, et il saisit les ordinateurs pendant 4 minutes.",
      },
      {
        q: "Le contrôleur fiscal ?",
        r: "Il traverse la Place jusqu'ici, épluche les comptes et colle des amendes passées en compta. Surtout, ne le touche pas : c'est de la corruption, amende en plus. Une manif du syndicat lui bloque le passage.",
      },
      {
        q: "On peut se faire aider ?",
        r: "Oui : le cabinet de Gisèle Bilan, au kiosque à gauche. Quand la banque a assez d'argent, E pour l'embaucher. Elle liquide la TVA, apure le compte d'attente, paie les amendes et clôture, contre des honoraires. Deux factures impayées et elle démissionne.",
      },
      {
        q: "Et les gloubis vendus ?",
        r: "La marmite (touche I, onglet Marché) vend à la compta : la vente arrive en banque, TVA comprise. Le cours bouge : plus il est bas, plus chaque gloubi rapporte.",
      },
    ],
  },
  {
    cle: "syndicat",
    nom: "Josiane Lutte",
    role: "Déléguée syndicale",
    requiert: "salarie",
    x: -13,
    y: 0,
    z: 1,
    regarde: { x: 0, z: 0 },
    allure: { corps: "#c62828", chapeau: "beret", couleur: "#222222" },
    salut: "Camarade ! Ici on veille à ce que chaque joueur touche son salaire. Pas de paie, pas de travail.",
    touches: [
      ["G", "faire grève, ou reprendre le travail"],
      ["E à la table", "négocier quand il y a une manif"],
    ],
    questions: [
      {
        q: "Comment marche la paie ?",
        r: "Tant que tu es connecté, tu es salarié : toutes les 5 minutes, ta paie est passée en compta. Ensuite, quelqu'un doit la verser dans GloubiCompta (assistant « Versement de salaire »). Ton bulletin s'affiche en haut à droite.",
      },
      {
        q: "Et si on ne me paie pas ?",
        r: "Dès qu'une paie reste impayée, tu te mets en grève tout seul : tu ne gagnes plus rien et tu traînes des pieds, jusqu'à ce qu'on te paie. La touche G te met en grève quand tu veux (et t'en sort, sauf grève pour impayés).",
      },
      {
        q: "C'est quoi la manif ?",
        r: "Dès que deux joueurs sont en grève, un cortège à pancartes tourne autour de la table des négociations, juste ici, et bloque le contrôleur fiscal. Un joueur qui n'est pas en grève peut négocier à la table avec E : accorder la prime (payée par la banque, trêve de 10 minutes) ou refuser (le mouvement se durcit, prime +50 %).",
      },
    ],
  },
  {
    cle: "standard",
    nom: "Mlle Odette",
    role: "Opératrice des PTT",
    requiert: "switchboardJack",
    x: 8.5,
    y: 0,
    z: -9.5,
    regarde: { x: 0, z: 0 },
    allure: { corps: "#2f4f4f", chapeau: "chignon", couleur: "#6b4a2b" },
    salut: "Allô, ici le standard ! Les abonnés appellent, et il faut les brancher sur le bon poste. À la main, comme en 1950.",
    touches: [
      ["Clic gauche", "sortir un cordon d'un jack qui sonne, puis le brancher"],
      ["Clic droit", "rendre le cordon"],
    ],
    questions: [
      {
        q: "Comment on branche un appel ?",
        r: "Approche-toi de la baie. Quand un jack de la rangée du haut sonne (sa lampe clignote en rouge), clique dessus pour sortir un cordon, puis clique le jack du poste demandé, rangée du bas. Le carnet à gauche de l'écran dit qui demande quoi.",
      },
      {
        q: "Ça rapporte ?",
        r: "Chaque appel bien branché est facturé à l'abonné et passé en compta (il paie par chèque… ou jamais). Un appel perdu coûte une ligne aux PTT. Ton score d'opératrice s'affiche en haut à droite.",
      },
    ],
  },
  {
    cle: "santiag",
    nom: "Cowboy Gégé",
    role: "Chef de piste de la Santiag Air Race",
    requiert: "santiagMonte",
    x: 16,
    y: 0,
    z: -2.5,
    regarde: { x: 16, z: 8 },
    allure: { corps: "#8b5a2b", chapeau: "haut-de-forme", couleur: "#5a3115" },
    salut: "Yee-haw ! Tu vois le tremplin là-bas ? On y enfourche une santiag volante et on file entre les portes gonflables au-dessus de l'archipel.",
    touches: [
      ["E près du tremplin", "monter sur la santiag (et en descendre)"],
      ["ZQSD", "se diriger"],
      ["Espace", "grimper (relâché : on plane)"],
      ["Maj", "boost"],
    ],
    questions: [
      {
        q: "Comment se passe une course ?",
        r: "Monte avec E près du tremplin. Passe les portes dans l'ordre : une flèche t'indique la suivante, avec sa distance et son altitude. Le chrono tourne jusqu'à la dernière porte, la ligne d'arrivée, tout près du tremplin. Ton record est gardé.",
      },
      {
        q: "Je suis tombé !",
        r: "Pas de panique : E te fait descendre de la santiag, et si tu tombes de l'archipel, Espace ouvre le parachute. Remonte par le Rayon du phare sur l'Île Sauvage.",
      },
    ],
  },
  {
    cle: "idle",
    nom: "Touillette",
    role: "Gardienne de la marmite",
    x: -38,
    y: 0,
    z: 34.4,
    regarde: { x: -36.2, z: 36.2 },
    allure: { corps: "#7a2fd0", chapeau: "pointu", couleur: "#d79bff" },
    salut: "Bienvenue sur l'Île du Gloubi ! Cette marmite est commune à tous les joueurs : plus on touille, plus elle produit.",
    touches: [
      ["I", "ouvrir la marmite (de n'importe où)"],
      ["E (tenu) près de la marmite", "touiller"],
      ["Maj + clic", "acheter 10 machines d'un coup"],
      ["Échap", "fermer la fenêtre"],
    ],
    questions: [
      {
        q: "Comment on gagne des gloubis ?",
        r: "Approche-toi de la marmite au centre de l'île et tiens E (ou clique la marmite dans la fenêtre I) : chaque coup de cuillère rapporte. Ensuite, achète des machines (onglet Machines) qui produisent toutes seules, même quand tu n'es pas là. Elles apparaissent autour de la marmite.",
      },
      {
        q: "À quoi servent les gloubis ?",
        r: "À acheter des machines et des améliorations, et surtout à les vendre : onglet Marché, la compta les achète au cours du jour. La vente arrive en banque dans GloubiCompta (TVA comprise).",
      },
      {
        q: "C'est quoi le cours du gloubi ?",
        r: "Le nombre de gloubis qu'il faut pour faire 1 € HT. Il bouge tout le temps (la courbe est dans l'onglet Marché). Plus le cours est BAS, plus chaque gloubi rapporte : vends quand il descend.",
      },
      {
        q: "Et la Grande Vidange ?",
        r: "Onglet Vidange : on vide la marmite et on repart de zéro, mais chaque vidange donne de l'essence, un bonus de production pour toujours. Il faut que la majorité des joueurs connectés votent pour.",
      },
    ],
  },
  {
    cle: "fusee",
    nom: "Commandante Orbite",
    role: "Directrice du Centre spatial gloubique",
    requiert: "centreSpatial",
    x: 41,
    y: 0,
    z: 36.8,
    regarde: { x: 37.2, z: 37.2 },
    allure: { corps: "#eeeeee", chapeau: "casque", couleur: "#2a6fdb" },
    salut: "Bienvenue au Centre spatial ! Ici on conçoit de vraies fusées, simulées pour de vrai : gravité, atmosphère, carburant. Le pupitre de contrôle est sur ta gauche en arrivant.",
    touches: [
      ["E au pupitre", "ouvrir le centre de contrôle"],
      ["V (pendant un vol)", "la caméra suit la fusée, encore V pour revenir"],
      ["Échap", "fermer la fenêtre"],
    ],
    questions: [
      {
        q: "Comment on lance une fusée ?",
        r: "E au pupitre. Onglet Conception : pars d'un modèle (Gloubi 9, Ariane Gloubi…) ou compose-la étage par étage (moteurs, ergols, diamètre), ajoute la charge utile et le plan de vol. Le bilan (Δv, poussée/poids, prix) se met à jour en direct. Puis choisis un contrat ou un vol d'essai et appuie sur LANCER.",
      },
      {
        q: "C'est quoi les contrats ?",
        r: "Des clients veulent mettre un satellite (une masse, une altitude) en orbite contre une prime. Contrat honoré : la prime arrive en banque. Raté : une pénalité de 10 %.",
      },
      {
        q: "Ça coûte combien ?",
        r: "Cher ! Le lanceur est acheté au lancement et passé en compta. Attention au découvert : il fait venir le banquier. Une fusée payée reste payée si tu interromps le compte à rebours, mais la modifier avant de la lancer l'envoie à la casse.",
      },
      {
        q: "Ma fusée a explosé…",
        r: "Ça arrive : Max-Q trop fort, accélération trop grande, poussée insuffisante (elle reste clouée au sol) ou panne moteur aléatoire. Le journal de bord dit ce qui s'est passé. Réduis la limite en g, ajoute de la poussée ou change la bascule.",
      },
    ],
  },
  {
    cle: "tour",
    nom: "Papy Vertige",
    role: "Gardien de la Tour",
    x: 4.5,
    y: 0,
    z: 47,
    regarde: { x: 0, z: 44 },
    allure: { corps: "#ffd166", chapeau: "beret", couleur: "#7a5534" },
    salut: "Tu veux monter là-haut ? 46 marches en colimaçon, sans rampe. Moi, j'ai le vertige rien qu'à regarder.",
    touches: [["Espace", "sauter d'une marche à l'autre"]],
    questions: [
      {
        q: "Qu'est-ce qu'il y a en haut ?",
        r: "Une couronne : atteindre le sommet est un exploit annoncé à tout le monde. Ensuite, le plongeoir te renvoie sur la Place d'un grand saut.",
      },
      {
        q: "Le pont s'écroule !",
        r: "Les planches tombent quand on marche dessus : traverse vite, sans t'arrêter. Elles reviennent un peu plus tard. Si tu tombes, Espace pour ouvrir le parachute.",
      },
    ],
  },
  {
    cle: "champignons",
    nom: "Morille",
    role: "Cueilleuse de l'Île aux Champignons",
    x: 49,
    y: -1,
    z: -5,
    regarde: { x: 46, z: 0 },
    allure: { corps: "#ef476f", chapeau: "pointu", couleur: "#fff1f1" },
    salut: "Saute sur un champignon pour voir ! Ils rebondissent, et le dernier mène jusqu'à l'Île Céleste, tout là-haut.",
    touches: [["Espace", "sauter sur le premier champignon"]],
    questions: [
      {
        q: "Comment on monte à l'Île Céleste ?",
        r: "Chaque champignon te propulse vers le suivant : saute sur le premier, puis dirige-toi vers le prochain chapeau pendant le vol. Il y en a six. Arriver sur l'Île Céleste est un exploit annoncé à tous.",
      },
      {
        q: "Les pierres bougent…",
        r: "Les pierres flottantes qui mènent ici ondulent : attends qu'elles soient alignées avant de sauter.",
      },
    ],
  },
  {
    cle: "fosse",
    nom: "Bouboule",
    role: "Maître-nageur de la Fosse à Balles",
    x: 4,
    y: 0,
    z: -46,
    regarde: { x: 0, z: -44 },
    allure: { corps: "#06d6a0", chapeau: "casquette", couleur: "#ef476f" },
    salut: "Plouf ! Une piscine de balles géante. On y entre facilement… c'est pour en sortir que ça se complique.",
    touches: [["Espace", "sauter"]],
    questions: [
      {
        q: "Comment on sort de la fosse ?",
        r: "La seule sortie est un petit champignon rebondissant, dans la fosse elle-même : trouve-le et saute dessus, il te propulse dehors.",
      },
    ],
  },
  {
    cle: "flipper",
    nom: "Tilt",
    role: "Arbitre du Flipper Géant",
    x: -47,
    y: 0,
    z: 4.5,
    regarde: { x: -44, z: 0 },
    allure: { corps: "#b388ff", chapeau: "casquette", couleur: "#222222" },
    salut: "Bienvenue au Flipper ! Ici, c'est toi la bille.",
    touches: [["Espace", "sauter par-dessus un bras"]],
    questions: [
      {
        q: "Comment on traverse le pont ?",
        r: "Des bras tournants balayent le pont : attends qu'ils passent, ou saute par-dessus au bon moment. Un bras qui te touche t'envoie dans le vide.",
      },
      {
        q: "Et sur l'île ?",
        r: "Des bumpers et une toupie qui t'envoient valser. Il n'y a rien à gagner, à part le plaisir d'éjecter tes amis.",
      },
    ],
  },
  {
    cle: "celeste",
    nom: "Nimbus",
    role: "Gardien de l'Île Céleste",
    requiert: "progression",
    x: 33.5,
    y: 28,
    z: -26,
    regarde: { x: 31, z: -31 },
    allure: { corps: "#8be9ff", chapeau: "pointu", couleur: "#ffffff" },
    salut: "Tu es monté jusqu'ici ? Bravo, c'est un exploit ! Cette île garde le bouton du prestige.",
    touches: [["O", "voir les objectifs communs"]],
    questions: [
      {
        q: "Quel bouton ?",
        r: "Quand tous les objectifs communs sont remplis (touche O), un rayon descend du ciel ici et un bouton sort. L'appuyer relance la partie pour tout le monde avec un niveau de prestige de plus : tout devient plus dur.",
      },
      {
        q: "Comment je redescends ?",
        r: "Saute ! Espace pendant la chute ouvre le parachute. Tu peux viser la Place ou tomber jusqu'à l'Île Sauvage.",
      },
    ],
  },
  {
    cle: "phare",
    nom: "Loïc",
    role: "Vieux gardien du phare",
    x: PHARE.x,
    z: PHARE.z,
    regarde: PHARE.regarde,
    allure: { corps: "#1f3a5f", chapeau: "casquette", couleur: "#f4f1ea" },
    salut: "Ohé, naufragé ! Tu es sur l'Île Sauvage, 150 m sous l'archipel. Ce rayon bleu, là, te ramène en haut.",
    touches: [
      ["Rester 3 s dans le Rayon", "remonter sur la Place (avec ton sac)"],
      ["Clic gauche", "tirer (clic droit : viser par-dessus l'épaule)"],
      ["1, 2, 3…", "changer d'arme"],
    ],
    questions: [
      {
        q: "Qu'est-ce qu'il y a sur l'île ?",
        r: "Un village, une ferme, un camp dans les crêtes, un port, ce phare et des cabanes isolées. Fouille les maisons : armes, soins et munitions se ramassent en passant dessus. Et ne va pas te baigner, on s'y noie.",
      },
      {
        q: "On se bat ici ?",
        r: "Oui : l'archipel est une zone sûre, mais pas l'Île Sauvage. Clic gauche pour tirer, clic droit pour viser, 1, 2, 3 pour changer d'arme. Une grosse chute fait mal aussi (le parachute l'évite). À 0 pv, ton sac tombe par terre et tu reviens sur la Place les mains vides.",
      },
      {
        q: "Et le boss ?",
        r: "Le Maestro Baguette joue à l'Opéra, au sud du centre de l'île. Un guide t'attend devant l'entrée.",
      },
    ],
  },
  {
    cle: "bestioles",
    nom: "Mireille Fougère",
    role: "Naturaliste, spécialiste des bestioles",
    requiert: "bestiole",
    x: 10,
    z: -12,
    regarde: { x: 0, z: 0 },
    allure: { corps: "#4e7a3a", chapeau: "beret", couleur: "#e0b04a" },
    salut: "Chut… tu les entends ? L'île est pleine de bestioles : huit espèces, au moins. Aide-moi à toutes les recenser !",
    touches: [
      ["C", "lancer une bulle sur la bestiole la plus proche"],
      ["B", "ouvrir ton bestiaire (et choisir qui t'accompagne)"],
      ["F", "utiliser le pouvoir de ta bestiole"],
    ],
    questions: [
      {
        q: "Comment on les attrape ?",
        r: "Approche-toi et appuie sur C. Une bestiole qui te voit venir détale, et en fuite elle s'échappe souvent de la bulle. Mais elle s'essouffle vite : quand elle halète (😮‍💨), ou si elle dort (💤), c'est gagné à coup sûr. À plusieurs, on la rabat plus facilement.",
      },
      {
        q: "Où vivent-elles ?",
        r: "Bondouille dans les prairies, Pelotin sous les arbres, Flaquette sur les plages, Galetou dans la montagne au nord-est, Clignotte autour des villages et des cabanes, Zéphyrin tout en haut des sommets. La Lucioline ne sort que la nuit. Et le Ronflaon… on l'entend ronfler de loin.",
      },
      {
        q: "Et le Ronflaon ?",
        r: "Il dort tout le temps et ne fuit jamais, mais il est bien trop lourd pour une seule personne : seul, une bulle sur dix le prend. Venez à deux, à moins de 6 m de lui, et il est à vous.",
      },
      {
        q: "À quoi servent-elles ?",
        r: "Chacune a un pouvoir. Ouvre ton bestiaire (B) et prends-en une avec toi : elle flotte dans sa bulle près de ta tête, et F déclenche son pouvoir. Bond, soin, vague, carapace, téléportation, rafale, et la Berceuse du Ronflaon qui endort toutes les bestioles autour.",
      },
      {
        q: "Et si on relance la partie ?",
        r: "Au prestige, tout repart de zéro, les bestiaires aussi. Les bestioles, elles, ne bougent pas de l'île.",
      },
    ],
  },
  {
    cle: "opera",
    nom: "Madame Loge",
    role: "Ouvreuse de l'Opéra",
    requiert: "pupitre",
    x: -9,
    z: -83,
    regarde: { x: 0, z: -80 },
    allure: { corps: "#a3172f", chapeau: "chignon", couleur: "#ffcc4d" },
    salut: "Ce soir à l'Opéra : le Maestro Baguette, un chef d'orchestre de 9 m qui dirige avec une baguette de pain. Venez nombreux, il en faut du monde.",
    touches: [
      ["E (tenu 12 s) au pupitre", "lancer la représentation"],
      ["Clic gauche", "tirer"],
    ],
    questions: [
      {
        q: "Comment on affronte le boss ?",
        r: "Entrez tous dans le hall. Quelqu'un se place au pupitre et maintient E pendant 12 s : les portes se ferment sur tous ceux qui sont dans le hall, et vous voilà dans la salle avec lui. Plus vous êtes nombreux, plus il est fort (mais vous aussi). Des munitions et des soins vous attendent dans le hall.",
      },
      {
        q: "Et si je meurs ?",
        r: "Tu deviens un fantôme dans les gradins : chaque fantôme donne +15 % de dégâts aux vivants. Les miettes magiques lâchées par le boss ressuscitent un fantôme. L'anneau vert (sortie de secours) ramène au hall : reste dessus 2 s.",
      },
      {
        q: "Qu'est-ce qu'on gagne ?",
        r: "Un butin proportionnel à la puissance du boss, avec des objets uniques (la baguette, le violon, la cape…). Et un objectif commun de plus de rempli.",
      },
    ],
  },
];
