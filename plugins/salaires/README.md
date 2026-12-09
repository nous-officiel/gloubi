# salaires

Chaque joueur connecté est un salarié de Gloubi SARL, payé à la minute de présence.

- **La paie** tombe toutes les 5 minutes et part en compta (journal OD, pièce `PAIE000n`) :
  641 salaires bruts et 645 cotisations patronales au débit, 431 Sécurité sociale et `421NOM`
  (net dû à chaque joueur) au crédit. Chacun reçoit son **bulletin de paie** à l'écran.
- **Les comptables versent les salaires** dans GloubiCompta : onglet Saisie, assistant
  « Versement de salaire », compte `421NOM`, montant dû (421 au débit, 512 au crédit).
- **La grève** : si on doit à un joueur plus que sa dernière paie (donc au moins une paie
  impayée), il se met en grève. Annonce pour tout le monde, pancarte « ✊ EN GRÈVE » au-dessus de
  lui, il avance deux fois moins vite et ne gagne plus rien. Payé, il reprend le travail.
- **La touche G** : grève spontanée, quand on veut (même règle : pancarte, ralenti, pas de salaire).
  G à nouveau pour reprendre le travail… sauf pendant une grève pour impayés : là, il faut être payé.

En bas de l'écran, chaque joueur voit en permanence son salaire en cours, le temps avant la prochaine
paie, son cumul et ce qu'on lui doit. Deux grévistes ou plus ? Voir le plugin `syndicat` (manif).

Le salarié est retrouvé par son **nom** : même pseudo, même compte 421, même cumul.

Réglages (`REGLAGES` dans `server.ts`) : période, taux à la minute (0,50 € brut), cotisations
(22 % salariales, 42 % patronales), ralentissement des grévistes.

Pour les autres plugins : le composant `salarie { brutCumule, du, greve }` sur chaque joueur, et les
événements serveur `salaires:paie` et `salaires:greve` (voir `types.ts`).
