# syndicat

Quand au moins **deux joueurs sont en grève** (plugin `salaires`), le syndicat organise une **manif** :

- un cortège de manifestants à pancartes (« PAYEZ LES 421 ! », « NI DIEU NI DOTATION »…) tourne autour
  de la **table des négociations au drapeau rouge**, à gauche du service compta, en scandant des slogans ;
- le cortège **bloque le contrôleur fiscal** (point d'accroche `controleur-fiscal:barrage`) : il attend,
  râle, puis repart sans contrôler ;
- un joueur **qui n'est pas en grève** négocie à la table (touche **E**) :
  - **accorder la prime** : payée tout de suite par la banque et passée en compta
    (641 / 645 → 431 / 512), fin de la manif, trêve de 10 minutes ;
  - **refuser** : le mouvement se durcit (+4 manifestants, prime demandée +50 %).
- quand les grévistes sont payés (il en reste moins de deux), la manif se disperse d'elle-même.

Réglages : `REGLAGES` dans `regles.ts`. Événement serveur : `syndicat:manif` (début, refus, accord, dispersion).
