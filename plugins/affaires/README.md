# affaires

Quatre **affaires** à acheter sur la Place avec les euros de la banque de l'entreprise (compte 512
de GloubiCompta). Une fois achetée, une affaire remplit sa caisse toute seule, même sans joueur
connecté (8 h de recette au plus) ; un joueur vient la vider (E) et la recette arrive à la banque.

| Affaire | Prix TTC | Recette | Entretien |
|---|---|---|---|
| 🍫 Distributeur de snacks | 1 000 € | 150 €/h | le recharger : il ne vend que 30 min après chaque recharge |
| ☎️ Cabine téléphonique payante | 4 000 € | 500 €/h | vandalisée une fois par heure en moyenne : la réparer |
| 🍲 Stand de soupe au gloubi | 8 000 € | 1 000 €/h | consomme 10 gloubis/s de la marmite (plugin `idle`) |
| 🪧 Panneau publicitaire géant | 15 000 € | 1 600 €/h | rien |

En compta : l'achat est `215 + 44566 / 512`, inscrit au registre des immobilisations (5 ans,
linéaire) grâce à l'événement `compta:immobiliser` ; chaque caisse vidée est une vente
`512 / 706 ou 707 + 44571`. Une relance de prestige remet tout en vente.

Réglages : `AFFAIRES` et `REGLES` dans `regles.ts`. Événements émis : `affaires:achat`,
`affaires:recette`. Points d'accroche utilisés : `compta:soldes`, `compta:enregistrer`,
`compta:immobiliser`, `idle:payer`.
