# pieton

En bas, on marche. Sur les îles flottantes, un joueur est un peep (plugin `peeps`) : il roule sur
sa grosse tête. Quand il descend et approche du sol de l'Île Sauvage, il se change, dans un
« pouf », en **piéton** : l'inverse du peep, un gros corps rond et une petite tête, debout, qui
marche, court et saute. Remonté sur les îles (Rayon du phare, réapparition), il redevient un peep.

## Comment c'est fait

- `regles.ts` : quand est-on piéton (hauteurs, distance au sol), testé dans `pieton.test.ts`.
- `server.ts` : décide à chaque pas, pose le composant `pieton` sur le joueur, range son pantin
  (`peep.pantin = false`, voir `plugins/peeps/types.ts`) et prévient les clients (« pouf »).
- `client.ts` : dessine `assets/pieton.glb` debout sur la boule du joueur, tourné vers où il va,
  avec une ombre ronde sous lui et de la poussière à l'atterrissage.
- `gestes.ts` : ses animations. Le modèle n'en a aucune : chaque pose est calculée os par os
  d'après ce qu'il fait (repos, marche, course, saut, chute, atterrissage, parachute).

Le corps physique ne change pas : c'est toujours la boule du joueur, pilotée par `movement` et
`physics` (même vitesse, même saut, même prédiction, mêmes portes). Le ventre du piéton a la
taille de cette boule ; on ne la voit simplement plus rouler.

## Régler

- Où l'on se change : `SOL_PROCHE`, `SOUS_LES_ILES`, `REMONTE` dans `regles.ts`.
- Sa taille : `ECHELLE` dans `client.ts` (1,43 m ; le peep debout en fait 1,75).
- Ses gestes : `gestes.ts`. Pour un autre modèle : un `.glb` riggé, les noms de ses os dans `OS`.
