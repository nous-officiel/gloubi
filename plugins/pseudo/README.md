# pseudo

Changer de pseudo en jeu. **N** (ou un clic sur son nom, en haut à gauche) ouvre une petite fenêtre ;
Entrée valide, Échap annule. Le nouveau nom apparaît tout de suite chez tout le monde : au-dessus de
la tête (ce plugin affiche le nom des autres joueurs), dans le HUD, dans le chat (« 📛 Patate
s'appelle maintenant Zorg ») et dans les messages des autres plugins, qui lisent le composant `player`.
Le navigateur le garde pour les visites suivantes.

Refusé : vide, moins de 2 ou plus de 24 caractères, sans lettre ni chiffre, déjà porté par un joueur
connecté (sans tenir compte des accents, majuscules et ponctuation : « Zoé » = « zoe » = « Z.O.E »),
et plus d'un changement toutes les 10 s. Réglages dans `regles.ts`.

## Le pseudo, c'est aussi l'identité

Il n'y a pas de compte : plusieurs plugins rangent ce qu'ils gardent sous le pseudo. Deux événements
serveur pour suivre un changement :

- `pseudo:demande` `{ id, avant, apres, refus? }` : avant le changement ; mets `refus` pour l'empêcher.
- `pseudo:change` `{ id, avant, apres }` : après ; déplace ce que tu ranges sous `avant`.

`bestioles` s'en sert : le bestiaire suit le joueur, et un pseudo qui a déjà son bestiaire en base est
refusé (ce serait écraser celui de quelqu'un d'autre). La compta, elle, ne réécrit pas l'histoire : ce
qu'on doit à « Patate » (compte 421PATATE) reste à Patate, et « Zorg » repart avec un compte neuf.
