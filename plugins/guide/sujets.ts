/**
 * Le guide et tout ce qu'il sait. Partagé par server.ts (où il se tient, à quoi il ressemble) et
 * client.ts (la conversation, la recherche). Données et fonctions pures : testables sans serveur.
 *
 * Ton idée mérite d'être expliquée ? Ajoute un sujet à SUJETS : un titre, des mots-clés (ce que
 * les joueurs taperont pour la trouver), ses touches et ses réponses. `requiert` : un composant
 * défini par ton plugin ; s'il est éteint, le sujet disparaît du guide.
 */

export interface Sujet {
  cle: string;
  titre: string;
  emoji: string;
  /** Composant défini par le plugin qu'il présente : sans lui (plugin éteint), le sujet est caché. */
  requiert?: string;
  /** Mots que les joueurs pourraient taper pour trouver ce sujet (en plus du titre et des questions). */
  motsCles: string;
  /** Les touches : [touche, ce qu'elle fait]. */
  touches: Array<[string, string]>;
  questions: Array<{ q: string; r: string }>;
}

/** Le guide en personne : il se tient sur la Place, près de l'endroit où l'on apparaît. */
export const GUIDE = {
  nom: "Gloubinette",
  role: "Guide de Gloubi : elle sait tout sur tout",
  x: -5,
  y: 0,
  z: -5,
  regarde: { x: 0, z: 0 },
  allure: { corps: "#ff7ad9", chapeau: "#ffd166" },
  salut:
    "Bienvenue à Gloubi ! Ici, chacun ajoute ses idées en vrac, alors on s'y perd vite. Choisis un sujet, ou tape ta question : « comment on lance une fusée », « c'est quoi le cours du gloubi »…",
};

/** Distance (m) pour lui parler avec E. */
export const PORTEE = 2.6;

export const SUJETS: Sujet[] = [
  {
    cle: "bases",
    titre: "Les bases",
    emoji: "🎮",
    motsCles: "touche touches clavier bouger deplacer sauter camera zoom chat parler commencer debut aide controle souris pseudo nom renommer plein ecran fullscreen agrandir",
    touches: [
      ["ZQSD / flèches", "se déplacer"],
      ["Espace", "sauter (et ouvrir le parachute en tombant)"],
      ["Molette", "zoomer la caméra"],
      ["Entrée", "écrire dans le chat"],
      ["E", "utiliser ce qui est devant toi (écran, pupitre, tremplin…)"],
      ["I", "ouvrir la marmite à gloubis, de n'importe où"],
      ["O", "voir les objectifs communs"],
      ["G", "faire grève (ou reprendre le travail)"],
      ["N", "changer de pseudo"],
      ["L", "plein écran (Échap pour en sortir)"],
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
        q: "On a des objectifs ?",
        r: "Oui, communs à tout le monde : touche O. Vaincre le Maestro, produire des gloubis, lancer des fusées… À 100 %, un bouton apparaît sur l'Île Céleste et relance la partie en plus dur (prestige).",
      },
      {
        q: "Comment changer de pseudo ?",
        r: "Touche N (ou clic sur ton nom, en haut à gauche). Tout le monde voit le nouveau tout de suite, et ton navigateur le retient. Il doit être libre : pas celui d'un joueur présent. Ton bestiaire te suit ; ce que la compta te doit reste sous l'ancien nom.",
      },
      {
        q: "Comment jouer en plein écran ?",
        r: "Touche L, ou le petit bouton à côté de ton pseudo en haut à gauche, comme sur une vidéo. Échap (ou L) pour en sortir. Sur iPhone, Safari ne le permet pas pour un jeu ; sur iPad, ça marche.",
      },
      {
        q: "Un bandeau rouge s'affiche…",
        r: "C'est un plugin qui a planté : il s'éteint et le bandeau dit lequel et pourquoi. Le reste du jeu continue. Préviens la personne qui l'a ajouté !",
      },
    ],
  },
  {
    cle: "gloubis",
    titre: "La marmite à gloubis",
    emoji: "🫕",
    motsCles: "gloubi gloubis marmite clicker idle touiller cliquer machine machines amelioration cours marche vendre vente vidange prestige essence",
    touches: [
      ["I", "ouvrir la marmite (de n'importe où)"],
      ["E (tenu) près de la marmite", "touiller"],
      ["Maj + clic", "acheter 10 machines d'un coup"],
      ["Échap", "fermer la fenêtre"],
    ],
    questions: [
      {
        q: "Comment on gagne des gloubis ?",
        r: "Va sur l'Île du Gloubi (au nord-ouest de la Place, par la passerelle), approche-toi de la marmite au centre et tiens E (ou clique la marmite dans la fenêtre I) : chaque coup de cuillère rapporte. Ensuite, achète des machines (onglet Machines) qui produisent toutes seules. Elles apparaissent autour de la marmite. La marmite est commune à tous les joueurs.",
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
    cle: "compta",
    titre: "La compta",
    emoji: "📒",
    requiert: "ordinateur",
    motsCles: "compta comptabilite gloubicompta ecran ordinateur logiciel ecriture saisie facture tva banque argent 512 tresorerie bilan cloture",
    touches: [
      ["E devant un écran", "ouvrir GloubiCompta"],
      ["Échap", "fermer le logiciel"],
      ["E au guichet", "répondre au banquier (quand il est là)"],
      ["E au kiosque", "embaucher Gisèle Bilan, l'expert-comptable"],
    ],
    questions: [
      {
        q: "Comment on s'en sert ?",
        r: "Le service compta est au fond de la Place : trois bureaux avec des écrans. Approche-toi d'un écran et appuie sur E. Le tableau de bord donne la trésorerie et le résultat. Pour saisir, passe par la saisie assistée : facture de vente ou d'achat (avec TVA), encaissement, paiement. Une écriture validée ne se modifie plus : on l'extourne. Les autres plugins (marmite, fusée, salaires…) écrivent tout seuls dedans.",
      },
      {
        q: "Qu'est-ce que je dois faire en priorité ?",
        r: "Verser les salaires (assistant « Versement de salaire ») sinon tout le monde fait grève, déclarer et payer la TVA, et ne pas laisser la banque (compte 512) à découvert. Le contrôleur fiscal passe de temps en temps : ce qu'il trouve de travers, il le transforme en amende.",
      },
      {
        q: "On peut se faire aider ?",
        r: "Oui : le cabinet de Gisèle Bilan, au kiosque à gauche des bureaux. Quand la banque a assez d'argent, E pour l'embaucher. Elle liquide la TVA, apure le compte d'attente, paie les amendes et clôture, contre des honoraires. Deux factures impayées et elle démissionne.",
      },
    ],
  },
  {
    cle: "banquier",
    titre: "Le banquier et le fisc",
    emoji: "🎩",
    requiert: "ordinateur",
    motsCles: "banquier banque pret emprunt decouvert dette echeance saisie controleur fiscal fisc impots amende inspecteur corruption",
    touches: [["E au guichet", "répondre au banquier"]],
    questions: [
      {
        q: "Le banquier ?",
        r: "Si le compte 512 (la banque) est à découvert, un monsieur en haut-de-forme arrive au guichet, à droite du service compta. E pour lui répondre : il propose un prêt, remboursé par échéances toutes les 5 minutes. Refuse deux fois, ou laisse passer des échéances impayées, et il saisit les ordinateurs de la compta pendant 4 minutes.",
      },
      {
        q: "Le contrôleur fiscal ?",
        r: "De temps en temps, il traverse la Place jusqu'au service compta, épluche les comptes et colle des amendes passées en compta. Surtout, ne le touche pas : c'est de la corruption, amende en plus. Une manif du syndicat lui bloque le passage.",
      },
    ],
  },
  {
    cle: "salaires",
    titre: "Salaires, grève et syndicat",
    emoji: "✊",
    requiert: "salarie",
    motsCles: "salaire salaires paie paye payer bulletin greve syndicat manif manifestation negocier prime delegue argent solidarite activite partielle chomage",
    touches: [
      ["G", "faire grève, ou reprendre le travail"],
      ["E à la table", "négocier quand il y a une manif"],
      ["P à côté d'un gréviste", "le payer en gloubis de la marmite"],
    ],
    questions: [
      {
        q: "Je suis payé ?",
        r: "Oui ! Tant que tu es connecté, tu es salarié : toutes les 5 minutes, ta paie est passée en compta. Ensuite, quelqu'un doit la verser dans GloubiCompta (assistant « Versement de salaire »). Ton bulletin s'affiche en haut à droite.",
      },
      {
        q: "Et si on ne me paie pas ?",
        r: "Dès qu'une paie reste impayée, tu te mets en grève tout seul : tu ne gagnes plus rien et tu traînes des pieds, jusqu'à ce qu'on te paie. La touche G te met en grève quand tu veux (et t'en sort, sauf grève pour impayés).",
      },
      {
        q: "Plus d'argent, je reste coincé en grève ?",
        r: "Non. Si la banque n'a pas de quoi te payer, l'État te verse l'activité partielle : une part de ce qu'on te doit toutes les 30 secondes, jusqu'à ce que tu reprennes. Plus rapide : un camarade vient à côté de toi et appuie sur P, la marmite commune de Gloubi Idle te paie en gloubis.",
      },
      {
        q: "C'est quoi la manif ?",
        r: "Dès que deux joueurs sont en grève, un cortège à pancartes tourne autour de la table des négociations, à gauche de la Place, et bloque le contrôleur fiscal. Un joueur qui n'est pas en grève peut négocier à la table avec E : accorder la prime (payée par la banque, trêve de 10 minutes) ou refuser (le mouvement se durcit, prime +50 %).",
      },
    ],
  },
  {
    cle: "fusee",
    titre: "La fusée",
    emoji: "🚀",
    requiert: "centreSpatial",
    motsCles: "fusee fusees espace spatial satellite orbite lancer lancement decoller pupitre contrat moteur etage explose",
    touches: [
      ["E au pupitre", "ouvrir le centre de contrôle"],
      ["V (pendant un vol)", "la caméra suit la fusée, encore V pour revenir"],
      ["Échap", "fermer la fenêtre"],
    ],
    questions: [
      {
        q: "Comment on lance une fusée ?",
        r: "Le Centre spatial est au nord-est de la Place, par la passerelle. Le pupitre est sur la gauche en arrivant : E. Onglet Conception : pars d'un modèle (Gloubi 9, Ariane Gloubi…) ou compose-la étage par étage (moteurs, ergols, diamètre), ajoute la charge utile et le plan de vol. Le bilan (Δv, poussée/poids, prix) se met à jour en direct. Puis choisis un contrat ou un vol d'essai et appuie sur LANCER.",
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
    cle: "standard",
    titre: "Le standard téléphonique",
    emoji: "☎️",
    requiert: "switchboardJack",
    motsCles: "standard telephone telephonique appel appels jack cordon brancher ptt operatrice abonne ligne",
    touches: [
      ["Clic gauche", "sortir un cordon d'un jack qui sonne, puis le brancher"],
      ["Clic droit", "rendre le cordon"],
    ],
    questions: [
      {
        q: "Comment on branche un appel ?",
        r: "Le standard est sur la Place, côté sud. Approche-toi de la baie. Quand un jack de la rangée du haut sonne (sa lampe clignote en rouge), clique dessus pour sortir un cordon, puis clique le jack du poste demandé, rangée du bas. Le carnet à droite de l'écran dit qui demande quoi.",
      },
      {
        q: "Ça rapporte ?",
        r: "Chaque appel bien branché est facturé à l'abonné et passé en compta (il paie par chèque… ou jamais). Un appel perdu coûte une ligne aux PTT. Ton score d'opérateur s'affiche en haut à droite.",
      },
    ],
  },
  {
    cle: "santiag",
    titre: "La Santiag Air Race",
    emoji: "🤠",
    requiert: "santiagMonte",
    motsCles: "santiag santiags botte course voler vol tremplin portes chrono record air race",
    touches: [
      ["E près du tremplin", "monter sur la santiag (et en descendre)"],
      ["ZQSD", "se diriger"],
      ["Espace", "grimper (relâché : on plane)"],
      ["Maj", "boost"],
    ],
    questions: [
      {
        q: "Comment se passe une course ?",
        r: "Le tremplin est au bord est de la Place. Monte avec E à côté. Passe les portes gonflables dans l'ordre : une flèche t'indique la suivante, avec sa distance et son altitude. Le chrono tourne jusqu'à la dernière porte, la ligne d'arrivée, tout près du tremplin. Ton record est gardé.",
      },
    ],
  },
  {
    cle: "archipel",
    titre: "Les îles de l'archipel",
    emoji: "🏝️",
    motsCles: "ile iles archipel tour vertige marches couronne champignon champignons rebond celeste fosse balles flipper bumper bras plongeoir pierres exploit",
    touches: [["Espace", "sauter"]],
    questions: [
      {
        q: "La Tour du Vertige ?",
        r: "Au nord. Un pont de planches qui tombent quand on marche dessus (traverse vite, elles reviennent), puis 46 marches en colimaçon. Au sommet, une couronne : c'est un exploit annoncé à tous. Le plongeoir te renvoie sur la Place.",
      },
      {
        q: "Comment on monte à l'Île Céleste ?",
        r: "Par l'Île aux Champignons, à l'est (les pierres flottantes qui y mènent ondulent : attends qu'elles s'alignent). Chaque champignon te propulse vers le suivant : saute sur le premier, puis dirige-toi vers le prochain chapeau pendant le vol. Il y en a six jusqu'à l'Île Céleste, un exploit annoncé à tous.",
      },
      {
        q: "Comment on sort de la Fosse à Balles ?",
        r: "La Fosse est au sud. La seule sortie est un petit champignon rebondissant, dans la fosse elle-même : trouve-le et saute dessus, il te propulse dehors.",
      },
      {
        q: "Le Flipper Géant ?",
        r: "À l'ouest. Des bras tournants balayent le pont : attends qu'ils passent ou saute par-dessus. Sur l'île, des bumpers et une toupie t'envoient valser. Il n'y a rien à gagner, à part le plaisir d'éjecter tes amis.",
      },
      {
        q: "C'est quoi le bouton de l'Île Céleste ?",
        r: "Quand tous les objectifs communs sont remplis (touche O), un rayon descend du ciel sur l'Île Céleste et un bouton sort. L'appuyer relance la partie pour tout le monde avec un niveau de prestige de plus : tout devient plus dur.",
      },
    ],
  },
  {
    cle: "sauvage",
    titre: "L'Île Sauvage et le combat",
    emoji: "🗡️",
    motsCles: "ile sauvage combat arme armes tirer pistolet viser vie pv mort mourir sac equipement garder quitter parachute phare rayon remonter fouiller cabane village butin munitions soin",
    touches: [
      ["Espace en tombant", "ouvrir le parachute (encore : couper les sangles)"],
      ["Clic gauche", "tirer (clic droit : viser par-dessus l'épaule)"],
      ["1, 2, 3…", "changer d'arme"],
      ["Rester 3 s dans le Rayon", "remonter sur la Place (avec ton sac)"],
    ],
    questions: [
      {
        q: "Comment je remonte ?",
        r: "Trouve le phare, sur la côte, et reste 3 secondes dans le Rayon bleu à son pied : il te ramène sur la Place avec ton sac.",
      },
      {
        q: "Qu'est-ce qu'il y a sur l'île ?",
        r: "Un village, une ferme, un camp dans les crêtes, un port, un phare, l'Opéra du boss et des cabanes isolées. Fouille les maisons : armes, soins et munitions se ramassent en passant dessus. Et ne va pas te baigner, on s'y noie.",
      },
      {
        q: "Comment on se bat ?",
        r: "L'archipel est une zone sûre, mais pas l'Île Sauvage. Clic gauche pour tirer, clic droit pour viser, 1, 2, 3 pour changer d'arme. Une grosse chute fait mal aussi (le parachute l'évite). À 0 pv, ton sac tombe par terre et tu reviens sur la Place les mains vides. Tant que tu ne meurs pas, ton sac te suit : tu le retrouves en revenant jouer, même sur une autre machine si tu es connecté.",
      },
    ],
  },
  {
    cle: "boss",
    titre: "Le boss : le Maestro",
    emoji: "🎼",
    requiert: "pupitre",
    motsCles: "boss maestro baguette opera chef orchestre fantome gradins miettes butin pupitre salle",
    touches: [
      ["E (tenu 12 s) au pupitre", "lancer la représentation"],
      ["Clic gauche", "tirer"],
    ],
    questions: [
      {
        q: "Comment on affronte le boss ?",
        r: "Le Maestro Baguette joue à l'Opéra, sur l'Île Sauvage, au sud du centre. Entrez tous dans le hall. Quelqu'un se place au pupitre et maintient E pendant 12 s : les portes se ferment sur tous ceux qui sont dans le hall, et vous voilà dans la salle avec lui. Plus vous êtes nombreux, plus il est fort (mais vous aussi). Des munitions et des soins vous attendent dans le hall.",
      },
      {
        q: "Et si je meurs pendant le boss ?",
        r: "Tu deviens un fantôme dans les gradins : chaque fantôme donne +15 % de dégâts aux vivants. Les miettes magiques lâchées par le boss ressuscitent un fantôme. L'anneau vert (sortie de secours) ramène au hall : reste dessus 2 s.",
      },
      {
        q: "Qu'est-ce qu'on gagne ?",
        r: "Un butin proportionnel à la puissance du boss, avec des objets uniques (la baguette, le violon, la cape…). Et un objectif commun de plus de rempli.",
      },
    ],
  },
  {
    cle: "bestioles",
    titre: "Les bestioles à capturer",
    emoji: "🫧",
    requiert: "bestiole",
    motsCles: "roue changer bestiole bestioles creature creatures capturer capture bulle viser visee lancer bestiaire compagnon pouvoir animal animaux collection bondouille pelotin flaquette galetou clignotte lucioline zephyrin ronflaon canigun caminigun chien limacon colimacon limace escargot mur parpaing muret bastion construire batir equipe trois enclos reserve echanger evolution evoluer lien etoiles famille meute passif",
    touches: [
      ["C", "maintenir pour viser une bestiole, relâcher pour lancer la bulle"],
      ["B", "ouvrir ton bestiaire (et choisir qui t'accompagne)"],
      ["B maintenu", "la roue des bestioles : vise-en une à la souris (ou 1 à 3), relâche pour l'appeler"],
      ["F", "utiliser le pouvoir de ta bestiole"],
      ["F maintenu", "Limaçon et Colimaçon : viser où bâtir le mur, relâcher pour le monter"],
      ["E", "à l'enclos du Village : composer ton équipe de trois"],
    ],
    questions: [
      {
        q: "Comment on capture une bestiole ?",
        r: "Sur l'Île Sauvage, maintiens C : la souris place le point où la bulle va tomber (l'arc se dessine, et la chance s'affiche si elle tombe sur une bestiole). Relâche pour lancer, clic droit ou Échap pour renoncer. Plus la bulle arrive près du cœur de la bestiole, plus c'est sûr ; et elle met un moment à arriver : si la bestiole court, vise devant elle. Touchée, la bulle l'enferme et se secoue une à trois fois avant de se sceller… ou d'éclater.",
      },
      {
        q: "Pourquoi elle s'échappe tout le temps ?",
        r: "En fuite, une bestiole s'échappe souvent de la bulle. Elle s'essouffle vite : quand elle halète (😮‍💨), elle ne bouge plus et se laisse prendre neuf fois sur dix. Encore mieux, ne te fais pas voir : une bestiole tranquille se prend trois fois sur quatre, et elle regarde devant elle, alors approche-la par derrière. Endormie (💤), une bulle en plein cœur la prend à coup sûr. Une bulle qui la frôle la fait détaler.",
      },
      {
        q: "Où vivent les bestioles ?",
        r: "Bondouille dans les prairies, Pelotin sous les arbres, Flaquette sur les plages, Galetou dans la montagne au nord-est, Clignotte autour des villages et des cabanes, Zéphyrin tout en haut des sommets, le Canigun au Camp des Crêtes, le Limaçon près des villages, des cabanes et des ruines. La Lucioline ne sort que la nuit. Et le Ronflaon… on l'entend ronfler de loin.",
      },
      {
        q: "Comment attraper le Canigun ?",
        r: "Il ne fuit pas : il garde le Camp des Crêtes. Approche-toi, il gronde, te charge et tire une courte rafale (pas de quoi te tuer d'un coup). Puis il s'assoit pour recharger en secouant la tête : c'est là qu'il faut lancer ta bulle, elle tient neuf fois sur dix. Encore mieux : endors-le avec la Berceuse du Ronflaon, ou sonne-le avec la Rafale d'un autre Canigun.",
      },
      {
        q: "Comment attraper le Limaçon ?",
        r: "La limace maçon ne fuit jamais, elle est bien trop lente. Dès qu'elle te voit, elle sort sa truelle et monte un muret entre vous deux, puis se tasse derrière : ta bulle s'écrase sur les parpaings. Deux façons de l'avoir : lance ta bulle pendant qu'elle maçonne (🧱, une grosse seconde, elle tient neuf fois sur dix), ou approche-la par derrière. Tu peux aussi faire le tour du muret, ou le casser.",
      },
      {
        q: "Comment construire un mur avec le Limaçon ?",
        r: "Avec le Limaçon pour compagnon, maintiens F : un mur fantôme se dessine où tu vises (vert : ça passe, rouge : impossible ici, avec la raison). Relâche F, le Limaçon file au chantier et le mur monte rang par rang en moins d'une seconde. C'est un vrai mur : il arrête les joueurs, les balles et les bulles. Il a 300 pv, se fissure puis s'écroule, et retombe de lui-même après 20 secondes (8 dans une zone sans combat). Deux ouvrages à la fois par joueur : le troisième fait tomber le plus vieux. On ne peut murer ni un joueur ni une bestiole. À ★★★, le mur est plus large, avec une meurtrière pour tirer au travers. Le Colimaçon, lui, bâtit un Bastion : trois pans en arc autour du point visé.",
      },
      {
        q: "Combien de bestioles je peux avoir sur moi ?",
        r: "Trois, celles de la roue (B maintenu). Toutes les autres restent à toi : elles se promènent dans l'enclos du Village, sur l'Île Sauvage. Va les voir et appuie sur E pour composer ton équipe. Si tu captures une bestiole avec une équipe pleine, elle part à l'enclos, et tu as quelques secondes pour maintenir B et lui céder une place sur-le-champ. Le bestiaire et les objectifs comptent toutes tes bestioles, où qu'elles soient.",
      },
      {
        q: "Comment attraper le Ronflaon ?",
        r: "Il dort tout le temps et ne fuit jamais, mais il est bien trop lourd pour une seule personne. Une bulle le retient 8 secondes : si quelqu'un d'autre lance la sienne dessus pendant ce temps, il se soulève, et vous repartez chacun avec un Ronflaon. Seul, la bulle n'a qu'une chance sur dix de tenir.",
      },
      {
        q: "À quoi servent les bestioles ?",
        r: "Chacune a un pouvoir et un passif. Maintiens B : la roue des bestioles s'ouvre, vise celle que tu veux à la souris (ou tape 1 à 3) et relâche, elle sort de sa bulle et te suit partout. F déclenche son pouvoir, et chacune a sa propre recharge : change de bestiole pour enchaîner les pouvoirs. Tant qu'elle t'accompagne, son passif joue tout seul (sauter plus haut, courir plus vite, ne plus se noyer…). Quatre familles : Élan (se déplacer : Bondouille, Clignotte, Zéphyrin), Ruse (capturer : Flaquette, Lucioline, Ronflaon), Garde (protéger : Galetou, Pelotin, Limaçon) et Croc (attaquer : Canigun).",
      },
      {
        q: "C'est quoi le lien, les étoiles, l'évolution ?",
        r: "Chaque espèce a un lien avec toi, gardé sur ton compte : +10 à chaque capture, +1 à chaque pouvoir. À ★★, son pouvoir recharge 20 % plus vite ; à ★★★, il est renforcé. Certaines bestioles évoluent à ★★★ : ouvre le bestiaire (B) et appuie sur « Faire évoluer ». Tout le monde voit la scène. Le Canigun devient Caminigun, et sa Rafale devient un Barrage de minigun qui suit ta visée. Le Limaçon devient Colimaçon, et son mur un Bastion.",
      },
      {
        q: "C'est quoi la meute ?",
        r: "Deux joueurs à moins de 15 m l'un de l'autre, dont les compagnons sont de familles différentes (un Croc et une Garde, par exemple), rechargent leurs pouvoirs 20 % plus vite. Variez vos bestioles !",
      },
      {
        q: "Les bestioles survivent au prestige ?",
        r: "Non : à la relance, tout repart de zéro, les bestiaires, les équipes, les liens et les évolutions aussi. Les bestioles, elles, restent sur l'île.",
      },
    ],
  },
];

// ------------------------------------------------------------------ la recherche

/** Minuscules, sans accents ni ponctuation. */
export const normaliser = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const VIDES = new Set(
  "le la les un une des du de d l a au aux et ou en on je tu il elle nous vous ils me te se ma mon ta ton sa son mes tes ses ce cet cette ces qui que quoi quel quelle comment pourquoi est sont c qu y ne pas plus pour par sur dans avec faire fait fais peut peux veux sais savoir marche marcher fonctionne quand ca ici".split(" "),
);

/** Les mots qui comptent, réduits à leur début (« fusées » et « fusée » se rejoignent). */
export function mots(s: string): string[] {
  return normaliser(s)
    .split(" ")
    .filter((m) => m.length > 1 && !VIDES.has(m))
    .map((m) => m.slice(0, 6));
}

export interface Trouve {
  sujet: Sujet;
  q: string;
  r: string;
  score: number;
}

/** Les meilleures réponses à une question tapée par un joueur, parmi les sujets donnés. */
export function chercher(question: string, sujets: Sujet[] = SUJETS, max = 3): Trouve[] {
  const cherche = new Set(mots(question));
  if (!cherche.size) return [];
  const compte = (texte: string) => mots(texte).reduce((n, m) => n + (cherche.has(m) ? 1 : 0), 0);
  const trouves: Trouve[] = [];
  for (const sujet of sujets) {
    const duSujet = new Set(mots(`${sujet.titre} ${sujet.motsCles}`));
    let communs = 0;
    for (const m of cherche) if (duSujet.has(m)) communs++;
    for (const { q, r } of sujet.questions) {
      const score = 3 * compte(q) + 2 * communs + Math.min(3, compte(r));
      if (score > 0) trouves.push({ sujet, q, r, score });
    }
  }
  return trouves.sort((a, b) => b.score - a.score).slice(0, max);
}
