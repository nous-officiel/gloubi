# Progression : objectifs de la carte et prestige

Idée de Simon (10 décembre 2026) : des objectifs **communs à toute la carte**, qu'un joueur remplit
pour tout le monde. À 100 %, un **bouton physique** sort sur l'Île Céleste : y rester 3 s relance la
partie pour tout le monde avec **un niveau de prestige de plus**, et tout devient plus dur.

## Comment ça se joue

- Touche **O** (ou clic sur le badge à gauche) : la liste des objectifs, qui les a faits, où on en est.
- Un objectif terminé s'annonce chez tout le monde.
- Sur l'Île Céleste, un socle et un panneau montrent le pourcentage. À 100 %, le bouton rouge sort.
- **Le ciel** (idée de Simon, 10 décembre 2026) : lever la caméra (jusqu'au zénith) montre une
  constellation par objectif, en couronne tout autour de l'horizon, titre dessous. Ses traits
  s'allument dans l'ordre avec l'avancement. Le jour, trait bleu nuit et or ; la nuit, or lumineux.
  Éclat quand un objectif tombe ; à 100 %, tout pulse et un rayon descend sur l'Île Céleste ; une
  petite étoile par prestige tourne au-dessus de l'île. Code : `ciel.ts`.
- La **relance** : objectifs à zéro, prestige + 1, tout le monde revient sur la Place (sauf ceux
  enfermés avec un boss), et **tout repart de zéro** : marmite du clicker (essence comprise), livre
  comptable (la société garde son nom), prêt et saisie du banquier, paie, compteurs du contrôleur,
  du syndicat et du standard, records des boss et des exploits. Le chat reste.

## La difficulté

`difficulte = 1 + 0,5 × prestige`. Aujourd'hui :

- les joueurs encaissent +25 % de dégâts par prestige (ici, sur `combat:degats`) ;
- les boss ont `pv × difficulte` (plugin boss) ;
- certaines cibles montent avec le prestige (standard, trésorerie, gloubis ×10 par prestige).

## Les objectifs de départ

| Plugin | Objectif |
|---|---|
| boss (une par espèce) | Vaincre le Maestro Baguette |
| archipel | Sommet de la Tour du Vertige ; poser le pied sur l'Île Céleste |
| ile-sauvage | Remonter par le Rayon du phare |
| idle | 1 000 000 gloubis produits (×10 par prestige) ; vendre des gloubi coins à la compta |
| standard-telephonique | Patcher 15 appels (× (1 + prestige)) |
| compta | 1 000 € au compte 512 (× (1 + prestige)) |
| controleur-fiscal | Un contrôle fiscal sans amende |
| fusee | Honorer un contrat spatial (× (1 + prestige)) |

## Ajouter un objectif

Voir la recette « Un objectif de la carte » dans `docs/recettes.md`. En bref : écouter
`progression:declarer` pour pousser ses objectifs, émettre `progression:avance`, et effacer son
état de partie sur `progression:relance`. Donne-lui un `dessin` (chemin SVG au trait dans un carré
100 × 100, chaque `M` commence un trait, dans l'ordre où il se trace) : c'est sa constellation dans
le ciel. Sans dessin, une étoile. Un objectif déclaré par un plugin éteint disparaît de la
liste au redémarrage suivant (il ne bloque pas le 100 %).
