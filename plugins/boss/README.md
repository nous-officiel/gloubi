# Boss

Des boss de groupe **instanciés**, dont la puissance dépend du nombre de joueurs enfermés avec eux.
Ce plugin est le **socle commun** (bâtiment, pupitre, salles, multiplicateur, morts, butin) ; chaque
boss est une **espèce** dans son propre plugin. La première : [`plugins/maestro/`](../maestro/), le
Maestro Baguette, une baguette de pain de 9 m qui se prend pour un chef d'orchestre.

Idées décidées à l'oral le 9 décembre 2026. Les chiffres sont un premier jet à régler en jouant.

## Comment ça se joue

1. **Le hall.** Chaque espèce a son bâtiment sur l'Île Sauvage (le Maestro : l'Opéra,
   à 100 m du centre). On s'y retrouve, et c'est là qu'on décide d'y aller.
2. **Le pupitre.** N'importe qui s'y place et **maintient E** pendant 12 s : une jauge visible par
   tout le hall. Pendant ce temps, les autres peuvent encore entrer. Annulé si le chef lâche E,
   quitte le pupitre ou meurt ; un coup encaissé n'annule pas.
3. **Les portes se ferment** sur tous ceux qui sont dans le hall. Le groupe est emmené dans **sa
   copie de la salle** (3 salles par boss, donc trois groupes à la fois). Le multiplicateur est fixé
   là et ne baisse plus.
4. **Mort** dans la salle : on devient un **fantôme dans les gradins**. Chaque fantôme ajoute
   +15 % aux dégâts des vivants (le public encourage) et ne peut blesser personne. Les **miettes
   magiques** lâchées par le boss ressuscitent un fantôme.
5. **Relâche** : plus personne debout pendant 30 s, le boss se rassoit et l'instance se libère.
   Une **sortie de secours** (anneau vert, au sol et dans les gradins) ramène au hall : rester
   dessus 2 s.
6. **Victoire** : le butin tombe sur la scène, les fantômes reviennent, puis tout le monde rentre au
   hall après une minute. Le record (plus gros multiplicateur battu) s'affiche au pupitre.

## Les chiffres

- **Multiplicateur** (`regles.ts`), réglé pour 3 joueurs : `m(n) = (1 + 0,6 × (n − 1)) / 2,2`.

  | joueurs | 1 | 2 | 3 | 4 | 5 | 10 |
  |---|---|---|---|---|---|---|
  | multiplicateur | ×0,45 | ×0,73 | ×1 | ×1,27 | ×1,55 | ×2,91 |

  Il multiplie la **vie** du boss ; ses coups font les mêmes dégâts, mais il attaque plus vite et
  lance plus de projectiles quand il monte. Pourquoi ces chiffres : presque aucun jeu ne compte un
  boss entier par joueur en plus ; ils ajoutent 35 à 60 % de vie par joueur (Diablo II `(n+1)/2`,
  Elden Ring +60 %, Monster Hunter ×1,5 puis ×2,2-2,6, Terraria +35 %). À plusieurs, on se gêne.
- **Butin** : un budget de `12 × m` points, dépensé en objets communs du combat (soin, munitions,
  armes) selon leur rareté (commune 1, rare 2, épique 4, unique 8 : `RARETES` dans
  `plugins/combat/armes.ts`). Soit beaucoup de petits objets, soit peu de bons (au hasard). Avant
  cela, avec une chance de `min(85 %, 30 % × m)`, un **objet unique** du boss.

## Ajouter un boss

Un plugin qui dépend de `boss` et déclare son espèce à son `setup` (voir `types.ts`, et
`plugins/maestro/server.ts` pour un exemple complet) :

```ts
ctx.emit("boss:espece", {
  id: "dragon",
  espece: {
    nom: "Le Dragon Comptable",
    lieu: { x: 120, z: 40, rot: 0, nom: "La Caverne", couleur: "#5a4a3a", accent: "#ff6a00" },
    pv: 5000, // à ×1
    corps: { diametre: 3, hauteur: 6 },
    uniques: ["arbalete"], // armes ou atours du plugin combat
    debut(r) { r.dire("Qui ose ?"); },
    tick(r, dt) { /* bouger le boss (son transform), attaquer avec combat:degats… */ },
    ko(r) { return true; }, // false : il se relève (rends-lui des pv)
  },
});
```

Le socle s'occupe du bâtiment, de la salle, des joueurs, de la vie (composant `vie` du combat), du
butin et du retour au hall. L'espèce fait bouger son boss, l'attaque, et le dessine côté client
(le socle ne lui donne pas de forme : lire le composant `boss` et `ctx.pose`). Ce que la
représentation lui offre : `r.vivants()`, `r.fantomes()`, `r.dire()`, `r.gravite()`,
`r.miettes()`, `r.annonce()`, `r.centre`, `r.demi`, `r.mult`.

## Les objets uniques du Maestro (plugin combat)

| Objet | Sorte | Effet |
|---|---|---|
| Baguette du Maestro | `baguette`, arme à distance | des notes qui explosent ; plus on enchaîne les tirs sans être touché, plus elle frappe fort |
| Violon Fantôme | `violon`, mêlée | ralentit ce qu'il touche |
| Cape du Rideau | `cape`, atour | protège ; quelques instants sans dégâts après un coup |
| Diapason Brisé | `diapason`, objet | une onde qui repousse les ennemis proches et soigne les alliés |

## Ce qui a changé ailleurs

- `physics` : `body.gravity`, une pesanteur par corps (serveur et prédiction).
- `combat` : les raretés, des armes uniques et des atours (`sac.atours`) ; un nom pour la vie des
  entités qui ne sont pas des joueurs (`vie.nom`, montré quand elles tuent) ; `vie` en int32 ;
  les événements `combat:ko`, `combat:reapparition`, `combat:ramasse` ; une téléportation n'est
  plus prise pour une chute.

## Encore ouvert

1. **Les chiffres** : jauge, vie de base, chance d'unique, bonus du public. À régler en jouant.
2. **La gravité vers un mur** : écartée (les pantins ne s'y tiennent pas). Le Maestro fait flotter,
   puis tomber au plafond, puis alterne (« furioso »).
3. **Le monde souterrain** d'une autre IA : quand il arrivera avec son butin, brancher ses objets
   sur `RARETES` (une table de correspondance si ses raretés diffèrent).
4. **L'instanciation** est une copie de la salle à d'autres coordonnées : tous les clients
   reçoivent toutes les entités. Tant que le cœur n'envoie pas seulement les entités proches, une
   salle coûte un peu à tout le monde.
5. **La fausse mort** : au bis, le Maestro repart à 60 % de sa vie, avec le même multiplicateur.
