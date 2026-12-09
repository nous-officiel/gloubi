# interieurs

Meuble les maisons de l'Île Sauvage : cuisine au fond à gauche, table et chaises (l'île y pose
un butin), coin salon à droite, chambre (à l'étage s'il y en a un). Un peu de hasard par maison :
fauteuil, plantes, tapis, objet sur la table. Tout est dans `server.ts`.

Le plugin écoute `ile-sauvage:maison` (voir `plugins/ile-sauvage/types.ts`). S'il est éteint,
l'île remet ses meubles d'avant.

## Les modèles

Ils viennent du pack gratuit **Cozy Interiors + Builder** de **SENDU**
(<https://sendudev.itch.io/cozy-interiors>), version 1.2.1, convertis en .glb avec la palette
« Honey ». Les tailles sont dans `catalogue.ts`.

**Licence de ces fichiers.** Ils ne sont pas en CC0, à la différence de ceux de `pnpm asset`.
La licence du pack permet de les utiliser, changés ou non, dans un jeu fini, et gloubi en est un.
Elle interdit de les redistribuer **seuls** (comme pack d'assets, modèle de projet ou contenu
source) et de s'en servir pour entraîner un modèle d'IA. Donc : ne les copie pas hors de gloubi.
Pour un autre projet, télécharge le pack (gratuit) sur la page de l'auteur.

## Ajouter un meuble du pack

Le pack contient 339 modèles (chambre, cuisine, salon, boulangerie, café, bureau, salle de bain,
chambre d'enfant, murs et sols) et 6 personnages animés. On ne met ici que ceux qu'un plugin
utilise.

1. Télécharge le pack sur itch.io (« Models for any engine (FBX and glTF) »).
2. Convertis le FBX avec `outils/convertir.mjs` (mode d'emploi en tête du fichier) vers
   `assets/<Piece>_<Nom>.glb`, sans le préfixe `CI_`.
3. Ajoute sa taille (affichée par le script) dans `catalogue.ts`, puis utilise-le dans
   `server.ts` avec `meuble(...)`. Côté client, rien à faire : il est annoncé sous le nom
   `cozy/<Piece>_<Nom>` (composant `modele` du plugin render).
