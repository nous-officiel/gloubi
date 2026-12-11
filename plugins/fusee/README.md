# fusee : le Centre spatial gloubique

Une île au nord-est de la Place (passerelle depuis la Place), avec un pas de tir, une tour, des
réservoirs, un bâtiment de contrôle, un grand écran de télémétrie et un **pupitre** (touche **E**).

## Jouer

1. Au pupitre, **E** ouvre le centre de contrôle.
2. **Conception** : pars d'un modèle (Gloubi 9, Ariane Gloubi, Gros Gloubi, Fusée de jardin) ou
   compose ta fusée étage par étage : moteur, nombre de moteurs, tonnes d'ergols, diamètre.
   Ajoute la charge utile, la coiffe et le plan de vol (orbite visée, bascule, limite en g).
   Le bilan se met à jour en direct : Δv (Tsiolkovski), poussée/poids, temps de combustion, prix.
3. **Contrats** : des clients veulent mettre un satellite (masse, altitude) en orbite contre une prime.
4. **Vol** : choisis un contrat (ou un vol d'essai), **LANCER**. Compte à rebours, puis télémétrie,
   courbes, profil, vue orbitale, journal de bord. Accélère le temps (×1 à ×100).
   **Abandon** : arrête le compte à rebours, ou détruit la fusée en vol.
5. Pendant un vol, **V** (n'importe où) : la caméra suit la fusée. Encore **V** : retour au joueur.

## Les succès (`succes.ts`)

19 écussons de mission, en bronze, argent et or, dont deux secrets : premier décollage, ligne de
Kármán, première orbite, contrats honorés, 50 puis 100 tonnes en orbite, orbite au-dessus de
1 000 km, fusée à moins de 5 000 €, orbite après trois échecs, mais aussi les ratés (explosion,
fusée clouée au sol, sauvegarde en vol).

- Ils sont **au joueur** : rangés sous son compte (`succes:<compte>`), ils ne s'effacent jamais, pas
  même à la relance de prestige. C'est celui qui appuie sur LANCER qui les gagne (et celui qui
  déclenche la sauvegarde, pour « Le doigt sur le bouton rouge »).
- Quand on en gagne un : une carte « succès débloqué » avec son écusson, un son, une gerbe
  d'étincelles sur le joueur (visible de tous) et une ligne dans le chat.
- On les retrouve dans l'onglet **🏅 Succès** du pupitre (avec l'avancement des compteurs) et sur le
  **mur des écussons**, sous le grand écran de l'île (chacun y voit les siens).
- Pour en ajouter un : une ligne dans `SUCCES`, et sa condition dans `auDecollage` ou `aLaFin`.

Le programme spatial compte aussi pour la carte : l'objectif « Honorer un contrat spatial »
(un contrat de plus par prestige) est déclaré au plugin progression.

## Le simulateur (`physique.ts`, pur et testé)

Terre en rotation (2D, plan équatorial), gravité en 1/r², atmosphère standard US 1976, traînée avec
Cd fonction du Mach, Isp qui varie avec la pression, intégration RK4 au pas de 50 ms. Guidage :
montée verticale, bascule, virage gravitationnel, puis guidage en boucle fermée vers l'orbite visée
et coupure quand le périgée est atteint. Max-Q, largage de coiffe à 100 km, séparations, limite en g
(gaz réduits), pannes moteur aléatoires (les poudres explosent), rupture structurelle (pression
dynamique, accélération), clouée au sol si la poussée ne suffit pas. Fusées et moteurs ont des noms
inventés.

## La compta

Tout passe par `compta:enregistrer` (rien n'est écrit si le plugin compta est absent) :

| Quand | Écriture |
|---|---|
| Lancement (achat du lanceur) | 604 + 44566 / 512 |
| Contrat honoré | 512 / 706 + 44571 |
| Contrat raté | 6711 (pénalité, 10 % de la prime) / 512 |

Une fusée coûte cher : le découvert fait venir le banquier. Une fusée payée reste payée si on
interrompt le compte à rebours ; la changer avant de la lancer la met à la casse.

## Pour les autres plugins

- Composant `centreSpatial` (état de la mission, position de la fusée), `tuyere` (flammes).
- Événements serveur `fusee:lancement` et `fusee:resultat`.
- `REGLAGES` (dans `contrats.ts`, réexporté par `server.ts`) : prix, pénalité, tolérance, nombre de contrats.
