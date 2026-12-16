export const slogan = "L’application de rencontres approuvée par absolument personne.";

// 48 bits pour la saisie manuelle, uniquement pendant les trois minutes du scan.
export const longueurCode = 12;

export interface Profil {
  nom: string;
  portrait: string;
  bio: string;
  question: string;
  choix: [string, string][];
}

export const profils: Profil[] = [
  {
    nom: "Ghislaine, 42", portrait: "👩‍💼", bio: "J’aime les hommes qui se déclarent. Avant le 31 mai.",
    question: "On partage quelque chose ?",
    choix: [["Un dessert", "Super. Je prends ta part fiscale."], ["Mes sentiments", "En brut ou en net ?"]],
  },
  {
    nom: "Vanessa, 31", portrait: "🐌", bio: "Propriétaire. Maison sur le dos. Mobilité réduite mais certaine.",
    question: "Je suis en bas de chez toi. Tu descends ?",
    choix: [["J’arrive", "Attends, j’ai encore le paillasson à traverser."], ["Monte !", "D’accord. À jeudi."]],
  },
  {
    nom: "Patricia, 45", portrait: "🦆", bio: "Je connais un petit coin. Et un deuxième.",
    question: "Coin ?",
    choix: [["Coin.", "Coin coin. C’est officiel."], ["Coin coin.", "Doucement, on vient de se rencontrer."]],
  },
  {
    nom: "Robert, 53", portrait: "🧑‍💼", bio: "J’ai quitté mon ex pour me consacrer à ma pyramide.",
    question: "Tu crois au coup de foudre ?",
    choix: [["Oui", "Formidable. Tu connais trois amis qui y croient aussi ?"], ["Non", "Ça tombe bien, je vends des paratonnerres."]],
  },
  {
    nom: "Chantal, 38", portrait: "💐", bio: "Je laisse rarement les gens indifférents. Surtout sous le vent.",
    question: "Tu m’as reconnue sur la Place ?",
    choix: [["Au parfum", "C’est du N° 2."], ["Aux fleurs", "C’est pour couvrir le reste."]],
  },
  {
    nom: "Cindy, 28", portrait: "👩‍🚀", bio: "À 384 400 km. J’ai mis « autour de moi » et ça a pris large.",
    question: "Tu passes me chercher ?",
    choix: [["J’ai une fusée", "Tu peux te garer derrière la Lune. Devant c’est payant."], ["J’ai une santiag", "Mets deux paires de chaussettes."]],
  },
  {
    nom: "Morgane, 187", portrait: "👻", bio: "J’ai fait le deuil de ma relation. Mon ex aussi, il était à la cérémonie.",
    question: "Ça te dit une soirée à deux ?",
    choix: [["Aux chandelles", "Bonne idée, je ramène la table qui tourne."], ["Au cinéma", "Prends une seule place. Je traverse."]],
  },
  {
    nom: "René, 34", portrait: "🤖", bio: "Humain vérifié. Deux genoux. Une température tout à fait réglementaire.",
    question: "Quel est ton petit plaisir humain ?",
    choix: [["Dormir", "Moi aussi. Surtout en mode avion."], ["Respirer", "Excellent choix. Je le note pour ma prochaine mise à jour."]],
  },
  {
    nom: "Monique, 56", portrait: "👩‍🌾", bio: "Cherche une épaule solide. Deux si possible. Sac de 25 kg.",
    question: "Tu veux rencontrer ma moitié ?",
    choix: [["Tu es mariée ?", "Je parle de ma moitié de champ. L’autre est déjà labourée."], ["Avec joie", "Parfait, elle fait douze hectares."]],
  },
  {
    nom: "Baguettine, 32", portrait: "🥖", bio: "Papa dirige un orchestre. Chez nous, même les silences sont notés.",
    question: "Tu joues d’un instrument ?",
    choix: [["Du triangle", "Papa veut savoir si tu es libre les trois côtés."], ["Du pipeau", "Enfin quelqu’un qui peut parler à mon banquier."]],
  },
];
