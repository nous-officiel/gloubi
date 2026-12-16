# bueno-bank

La **Bueno Bank** : un bâtiment à colonnes (fronton, dôme orange, enseigne) sur l'île au sud de la
Place, à la place de l'ancienne Fosse à Balles. L'île et son pont restent dans `archipel` ; le
bâtiment, le banquier et le coffre-fort sont ici.

- **E près du banquier** (derrière le guichet) : le guichet, en cinq onglets.
  - **B$** : 1 bueno dollar = 1 €, payé par la banque de l'entreprise (compte 512 de GloubiCompta,
    écriture 6257 Réceptions / 512). Refusé si la banque n'a pas de quoi.
  - **Coffre** (aussi E devant le vieux coffre-fort du fond) : les snacks, aux prix de la vraie
    Bueno Bank (Bueno 1 B$, KitKat 0,60…). Stock partagé de 10 de chaque. Il ne se remplit pas tout seul :
    « Payer le réassort » le remplit, chaque snack manquant à son prix en € (168 € depuis vide), pris à
    la banque de l'entreprise (écriture 607 Achats de marchandises / 512).
  - **Repas** : payer un repas au banquier (5 €, pris à la banque) rapporte 7 B$. Il digère 30 minutes.
  - **Prêt** : 10, 50 ou 100 B$ versés tout de suite sur le compte du joueur, et un chèque de -X B$.
    L'encaisser retire X B$ de son compte (le remboursement). 3 chèques max.
  - **Sac** : les snacks achetés ; « Manger » l'annonce à tout le monde.
- **Le Grand Jeûne** : le coffre part vide (une fois, au premier démarrage de cette version : drapeau
  `videAuDepart`), et redevient vide quand le dernier snack sort. Un cortège de 8 manifestants
  tourne devant les marches avec des pancartes (« COFFRE VIDE DEPUIS X JOURS », X compté depuis que le
  coffre s'est vidé dans le jeu), scande des slogans (bandeau en bas de l'écran, près de la banque),
  une banderole rouge s'accroche aux colonnes, le banquier déprime. Fin au réassort.
  Le but : faire passer le message que la vraie Bueno Bank du bureau est vide.
- **La quête des snacks perdus** (onglet Quête du guichet) : pendant le jeûne, 14 snacks sont posés au
  hasard (au plus 3 sur l'archipel, le reste sur l'Île Sauvage). L'endroit est vérifié par des rayons de
  la physique : sol nu au bon niveau, rien au-dessus ni à moins de 0,8 m (ni arbre, ni toit, ni rocher),
  hors de l'eau. On les ramasse en passant dessus (rangés sous le compte), on les rend au banquier ; à
  30 rendus (tous joueurs confondus), le coffre est rempli et le jeûne s'arrête. Réglages : `QUETE`.
- **La pétition** : E au pupitre sous le portique (à gauche de la porte). Une signature par compte, avec
  un mot facultatif ; on peut la mettre à jour ou la retirer. « Imprimer la pétition » l'ouvre en page
  imprimable (ou la télécharge en .html) pour l'afficher en vrai. Texte de la pétition : `PETITION`.
- B$, sac et chèques sont rangés sous le compte du joueur (`compte:<compte>`).

Les trois monnaies du jeu : l'**euro** (la banque de l'entreprise, dans GloubiCompta), le **gloubi
coin** (frappé avec 100 gloubis dans Gloubi Idle, vendu contre des euros) et le **bueno dollar**
(acheté ici avec des euros). Les gloubis eux-mêmes ne s'échangent pas à la Bueno Bank.

Réglages : `REGLES`, `SNACKS`, `MANIF`, `SLOGANS_JEUNE`, `CHANTS_JEUNE` et `PETITION` dans `regles.ts`.
Composants : `buenoJeune` (depuis quand le coffre est vide, signatures) et `pancarteBueno`. Points d'accroche utilisés : `compta:soldes` et
`compta:enregistrer`.
