/**
 * Le guide et tout ce qu'il sait. Partagé par server.ts (où il se tient, à quoi il ressemble) et
 * client.ts (la conversation, la recherche). Données et fonctions pures : testables sans serveur.
 *
 * LA RÈGLE : le guide dit ce que le jeu fait aujourd'hui. Toute évolution visible d'un joueur (une
 * fonctionnalité, une touche, une règle, un chiffre, une bestiole, un lieu) met ce fichier à jour
 * dans la même PR : la touche dans `touches`, la réponse corrigée ou une question en plus, et les
 * mots que les joueurs taperont dans `motsCles`. Ce qui disparaît du jeu disparaît d'ici.
 *
 * Un nouveau plugin ? Range-le dans le `plugins` d'un sujet existant, ou ajoute un sujet à SUJETS :
 * un titre, des mots-clés, ses touches et ses réponses. `requiert` : un composant défini par ton
 * plugin ; s'il est éteint, le sujet disparaît du guide. guide.test.ts refuse un plugin que
 * Gloubinette ne connaît pas (ou qui n'est pas listé SANS_GUIDE : rien à expliquer à un joueur).
 */

export interface Sujet {
  cle: string;
  titre: string;
  emoji: string;
  /** Les plugins (noms de dossiers) que ce sujet explique : guide.test.ts vérifie qu'aucun n'est oublié. */
  plugins: string[];
  /** Composant défini par le plugin qu'il présente : sans lui (plugin éteint), le sujet est caché. */
  requiert?: string;
  /** Mots que les joueurs pourraient taper pour trouver ce sujet (en plus du titre et des questions). */
  motsCles: string;
  /** Les touches : [touche, ce qu'elle fait]. */
  touches: Array<[string, string]>;
  questions: Array<{ q: string; r: string; alias?: string[] }>;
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
    cle: "gloubios", titre: "GloubiOS — Ton téléphone", emoji: "📱", plugins: ["gloubios"],
    motsCles: "Gloubinder amour rencontres smartphone portable appairage qr code scanner swipe match célibataire GlouP*rn abribus Vanessa Store GloubiFlan GloubiPif GloubiZik musique instruments piano trompette poule calcul réglages vibrations",
    touches: [
      ["U", "gérer le téléphone et le son de GloubiZik"],
      ["E", "agrandir le QR près de l’abribus 404"],
      ["Échap", "fermer le panneau sur le PC"],
      ["●", "accueil du téléphone"],
      ["◀", "retour"],
      ["■", "applis récentes"],
    ],
    questions: [{
      q: "C’est quoi GloubiOS ?",
      r: "Tu as déjà un téléphone ? Parfait, on va en mettre un deuxième dedans. Sur GloubiOS, tu peux trouver l’amour, jouer de la musique, surveiller un escargot et démouler un flan. Les ingénieurs travaillent encore sur l’utilité du projet.",
    }, {
      q: "Comment connecter mon téléphone ?",
      alias: ["U", "touche U", "appairage", "téléphone", "smartphone", "portable", "scanner le QR"],
      r: "Appuie sur U sur ton PC et laisse le panneau ouvert. Scanne ton QR privé avec l’appareil photo de ton téléphone, puis touche le lien proposé. Te voilà sur l’accueil de GloubiOS ! Rien à télécharger, rien à payer. Profite, c’est assez rare ici.",
    }, {
      q: "Je peux jouer sans smartphone ?",
      alias: ["sans téléphone"],
      r: "Oui ! Sur ton PC, appuie sur U et clique directement sur le QR. GloubiOS s’ouvre dans un nouvel onglet. Mets les deux fenêtres côte à côte et félicite-toi pour l’achat de ton deuxième écran.",
    }, {
      q: "Comment installer des applications ?",
      alias: ["Store", "Gloubi Store", "applis"],
      r: "Ouvre le Gloubi Store et touche Installer. L’icône apparaît sur l’accueil et reste dans ce navigateur. L’installation est fictive et gratuite. On a même supprimé les conditions générales que personne ne lisait.",
    }, {
      q: "Comment trouver l’amour avec Gloubinder ?",
      r: "Gloubinder, l’application de rencontres approuvée par absolument personne. Glisse à gauche pour passer ou à droite pour matcher. Choisis ta réponse et regarde le PC. Le portrait de ton rencard tourne autour de toi pendant six secondes. Toi seul reçois la chute. Les profils sont fictifs, les témoins bien réels.",
    }, {
      q: "Comment jouer de la musique avec GloubiZik ?",
      r: "Installe GloubiZik dans le Store, choisis un instrument et touche les notes. Clique dans le jeu sur le PC pour activer le son. Ta musique vient de ton personnage. Les voisins à moins de 40 m peuvent en profiter. Ils n’ont pas été consultés.",
    }, {
      q: "Quels instruments sont disponibles ?",
      alias: ["piano", "trompette", "poule"],
      r: "Le Gloubiano pour les classiques, la Gloubipette pour les cérémonies municipales, le Gloubifion pour les problèmes digestifs et la Gloubipoule pour la basse-cour. Huit notes, trois touches d’un coup, puis huit frappes par seconde. Mozart aurait porté plainte.",
    }, {
      q: "Comment couper la musique d’un musicien ?",
      alias: ["faire taire un musicien", "couper GloubiZik", "plus de son", "pas de son", "muet"],
      r: "Sur le PC, appuie sur U puis sur « Couper GloubiZik ». Les notes disparaissent et les autres sons restent. Merci à l’association des riverains. Pour réécouter, choisis « Activer GloubiZik » et clique dans le jeu.",
    }, {
      q: "C’est quoi GlouP*rn ?",
      alias: ["Glouporn", "Glouprn"],
      r: "Une appli culturelle sur la vie privée des Gloubis. Touche les mosaïques pour découvrir ce qu’ils fabriquent réellement. Je te préviens, Gérard se fait pétrir la baguette dès cinq heures du matin.",
    }, {
      q: "À quoi servent les autres applications ?",
      r: "Suis Vanessa, escargot en déplacement professionnel. Calcul prélève une TVA sentimentale. Dans le Store, GloubiFlan te défie de démouler un flan à trois secondes pile et GloubiPif transforme ton frigo en parfumerie de luxe. Les réglages permettent de couper les vibrations.",
    }, {
      q: "Et les pubs à l’abribus 404 ?",
      alias: ["pub", "pubs Gloubinder"],
      r: "Sur la Place, l’abribus fait de la pub pour Gloubinder. Approche et appuie sur E pour agrandir ton QR privé. Il t’emmène à l’accueil de GloubiOS. Tu peux aussi attendre le bus. Le panneau annonce 847 minutes depuis 1987.",
    }, {
      q: "Mon QR code ne fonctionne pas !",
      alias: ["appairage impossible", "mon téléphone se connecte pas"],
      r: "Ton QR expire après trois minutes et ne sert qu’une fois. Sur le PC, ouvre le panneau avec U s’il est fermé, puis clique sur « Nouveau QR ». Garde le panneau ouvert. Si ton téléphone demande un code, recopie les 12 caractères sous le QR. Garde les deux pour toi !",
    }, {
      q: "Comment déconnecter mon téléphone ?",
      r: "Appuie sur U puis sur « Déconnecter » ou passe par les réglages de GloubiOS. La liaison expire après trente minutes. Si tu recharges le jeu sur le PC, il faudra aussi refaire l’appairage.",
    }],
  },
  {
    cle: "bases",
    plugins: ["arena", "movement", "camera", "chat", "ecran", "parachute", "progression", "pseudo", "plein-ecran", "qualite"],
    titre: "Les bases",
    emoji: "🎮",
    motsCles: "touche touches clavier bouger deplacer sauter camera zoom chat parler commencer debut aide controle souris pseudo nom renommer plein ecran fullscreen agrandir objectif objectifs prestige compte connexion connecter google invite sauvegarde sauvegarder progression appareil rame lent saccade qualite fps images hud plugins liste ecran écran barre notification notifications notif cloche journal historique en cours monnaie monnaies argent infos info bandeaux trop",
    touches: [
      ["ZQSD / flèches", "se déplacer"],
      ["Espace", "sauter (et ouvrir le parachute en tombant)"],
      ["Molette", "zoomer la caméra"],
      ["Entrée", "écrire dans le chat"],
      ["E", "utiliser ce qui est devant toi (écran, pupitre, tremplin…)"],
      ["U", "relier ton téléphone à GloubiOS"],
      ["I", "ouvrir la marmite à gloubis, de n'importe où"],
      ["O", "voir les objectifs communs"],
      ["G", "faire grève (ou reprendre le travail)"],
      ["N", "changer de pseudo"],
      ["L", "plein écran (Échap pour en sortir)"],
      ["M", "ouvrir ou couper ton micro (T : tenir pour parler)"],
      ["R", "nettoyer une crotte du chat"],
    ],
    questions: [
      {
        q: "Où aller ?",
        r: "Autour de la Place, des passerelles et des ponts mènent aux îles. Au nord, la Tour du Vertige. À l'est, l'Île aux Champignons (et, tout en haut, l'Île Céleste). Au sud, la Bueno Bank. À l'ouest, le Flipper Géant. Au nord-ouest, l'Île du Gloubi et sa marmite. Au nord-est, le Centre spatial. Sur la Place même : le service compta au fond, les quatre affaires à acheter (distributeur de snacks, cabine téléphonique, stand de soupe, panneau publicitaire), le standard téléphonique, le syndicat, le tremplin des santiags volantes, un gros caca juste à côté de l'endroit où l'on apparaît, et Gros Minet, le chat géant qui y fait ses crottes.",
      },
      {
        q: "Et si je saute dans le vide ?",
        r: "Tu tombes 150 m plus bas sur l'Île Sauvage. Espace pendant la chute ouvre le parachute (il s'ouvre tout seul près du sol après une grande chute). En approchant du sol, ton peep se change en piéton : en bas, on marche. Là-bas, on se bat, on fouille les maisons et on capture des bestioles. Pour remonter : le Rayon, au pied du phare.",
      },
      {
        q: "On a des objectifs ?",
        r: "Oui, communs à tout le monde : touche O. Atteindre le sommet de la Tour du Vertige, poser le pied sur l'Île Céleste, remonter par le Rayon du phare, vaincre le Maestro, remplir la marmite et vendre des gloubi coins, avoir de l'argent à la banque, passer un contrôle fiscal sans amende, tenir le standard, honorer un contrat spatial, remplir le bestiaire et capturer des bestioles. À 100 %, un bouton apparaît sur l'Île Céleste et relance la partie en plus dur (prestige).",
      },
      {
        q: "Comment changer de pseudo ?",
        r: "Touche N (ou clic sur ton nom, dans la barre du haut, à gauche). Tout le monde voit le nouveau tout de suite, et ton navigateur le retient. Il doit être libre : pas celui d'un joueur présent. Ton bestiaire te suit ; ce que la compta te doit reste sous l'ancien nom.",
      },
      {
        q: "Comment jouer en plein écran ?",
        r: "Touche L, ou le petit bouton à côté de ton pseudo dans la barre du haut, comme sur une vidéo. Échap (ou L) pour en sortir. Sur iPhone, Safari ne le permet pas pour un jeu ; sur iPad, ça marche.",
      },
      {
        q: "Comment garder ma progression ?",
        r: "Tu joues d'abord en invité : ta progression (bestiaire, liens, équipe, sac, succès spatiaux, pseudo) est gardée dans ce navigateur seulement. Quand le serveur le propose, la barre du haut offre, à gauche, « se connecter avec… » : ta progression d'invité est rattachée à ton compte et te suit sur n'importe quel appareil. Un compte connecté ne joue qu'à un endroit à la fois : si tu ouvres le jeu ailleurs, l'ancien onglet s'arrête et propose « Reprendre ici ».",
      },
      {
        q: "Comment l'écran est rangé ?",
        alias: ["c'est quoi les infos à l'écran", "où sont les notifications", "c'est quoi la cloche", "c'est quoi en cours"],
        r: "Chaque info a sa place. En haut, une barre : à gauche « 🧩 plugins », ton pseudo, le plein écran, le micro et les images par seconde ; au centre, l'événement du moment (le boss, le vol de la fusée) ; à droite tes monnaies (💶 euros de la banque, gloubis, 🪙 gloubi coins, 💵 bueno dollars) et la cloche 🔔. Sous la barre, à droite, les notifications : 3 au plus, elles s'effacent seules après quelques secondes. À gauche, « En cours » : ce qui dure (objectifs, salaire, manif, prêt, quête, bestioles…). En bas au centre, l'action possible (« E : parler à… »). En bas à gauche, le journal : le chat et les notifications passées, avec les onglets Tout, Chat et Jeu.",
      },
      {
        q: "J'ai raté une notification",
        alias: ["revoir les notifications", "historique", "journal"],
        r: "Elles restent dans le journal, en bas à gauche : onglet « 🔔 Jeu » pour ne voir qu'elles, « Tout » pour les mêler au chat. Clique la cloche 🔔 en haut à droite : elle ouvre cet onglet et remet son compteur à zéro.",
      },
      {
        q: "C'est quoi « 🧩 plugins » en haut à gauche ?",
        r: "Le nombre d'idées chargées dans le jeu : un clic déplie leur liste (et ton compte, invité ou connecté). Un plugin désactivé y est signalé en rouge.",
      },
      {
        q: "Le jeu rame, que faire ?",
        r: "Le compteur à côté de ton pseudo affiche les images par seconde. En « auto », le jeu baisse tout seul la qualité (ombres, halo, résolution) quand ta machine peine, et la remonte quand elle a de la marge. Un clic dessus choisit haute, moyenne ou basse, puis revient à auto. Le choix est gardé sur ta machine.",
      },
      {
        q: "Un bandeau rouge s'affiche…",
        r: "C'est un plugin qui a planté : il s'éteint et le bandeau dit lequel et pourquoi. Le reste du jeu continue. Préviens la personne qui l'a ajouté !",
      },
    ],
  },
  {
    cle: "gloubis",
    plugins: ["idle"],
    titre: "La marmite à gloubis",
    emoji: "🫕",
    motsCles: "gloubi gloubis marmite clicker idle touiller cliquer machine machines amelioration cours marche vendre vente vidange prestige essence coin coins gloubicoin gloubicoins gc frapper convertir conversion echanger changer quantite nombre combien max monnaie monnaies euro euros",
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
        r: "À acheter des machines et des améliorations, et à frapper des gloubi coins : onglet Marché, 100 gloubis = 1 gloubi coin (GC), par 1, 10 ou 100 GC ou le nombre que tu tapes. Les gloubis eux-mêmes ne se vendent pas : ce sont les gloubi coins qu'on vend contre des euros.",
      },
      {
        q: "C'est quoi un gloubi coin ?",
        r: "La monnaie de la marmite : 100 gloubis = 1 gloubi coin (GC), toujours. Onglet Marché de la fenêtre I, on frappe 1, 10 ou 100 GC, puis on les vend à la compta par 5, 50 ou 500 GC, au cours du moment. Pour un autre nombre, tape-le dans le champ sous les boutons (« Max » le remplit avec tout ce que tu peux) puis clique sur Frapper ou Vendre, ou appuie sur Entrée. La vente arrive en euros à la banque de GloubiCompta (TVA 20 % en plus). Comme la marmite, les gloubi coins sont communs à tout le monde, et ils restent après une Grande Vidange.",
      },
      {
        q: "Comment convertir le nombre de gloubis ou de GC que je veux ?",
        r: "Onglet Marché de la fenêtre I : sous les boutons tout faits, il y a un champ. Tape le nombre de gloubi coins voulu, puis Frapper (100 gloubis par GC) ou Vendre (le bouton affiche ce que ça rapporte au cours du moment), ou appuie sur Entrée. « Max » remplit le champ avec tout ce que la marmite permet de frapper, ou tous les GC à vendre.",
      },
      {
        q: "C'est quoi le cours du gloubi coin ?",
        r: "Ce que vaut 1 gloubi coin en euros HT. Il bouge tout le temps, autour de 0,18 € (entre 0,13 et 0,33 €) : la courbe est dans l'onglet Marché, et plus elle monte, plus chaque GC rapporte. Vends quand elle est haute.",
      },
      {
        q: "Quelles sont les monnaies du jeu ?",
        r: "Trois. L'euro : l'argent de l'entreprise, à la banque de GloubiCompta (compte 512), qui paie les salaires, les amendes, le comptable… Le gloubi coin : frappé avec 100 gloubis de la marmite, il se vend contre des euros. Pour gagner des euros sans y passer sa vie, achète des affaires sur la Place (demande-moi « affaires »). Le bueno dollar (B$) : il s'achète avec des euros à la Bueno Bank (1 B$ = 1 €), et sert à acheter des snacks. Les trois s'affichent dans la barre du haut, à droite (💶 euros de la banque, 🪙 gloubi coins, 💵 tes bueno dollars), avec les gloubis de la marmite.",
      },
      {
        q: "Et la Grande Vidange ?",
        r: "Onglet Vidange : on vide la marmite et on repart de zéro, mais chaque vidange donne de l'essence, un bonus de production pour toujours. Il faut que la majorité des joueurs connectés votent pour.",
      },
    ],
  },
  {
    cle: "compta",
    plugins: ["compta", "comptable"],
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
    plugins: ["banquier", "controleur-fiscal"],
    titre: "Le banquier et le fisc",
    emoji: "🎩",
    requiert: "ordinateur",
    motsCles: "banquier banque pret emprunt decouvert dette echeance saisie rachat huissier ordinateurs solde bloque 800 negatif controleur fiscal fisc impots amende inspecteur corruption",
    touches: [["E au guichet", "répondre au banquier"]],
    questions: [
      {
        q: "Le banquier ?",
        r: "Si le compte 512 (la banque) est à découvert, un monsieur en haut-de-forme arrive au guichet, à droite du service compta. E pour lui répondre : il propose un prêt, remboursé par échéances toutes les 5 minutes. Refuse deux fois, ou laisse passer des échéances impayées, et il saisit les ordinateurs de la compta pendant 4 minutes. La saisie n'efface aucune dette : le découvert reste entier, et le reste d'un prêt est prélevé d'un coup. Il faut en plus payer 300 € d'huissier et racheter les ordinateurs 500 €. Avec -80 000 €, on passe donc à -80 800 € : les amendes restent sur le compte, aussi bas qu'il descende.",
      },
      {
        q: "Le contrôleur fiscal ?",
        r: "De temps en temps, il traverse la Place jusqu'au service compta, épluche les comptes et colle des amendes passées en compta. Surtout, ne le touche pas : c'est de la corruption, amende en plus. Une manif du syndicat lui bloque le passage.",
      },
    ],
  },
  {
    cle: "salaires",
    plugins: ["salaires", "syndicat", "solidarite"],
    titre: "Salaires, grève et syndicat",
    emoji: "✊",
    requiert: "salarie",
    motsCles: "salaire salaires paie paye payer bulletin greve syndicat manif manifestation negocier prime delegue argent solidarite activite partielle chomage greviste grevistes camarade etat allocation",
    touches: [
      ["G", "faire grève, ou reprendre le travail"],
      ["E à la table", "négocier quand il y a une manif"],
      ["P à côté d'un gréviste", "le payer en gloubis de la marmite"],
    ],
    questions: [
      {
        q: "Je suis payé ?",
        r: "Oui ! Tant que tu es connecté, tu es salarié : toutes les 5 minutes, ta paie est passée en compta. Ensuite, quelqu'un doit la verser dans GloubiCompta (assistant « Versement de salaire »). Ton bulletin arrive en notification à droite (il reste dans le journal du chat), et ce que tu as gagné depuis la dernière paie se lit dans « En cours », à gauche.",
      },
      {
        q: "Et si on ne me paie pas ?",
        r: "Dès qu'une paie reste impayée, tu te mets en grève tout seul : tu ne gagnes plus rien et tu traînes des pieds, jusqu'à ce qu'on te paie. La touche G te met en grève quand tu veux (et t'en sort, sauf grève pour impayés).",
      },
      {
        q: "Plus d'argent pour payer les grévistes : on reste coincés ?",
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
    plugins: ["fusee"],
    titre: "La fusée",
    emoji: "🚀",
    requiert: "centreSpatial",
    motsCles: "fusee fusees espace spatial satellite orbite lancer lancement decoller pupitre contrat moteur etage explose succes ecusson ecussons badge badges trophee palmares mission sauvegarde destruction bouton rouge",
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
        r: "Des clients veulent mettre un satellite (une masse, une altitude) en orbite contre une prime. Contrat honoré : la prime arrive en banque. Raté : une pénalité de 10 %. Honorer un contrat est aussi un objectif commun (un de plus à chaque prestige).",
      },
      {
        q: "Ça coûte combien ?",
        r: "Cher ! Le lanceur est acheté au lancement et passé en compta. Attention au découvert : il fait venir le banquier. Une fusée payée reste payée si tu interromps le compte à rebours, mais la modifier avant de la lancer l'envoie à la casse.",
      },
      {
        q: "C'est quoi les succès ?",
        r: "19 écussons de mission (bronze, argent, or, dont deux secrets) à gagner en lançant des fusées : premier décollage, dépasser 100 km, atteindre l'orbite, honorer un contrat, mettre 50 puis 100 tonnes en orbite, 10 mises en orbite, 20 lancements… et quelques ratés mémorables (explosion, fusée trop lourde pour décoller). C'est celui qui appuie sur LANCER qui les gagne. Ils sont à toi, rangés sur ton compte, et ne s'effacent jamais, même au prestige.",
      },
      {
        q: "Où voir mes succès ?",
        r: "Au pupitre du Centre spatial (E), onglet 🏅 Succès : chaque écusson dit comment l'obtenir, et les compteurs avancent (contrats, orbites, lancements, primes). Tes écussons gagnés sont aussi brodés sur le mur sous le grand écran : chacun y voit les siens. Quand tu en gagnes un, une gerbe d'étincelles jaillit sur toi et c'est annoncé dans le chat.",
      },
      {
        q: "Ma fusée a explosé…",
        r: "Ça arrive : Max-Q trop fort, accélération trop grande, poussée insuffisante (elle reste clouée au sol) ou panne moteur aléatoire. Le journal de bord dit ce qui s'est passé. Réduis la limite en g, ajoute de la poussée ou change la bascule.",
      },
    ],
  },
  {
    cle: "standard",
    plugins: ["standard-telephonique", "facturation-standard"],
    titre: "Le standard téléphonique",
    emoji: "☎️",
    requiert: "switchboardJack",
    motsCles: "standard telephone telephonique appel appels jack cordon brancher ptt operatrice abonne ligne tableau blanc poste patience",
    touches: [
      ["Clic gauche", "sortir un cordon d'un jack qui sonne, puis le brancher"],
      ["Clic droit", "rendre le cordon"],
    ],
    questions: [
      {
        q: "Comment on branche un appel ?",
        r: "Le standard est sur la Place, côté sud. Approche-toi de la baie. Quand un jack de la rangée du haut sonne (sa lampe clignote en rouge), clique dessus pour sortir un cordon, puis clique le jack du poste demandé, rangée du bas. Qui demande quel poste, c'est écrit au feutre sur le tableau blanc posé à côté du standard, avec la patience de chaque abonné.",
      },
      {
        q: "Ça rapporte ?",
        r: "Chaque appel bien branché est facturé à l'abonné et passé en compta (il paie par chèque… ou jamais). Un appel perdu coûte une ligne aux PTT. Ton score d'opérateur s'affiche dans « En cours », à gauche (dès ton premier appel, ou près du standard).",
      },
    ],
  },
  {
    cle: "santiag",
    plugins: ["santiag-air-race"],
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
    cle: "affaires",
    plugins: ["affaires"],
    titre: "Les affaires : gagner des euros tout seul",
    emoji: "💼",
    motsCles: "affaire affaires argent euro euros gagner revenu revenus automatique investir investissement acheter distributeur cabine telephone telephonique soupe stand panneau publicite pub caisse vider recette recharger reparer vandalisee immobilisation",
    touches: [
      ["E près d'une affaire", "l'acheter, vider sa caisse, la recharger ou la réparer"],
      ["Échap", "fermer la fenêtre"],
    ],
    questions: [
      {
        q: "Comment gagner des euros sans y passer ma vie ?",
        r: "Achète des affaires : sur la Place, quatre emplacements ronds avec un écriteau « À vendre ». Approche-toi et appuie sur E. Une fois achetée, l'affaire remplit sa caisse toute seule, même quand personne n'est connecté (8 heures de recette au plus). Reviens vider la caisse (E) : l'argent arrive à la banque de l'entreprise. On commence petit, puis on monte en gamme.",
      },
      {
        q: "Quelles affaires, à quel prix, pour quel revenu ?",
        r: "🍫 Distributeur de snacks : 1 000 €, rapporte 150 €/h, mais il faut le recharger (E) : il ne vend que 30 minutes après chaque recharge. ☎️ Cabine téléphonique payante : 4 000 €, 500 €/h, vandalisée environ une fois par heure : il faut la réparer (E). 🍲 Stand de soupe au gloubi : 8 000 €, 1 000 €/h, mange 10 gloubis par seconde de la marmite commune et s'arrête quand il n'y en a plus. 🪧 Panneau publicitaire géant : 15 000 €, 1 600 €/h, rien à faire. Les prix sont TTC.",
      },
      {
        q: "Avec quoi on achète une affaire ?",
        r: "Avec les euros de la banque de l'entreprise (compte 512 de GloubiCompta), communs à tous. Au début, la banque passe souvent dans le rouge : le banquier vient alors proposer un prêt qui la remet à au moins 1 000 €, de quoi acheter le distributeur. Dans la compta, l'achat est une immobilisation amortie en 5 ans, et chaque caisse vidée une vente (TVA comprise).",
      },
      {
        q: "Les affaires sont à qui ?",
        r: "À l'entreprise, donc à tout le monde : n'importe quel joueur peut acheter, vider la caisse, recharger ou réparer. Quand la carte est relancée (prestige), elles sont remises en vente, comme la compta repart de zéro.",
      },
    ],
  },
  {
    cle: "bueno",
    plugins: ["bueno-bank"],
    titre: "La Bueno Bank",
    emoji: "🍫",
    motsCles: "bueno bank banque dollar dollars b$ buenodollar monnaie euro euros snack snacks coffre fort coffre-fort kitkat twix snickers lion pistaches cacahuete wasabi sriracha brownie crepe knoppers repas manger miam sac pret emprunter cheque encaisser rembourser vide jeune manif manifestation manifestants cortege pancarte pancartes banderole reassort reapprovisionner remplir petition signer signature imprimer pupitre faim quete perdu perdus retrouver ramasser chercher rendre",
    touches: [
      ["E", "parler au banquier de la Bueno Bank (onglet Quête : rendre les snacks perdus), ouvrir le coffre-fort, ou signer la pétition au pupitre"],
      ["Échap", "fermer le guichet"],
    ],
    questions: [
      {
        q: "C'est quoi la Bueno Bank ?",
        r: "Le grand bâtiment à colonnes au sud de la Place, là où était la Fosse à Balles. On y change des euros contre des bueno dollars (B$), et les B$ achètent des snacks rangés dans le coffre-fort. Approche-toi du banquier, derrière son guichet, et appuie sur E.",
      },
      {
        q: "Comment avoir des bueno dollars ?",
        r: "Au guichet, onglet B$ : 1 bueno dollar vaut 1 €, payé par la banque de l'entreprise (le compte 512 de GloubiCompta). Paquets de 1, 5 ou 10 B$. Si la banque n'a pas assez d'euros, c'est refusé : vendez d'abord des gloubi coins. Ou paie un repas au banquier (5 €) : il te donne 7 B$. Ou emprunte (onglet Prêt).",
      },
      {
        q: "Combien coûte un snack ?",
        r: "Bueno 1 B$. Délice, KitKat, Lion, Country, Twix et barre Nature Valley 0,60. Snickers 0,70. Knoppers NutBar 0,80. Crêpe Wahou et brownie 0,50. Petit Écolier, Prince et Mini Twix 0,40. Pistaches 2,70. Cacahuètes au wasabi ou au sriracha 2,90. Le coffre en garde 10 de chaque quand il est plein, et ne se remplit pas tout seul : il faut retrouver les snacks perdus du banquier (demande-moi « quête »).",
      },
      {
        q: "Comment payer un repas au banquier ?",
        r: "Onglet Repas du guichet : le repas coûte 5 €, payés par la banque de l'entreprise (GloubiCompta), et le banquier te donne 7 B$. Ensuite il digère 30 minutes avant d'accepter un autre repas de ta part.",
      },
      {
        q: "Comment faire un prêt à la Bueno Bank ?",
        r: "Onglet Prêt : choisis 10, 50 ou 100 B$. Ils arrivent tout de suite sur ton compte, et tu reçois un chèque de -X B$. Encaisser ce chèque retire X B$ de ton compte : c'est le remboursement (il faut avoir les X B$, sinon il est sans provision). 3 chèques en cours au plus.",
      },
      {
        q: "Comment remplir le coffre ?",
        r: "Le coffre ne se remplit plus tout seul. Et ça ne s'achète pas : la seule façon est la quête des snacks perdus du banquier. Ramasse ses snacks éparpillés dans le monde et rends-les-lui (onglet Quête du guichet) ; à 30 snacks rendus par tout le monde, le coffre est rempli, 10 de chaque (demande-moi « snacks perdus »).",
      },
      {
        q: "Où trouver les snacks perdus du banquier ?",
        r: "Pendant le Grand Jeûne, le banquier a perdu ses snacks un peu partout dans le monde : quelques-uns sur les îles de l'archipel, et la plupart en bas, sur l'Île Sauvage (saute de la Place pour y tomber). Il y en a 14 à la fois, posés au hasard sur le sol ; ils brillent, et leur nom s'affiche quand tu es à moins de 28 m. Passe dessus pour les ramasser. Un snack ramassé réapparaît ailleurs 25 secondes plus tard.",
      },
      {
        q: "Comment rendre les snacks perdus au banquier ?",
        r: "Au guichet de la Bueno Bank (E près du banquier), onglet Quête : « Rendre » lui donne tous ceux de tes poches. Tout le monde compte ensemble : à 30 snacks rendus, le coffre est rempli (10 de chaque), le Grand Jeûne s'arrête et les trois meilleurs chercheurs sont remerciés. La banderole affiche où en est la quête. Les snacks qui restent dans tes poches se gardent pour le prochain jeûne.",
      },
      {
        q: "Pourquoi il y a une manif devant la Bueno Bank ?",
        r: "C'est le Grand Jeûne : le coffre est vide (il l'est depuis l'arrivée du Grand Jeûne, comme la vraie Bueno Bank, et il le redevient quand le dernier snack sort), alors une manif tourne devant les marches. Huit manifestants tournent avec leurs pancartes (« COFFRE VIDE DEPUIS X JOURS », « RENDEZ-NOUS NOS BUENO »…) et scandent des slogans, une banderole rouge s'accroche aux colonnes, et le banquier déprime. X compte les jours depuis que le coffre s'est vidé dans le jeu. Tout s'arrête quand le coffre est rempli : en rendant 30 snacks perdus au banquier.",
      },
      {
        q: "Comment signer la pétition de la Bueno Bank ?",
        r: "Au pupitre sous le portique, à gauche de la porte : appuie sur E. Écris un mot si tu veux et clique sur Signer. Une signature par joueur (tu peux la mettre à jour ou la retirer). Le nombre de signatures s'affiche sur la banderole pendant le Grand Jeûne. Le bouton « Imprimer la pétition » l'ouvre en page prête à imprimer, avec toutes les signatures, pour l'afficher en vrai.",
      },
      {
        q: "Qu'est-ce que je fais de mes snacks ?",
        r: "Ils vont dans ton sac (onglet Sac du guichet), qui se garde d'une partie à l'autre. Clique sur Manger : tout le monde voit que tu manges ton snack. Tes B$ et tes chèques se gardent aussi.",
      },
    ],
  },
  {
    cle: "archipel",
    plugins: ["archipel"],
    titre: "Les îles de l'archipel",
    emoji: "🏝️",
    motsCles: "ile iles archipel tour vertige marches couronne champignon champignons rebond celeste flipper bumper bras plongeoir pierres exploit",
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
        q: "Où est passée la Fosse à Balles ?",
        r: "Elle a été démolie : à sa place, au sud de la Place, se dresse la Bueno Bank (demande-moi « Bueno Bank »).",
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
    plugins: ["ile-sauvage", "combat", "peeps", "pieton", "interieurs"],
    titre: "L'Île Sauvage et le combat",
    emoji: "🗡️",
    motsCles: "ile sauvage combat arme armes tirer pistolet viser vie pv mort mourir sac equipement garder quitter parachute phare rayon remonter fouiller cabane village butin munitions soin pieton marcher marche personnage peep change transforme rouler tete mitraillette arbalete poings noyer nager eau mer meubles",
    touches: [
      ["Espace en tombant", "ouvrir le parachute (encore : couper les sangles)"],
      ["Clic gauche", "tirer (clic droit : viser par-dessus l'épaule)"],
      ["1 à 4", "changer d'arme : poings, pistolet, mitraillette, arbalète (5 à 7 : les armes uniques du boss)"],
      ["Rester 3 s dans le Rayon", "remonter sur la Place (avec ton sac)"],
    ],
    questions: [
      {
        q: "Comment je remonte ?",
        r: "Trouve le phare, sur la côte, et reste 3 secondes dans le Rayon bleu à son pied : il te ramène sur la Place avec ton sac.",
      },
      {
        q: "Pourquoi mon personnage change en bas ?",
        r: "Sur les îles flottantes, tu es un peep : tu roules sur ta grosse tête. En descendant, à 25 m du sol de l'Île Sauvage, tu te changes dans un « pouf » en piéton : un gros corps rond, une petite tête, debout, qui marche, court et saute. Ça ne change ni ta vitesse ni ton saut. Remonté par le Rayon du phare (ou après une mort), tu redeviens un peep. Dans la salle du boss, on reste un peep.",
      },
      {
        q: "Qu'est-ce qu'il y a sur l'île ?",
        r: "Un village, une ferme, un camp dans les crêtes, un port, un phare, l'Opéra du boss et des cabanes isolées. Fouille les maisons (elles sont meublées) : armes, soins et munitions se ramassent en passant dessus. Des bestioles à capturer vivent partout sur l'île. Et ne reste pas sous l'eau : au bout de 4 secondes, on s'y noie. Pour prendre la mer, il y a des voiliers et des jet-skis amarrés au Port et tout autour de l'île (E pour embarquer) : demande-moi « bateaux ».",
      },
      {
        q: "Comment on se bat ?",
        r: "L'archipel est une zone sûre, mais pas l'Île Sauvage. Clic gauche pour tirer, clic droit pour viser, les chiffres pour changer d'arme. Tu as 100 pv et tes poings ; le pistolet, la mitraillette (elle tire en continu) et l'arbalète (lente, mais 75 dégâts et très longue portée) se trouvent dans les maisons. Une grosse chute fait mal aussi (le parachute l'évite). À 0 pv, ton sac tombe par terre et tu reviens sur la Place les mains vides. Tant que tu ne meurs pas, ton sac et tes pv te suivent : tu les retrouves en revenant jouer, même sur une autre machine si tu es connecté. La relance de prestige, elle, vide tous les sacs.",
      },
    ],
  },
  {
    cle: "bateaux",
    plugins: ["bateaux"],
    titre: "Bateaux : voile, jet-ski et tour du monde",
    emoji: "⛵",
    requiert: "navire",
    motsCles: "bateau bateaux voile voilier jet ski jetski jet-ski naviguer navigation mer ocean eau vent allure pres travers largue bord virer barre hisser affaler ramer rame embarquer debarquer amarre ponton port caillou bout du monde antipodes tour du monde chrono record noeuds echoue traverser planete noyer",
    touches: [
      ["E près d'un bateau", "embarquer (E à bord : débarquer)"],
      ["Q / D", "la barre (le guidon du jet-ski)"],
      ["Z", "voilier : hisser la voile, et ramer tant qu'on appuie · jet-ski : les gaz"],
      ["S", "voilier : affaler la voile, puis reculer à la rame · jet-ski : frein, puis marche arrière"],
      ["Espace", "jet-ski : sauter"],
    ],
    questions: [
      {
        q: "Où trouver un bateau ?",
        r: "En bas, sur l'Île Sauvage. Il y en a 25 amarrés autour de l'île : 8 aux pontons du Port, les autres le long de la côte, dans l'eau, à quelques pas du rivage. 13 voiliers et 12 jet-skis. Approche-toi (7 m) et appuie sur E pour embarquer ; E de nouveau pour débarquer, et tu te retrouves sur le rivage ou le ponton le plus proche, sinon debout sur le pont. Un bateau pris revient à son amarre 40 secondes après, donc il y en a toujours. Un bateau abandonné ailleurs reste là 4 minutes si personne n'est dans le coin.",
      },
      {
        q: "Comment faire le tour du monde sans se noyer ?",
        alias: ["Comment traverser la mer ?", "On peut faire le tour de la planète ?", "Je me noie dans la mer"],
        r: "En bateau ! À la nage on se noie au bout de 4 secondes sous l'eau, mais à bord tu flottes. Le monde est une planète : pars de l'Île Sauvage, va toucher le Caillou du Bout du Monde, pile aux antipodes (l'étoile ★ de la rose des vents donne sa direction et sa distance), puis reviens à l'île. Ça fait environ 2,5 km. Le chrono démarre quand tu t'éloignes de l'île et s'arrête quand tu y reviens. Chaque tour bouclé est annoncé à tous et compte pour l'objectif commun (touche O). Ton meilleur temps à la voile et ton meilleur temps en jet-ski sont gardés avec ton compte, et le record du monde de chaque catégorie est affiché à bord.",
      },
      {
        q: "Comment marche le voilier ?",
        alias: ["Comment faire de la voile ?", "Pourquoi mon voilier n'avance pas ?"],
        r: "Z hisse la voile, elle se règle toute seule : toi, tu tiens la barre (Q et D). Tout dépend de l'angle avec le vent, que la rose des vents te montre. Vent de travers ou de trois quarts arrière (le largue) : pleine vitesse, jusqu'à 25 nœuds par bon vent. Vent pile dans le dos : un peu moins (70 %). Au près, à 45° du vent : 62 %. À moins de 30° du vent, la voile faseye et tu t'arrêtes : pour aller contre le vent, tire des bords, en zigzag à 45° de chaque côté. S affale la voile. Sans voile, Z rame (lentement) et S recule. Le voilier garde son élan : de quoi finir un virement de bord.",
      },
      {
        q: "D'où vient le vent ?",
        r: "Regarde la rose des vents à bord, la girouette en tête de mât, et les filets blancs qui passent sur l'eau : ils vont dans le sens du vent. Le vent n'est pas le même partout sur la planète, et il tourne : il fait le tour du cadran en 14 minutes. Sa force varie aussi (de 55 % à 100 %), avec des rafales. Si le vent est contre toi, attends un peu ou tire des bords.",
      },
      {
        q: "Et le jet-ski ?",
        r: "Pas besoin de vent : Z met les gaz, jusqu'à 33 nœuds (le voilier fait au mieux 25). S freine, puis recule. Q et D tournent, et il chasse dans les virages. Espace le fait sauter. Il boucle le tour du monde en 2 minutes et demie environ ; son record est classé à part de celui de la voile, et un tour commencé à la voile puis fini en jet-ski compte comme un tour en jet-ski.",
      },
      {
        q: "C'est quoi le Caillou du Bout du Monde ?",
        r: "Un rocher avec une balise à lanterne et un ponton, tout seul au milieu de l'océan, exactement de l'autre côté de la planète (à 1 250 m de l'île par la mer, dans n'importe quelle direction). C'est le demi-tour du tour du monde : il suffit de passer à moins de 45 m. Tu peux y débarquer, et 2 voiliers et 2 jet-skis y sont amarrés pour repartir.",
      },
      {
        q: "Mon bateau est échoué !",
        r: "Sur le sable, un bateau ne flotte plus : Z ou S le traînent lentement, tourne-le vers l'eau et pousse. Sinon débarque (E) et prends-en un autre : celui de l'amarre revient au bout de 40 secondes.",
      },
    ],
  },
  {
    cle: "boss",
    plugins: ["boss", "maestro"],
    titre: "Le boss : le Maestro",
    emoji: "🎼",
    requiert: "pupitre",
    motsCles: "boss maestro baguette opera chef orchestre fantome gradins miettes butin pupitre salle notes pesanteur repetition pantins",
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
        q: "Que fait le Maestro ?",
        r: "C'est un chef d'orchestre de 9 m qui dirige avec une baguette de pain. Il fait danser les pantins, lance des notes, change la pesanteur… et quand tu crois l'avoir battu, il se relève une fois : « c'était une répétition ».",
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
    cle: "strategie",
    plugins: ["mode-strategie"],
    titre: "La grande bataille (mode stratégie)",
    emoji: "⚔️",
    requiert: "partie",
    motsCles: "bataille guerre strategie vue dessus tranchee tranchees 14 18 1914 1918 soldat soldats pnj camp camps bleu bleus gris uniforme francais allemand poilu adrian stahlhelm casque feldgrau barbele boue crateres arbre arbres dechiquete ruines fumee obus front no mans land traverser courir coureur meneur defense bombe bombes salve vague vagues mitrailleuse mitrailleuses spectateur tribune lancer partie monde premier lebel fusil arme armes",
    touches: [
      ["Y", "lancer la grande bataille (celui qui lance devient le meneur, vu du dessus)"],
      ["Clic (meneur)", "salve de bombes au point visé par le curseur"],
      ["J (meneur)", "vague de soldats au point visé"],
      ["K (meneur)", "placer une mitrailleuse au point visé"],
      ["ZQSD / flèches", "courir dans le no man's land (coureurs)"],
      ["Clic gauche (coureurs)", "tirer (visée au centre de l'écran)"],
      ["1, 2, 3 (coureurs)", "changer d'arme (fusil Lebel, pistolet, mitraillette)"],
    ],
    questions: [
      {
        q: "Comment on lance une bataille ?",
        r: "Appuie sur Y : après 8 secondes, tous les joueurs présents sont téléportés dans le champ de bataille, chacun tire un camp au hasard (Bleus en uniforme français et casque Adrian, Gris en uniforme allemand et Stahlhelm) et part de sa propre tranchée. Celui qui a lancé devient le meneur : il flotte au-dessus du champ, voit tout du dessus et défend le front.",
      },
      {
        q: "Comment on gagne la bataille ?",
        r: "Les coureurs doivent traverser le no man's land et atteindre la tranchée d'en face : dès qu'un coureur y arrive, il est téléporté à la tribune et regarde la suite en spectateur. La partie est finie quand tous les coureurs ont traversé (victoire des coureurs) ; si le chrono de 3 minutes tombe à zéro avant, le front a tenu et c'est le meneur qui gagne.",
      },
      {
        q: "Quels sont les pouvoirs du meneur ?",
        r: "Il joue à la souris, tout au point visé par son curseur : un clic lance une salve de bombes (un cercle rouge marque l'impact 2 secondes avant l'explosion, qui blesse et projette tout autour et creuse un cratère), la touche J fait débarquer une vague de 5 soldats casqués qui traquent les coureurs, et la touche K place une mitrailleuse sur trépied qui tire toute seule sur le coureur le plus proche (3 au plus ; les coureurs peuvent la détruire, elle a 80 pv).",
      },
      {
        q: "À quoi ressemble le champ de bataille ?",
        r: "À un vrai front de 14-18 : de la boue striée de pluie et de pas, des trous d'obus dont certains remplis d'eau, des ceintures de barbelés avec leurs piquets en X et leurs rouleaux, des arbres déchiquetés, des souches, des troncs tombés, des murs en ruine, des caisses de ravitaillement, des colonnes de fumée à l'horizon, et deux tranchées avec passerelles, marches de tir, parapets de sacs de sable crénelés, parois de planches et échelles. Chaque bombe du meneur creuse un cratère de plus.",
      },
      {
        q: "Comment je joue coureur ?",
        r: "Comme d'habitude : ZQSD pour courir, clic pour capturer la souris, clic pour tirer (vise le centre de l'écran), 1, 2, 3 pour changer d'arme. Dans ta tranchée de départ attendent des fusils Lebel, une mitraillette, un pistolet, des munitions et des soins à ramasser ; si tu tombes, tu reprends la course depuis ta tranchée. Tes balles laissent des traçantes, et les explosions secouent la caméra. Soldats et mitrailleuses ne tirent que sur les coureurs : une fois à la tribune, tu es hors de tout ça.",
      },
    ],
  },
  {
    cle: "bestioles",
    plugins: ["bestioles"],
    titre: "Les bestioles à capturer",
    emoji: "🫧",
    requiert: "bestiole",
    motsCles: "roue changer bestiole bestioles creature creatures capturer capture bulle viser visee lancer bestiaire compagnon pouvoir animal animaux collection bondouille pelotin flaquette galetou clignotte lucioline zephyrin ronflaon canigun caminigun chien limacon colimacon limace escargot mur parpaing muret bastion construire batir equipe trois enclos reserve echanger evolution evoluer lien etoiles etoile monter augmenter gagner niveau points palier barre famille meute passif passifs pouvoirs trempee sonnee objectif",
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
        q: "Quels sont les pouvoirs et les passifs ?",
        r: "Bondouille : Bond (très haut), tu sautes plus haut. Clignotte : Clin d'œil (12 m plus loin), tu cours 10 % plus vite. Zéphyrin : Bourrasque (jeté en avant), les chutes ne font plus mal. Flaquette : Éclaboussure (tout s'envole à 8 m, les bestioles trempées sont lentes et plus faciles à prendre), tu ne te noies plus. Lucioline : Éclat (les bestioles brillent à travers tout), la nuit tu vois leur nom. Ronflaon : Berceuse (endort les bestioles à 25 m), elles te remarquent moins tôt. Pelotin : Câlin (soigne 30 pv autour de toi), tu regagnes des pv au calme. Galetou : Carapace (6 s à un cinquième des dégâts), 10 % de dégâts en moins. Limaçon : Parpaing (un mur), rien ne te bouscule. Canigun : Rafale (8 balles où tu vises), il gronde quand un joueur approche. Le détail et la recharge de chacun sont dans le bestiaire (B).",
      },
      {
        q: "Comment monter les étoiles d'une bestiole ?",
        r: "Les étoiles mesurent ton lien avec une espèce. La première capture donne ★. Ensuite, chaque capture de la même espèce vaut +10 points de lien, et chaque pouvoir utilisé avec elle (F) +1 point. À 20 points : ★★. À 50 points : ★★★. Le plus rapide est donc de recapturer la même espèce : deux captures font ★★, cinq font ★★★. La barre dorée de sa fiche, dans le bestiaire (B), montre où tu en es (survole-la pour lire les points). La forme évoluée partage le lien de sa forme de base. Le lien est gardé sur ton compte, et repart de zéro au prestige.",
      },
      {
        q: "À quoi servent les étoiles ?",
        r: "À ★★, le pouvoir de la bestiole recharge 20 % plus vite. À ★★★, il est 40 % plus fort (plus loin, plus longtemps, plus de balles : sa fiche du bestiaire dit quoi), et certaines bestioles peuvent évoluer. Les étoiles s'affichent sur la roue (B maintenu) et au bestiaire.",
      },
      {
        q: "Comment faire évoluer une bestiole ?",
        r: "Deux espèces évoluent : le Canigun et le Limaçon. Monte leur lien à ★★★ (50 points), ouvre le bestiaire (B) et appuie sur « Faire évoluer » : un de tes exemplaires se transforme, et tout le monde voit la scène. Le Canigun devient Caminigun, et sa Rafale un Barrage de minigun qui suit ta visée. Le Limaçon devient Colimaçon, et son mur un Bastion. La roue appelle alors la forme évoluée ; la forme de base reste choisissable au bestiaire s'il t'en reste une.",
      },
      {
        q: "C'est quoi la meute ?",
        r: "Deux joueurs à moins de 15 m l'un de l'autre, dont les compagnons sont de familles différentes (un Croc et une Garde, par exemple), rechargent leurs pouvoirs 20 % plus vite. Variez vos bestioles !",
      },
      {
        q: "Les bestioles comptent pour les objectifs ?",
        r: "Oui, deux objectifs communs (touche O) : remplir le bestiaire (au moins une bestiole de chacune des dix espèces sauvages) et capturer des bestioles (12, puis 8 de plus à chaque prestige).",
      },
      {
        q: "Les bestioles survivent au prestige ?",
        r: "Non : à la relance, tout repart de zéro, les bestiaires, les équipes, les liens et les évolutions aussi. Les bestioles, elles, restent sur l'île.",
      },
    ],
  },
  {
    cle: "voix",
    plugins: ["voix"],
    titre: "Parler à voix haute",
    emoji: "🎙️",
    requiert: "voix",
    motsCles: "voix vocal micro microphone parler entendre ecouter son audio casque muet couper sourdine volume proximite appuyer talkie discuter oral liaison relais direct",
    touches: [
      ["M", "ouvrir ton micro, puis le couper ou le rouvrir"],
      ["T (tenu)", "parler, en mode « appuyer pour parler »"],
      ["Bouton à curseurs, à côté du micro", "les réglages de la voix (barre du haut, à gauche)"],
    ],
    questions: [
      {
        q: "Comment parler aux autres de vive voix ?",
        r: "Appuie sur M. La première fois, une fenêtre t'explique, puis ton navigateur demande l'autorisation d'utiliser le micro. Ensuite, M coupe et rouvre ton micro. Par défaut il s'ouvre tout seul quand tu parles ; dans les réglages (le bouton à curseurs à côté du micro, sur la ligne de ton pseudo), tu peux préférer « appuyer pour parler » : tiens T.",
      },
      {
        q: "Qui m'entend ?",
        r: "Les joueurs proches seulement : à plein volume à moins de 4 m, de plus en plus faible et sourd jusqu'à 40 m, plus rien au-delà. Tu entends chacun du côté où il se trouve (au casque, on distingue même devant et derrière). Pour parler à quelqu'un de loin, il reste le chat (Entrée).",
      },
      {
        q: "C'est quoi les signes au-dessus des têtes ?",
        r: "Des barres vertes : ce joueur parle (orange : sa voix n'arrive pas jusqu'à toi). Un micro barré : il a coupé son micro. Un casque barré : il a coupé les voix, il n'entend personne.",
      },
      {
        q: "Comment régler le volume ou faire taire quelqu'un ?",
        r: "Le bouton à curseurs à côté du micro, sur la ligne de ton pseudo : détection de voix ou appuyer pour parler, sensibilité, choix du micro, volume des voix, « ne plus entendre personne », et pour chaque joueur proche son volume et sa sourdine.",
      },
      {
        q: "On ne m'entend pas…",
        r: "Vérifie que ton micro est ouvert (M) et que le navigateur a bien l'autorisation. Dans les réglages, la liste des joueurs proches donne la distance et le chemin de chaque voix : « direct » ou « relais ». « Liaison impossible » : ton réseau (4G, entreprise, université) bloque la voix directe, il faut un relais sur le serveur ; préviens la personne qui héberge la partie.",
      },
      {
        q: "Ma voix est enregistrée ?",
        r: "Non. Elle va directement de ton navigateur à celui des joueurs proches, sans passer par le serveur du jeu, et rien n'est gardé.",
      },
    ],
  },
  {
    cle: "caca",
    plugins: ["caca"],
    titre: "Le gros caca et le gros chat",
    emoji: "💩",
    requiert: "caca",
    motsCles: "caca crotte crottes etron merde gros marron mouches mouche pue puer puant puanteur odeur sent sentir pet prout beurk degoutant marcher dedans pieds laver propre refiler contagion compteur pancarte grimper chat minet matou gros minet heure heures nettoyer nettoyage brosse brosser balai frotter ramasser sale sol couvert couverte",
    touches: [["R", "nettoyer la crotte du chat la plus proche (trois coups de brosse)"]],
    questions: [
      {
        q: "C'est quoi ce gros caca ?",
        r: "Un étron géant de plus de quatre mètres, posé sur la Place à quelques pas de l'endroit où l'on apparaît, avec des yeux et un grand sourire. Les mouches tournent autour, il fume vert, et sa pancarte compte combien de fois on a marché dans du caca (le compteur ne s'efface jamais). On peut grimper dessus, étage par étage, en sautant.",
      },
      {
        q: "Qui fait les crottes sur la Place ?",
        r: "Gros Minet, le chat géant roux qui se promène sur la Place. Toutes les heures (l'heure réelle, même quand le serveur est éteint : il rattrape au redémarrage), il cherche un coin, s'accroupit, et PLOP. Les crottes restent tant que personne ne les nettoie : si on ne s'en occupe pas, la Place finit couverte, et il n'y a pas de limite : une fois pleine, il les fait les unes sur les autres. Le panneau « En cours », à gauche, dit combien il y en a et dans combien de minutes tombe la prochaine.",
      },
      {
        q: "Comment on nettoie ?",
        r: "Approche-toi d'une crotte à moins de 2,2 m et appuie sur R : trois coups de brosse, elle rétrécit à chaque coup puis disparaît. Pas besoin de marcher dedans : brosse de loin, sinon tu pues ! Le jeu compte les crottes que tu as nettoyées.",
      },
      {
        q: "J'ai marché dans le caca, et maintenant ?",
        r: "Le gros caca comme les crottes du chat : tu pues pendant 30 secondes. Des mouches te suivent, un fumet vert sort de toi, et un badge dans « En cours », à gauche, compte les secondes. Tant que tu restes collé au caca (ou dessus), tu ne te laves pas. Ça passe tout seul : éloigne-toi et attends.",
      },
      {
        q: "La puanteur, ça se refile ?",
        r: "Oui : si tu colles un autre joueur (à moins d'un mètre et demi) alors que tu pues, il se met à puer lui aussi, deux fois moins longtemps que ce qu'il te reste. Lui peut la refiler à son tour, toujours deux fois moins, jusqu'à ce que ce soit trop faible pour passer.",
      },
    ],
  },
  {
    cle: "ciel",
    plugins: ["ciel", "lune"],
    titre: "Le ciel, la nuit et la lune",
    emoji: "🌙",
    requiert: "horloge",
    motsCles: "ciel jour nuit soleil lune etoiles heure temps cycle duree nuages lucioles sombre noir tirer abattre tomber lever matin",
    touches: [["Clic gauche, la nuit", "tirer sur la lune (depuis l'Île Sauvage, avec une arme)"]],
    questions: [
      {
        q: "Combien de temps dure la nuit ?",
        r: "Une journée complète dure 20 minutes : 16 de jour, 4 de nuit, pour tout le monde en même temps, où qu'on soit. La nuit, les lucioles sortent, et la Lucioline aussi : c'est le seul moment pour la capturer.",
      },
      {
        q: "On peut vraiment tirer sur la lune ?",
        r: "Oui ! La nuit, sur l'Île Sauvage (on ne tire pas dans l'archipel), vise la lune et tire : il faut une vraie arme, pas les poings. Elle a 200 pv : dix balles de pistolet ou trois carreaux d'arbalète, et à plusieurs ça va plus vite. Abattue, elle tombe derrière l'horizon dans un grand éclair, et le soleil file se lever : il fait jour pour tout le monde. Une nouvelle lune revient à la nuit suivante.",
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
    // Distinguer GloubiZik, Gloubinder… tout en gardant gloubi et gloubis ensemble.
    .map((m) => m.startsWith("gloubi") && m !== "gloubis" ? m : m.slice(0, 6));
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
  const saisie = normaliser(question);
  const compte = (texte: string) => mots(texte).reduce((n, m) => n + (cherche.has(m) ? 1 : 0), 0);
  const trouves: Trouve[] = [];
  for (const sujet of sujets) {
    const duSujet = new Set(mots(`${sujet.titre} ${sujet.motsCles}`));
    let communs = 0;
    for (const m of cherche) if (duSujet.has(m)) communs++;
    for (const { q, r, alias } of sujet.questions) {
      // Un raccourci exact peut même être une touche ou une expression vide après filtrage.
      const direct = alias?.some((a) => normaliser(a) === saisie);
      if (direct) return [{ sujet, q, r, score: 1 }].slice(0, max);
      if (!cherche.size) continue;
      const score = 3 * compte(q) + 2 * communs + Math.min(3, compte(r));
      if (score > 0) trouves.push({ sujet, q, r, score });
    }
  }
  return trouves.sort((a, b) => b.score - a.score).slice(0, max);
}
