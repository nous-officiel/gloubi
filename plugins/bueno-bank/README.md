# bueno-bank

La **Bueno Bank** : un bâtiment à colonnes (fronton, dôme orange, enseigne) sur l'île au sud de la
Place, à la place de l'ancienne Fosse à Balles. L'île et son pont restent dans `archipel` ; le
bâtiment, le banquier et le coffre-fort sont ici.

- **E près du banquier** (derrière le guichet) : le guichet, en cinq onglets.
  - **B$** : 1 bueno dollar = 1 €, payé par la banque de l'entreprise (compte 512 de GloubiCompta,
    écriture 6257 Réceptions / 512). Refusé si la banque n'a pas de quoi.
  - **Coffre** (aussi E devant le vieux coffre-fort du fond) : les snacks, aux prix de la vraie
    Bueno Bank (Bueno 1 B$, KitKat 0,60…). Stock partagé de 10, +1 de chaque toutes les 2 minutes.
  - **Repas** : payer un repas au banquier (5 €, pris à la banque) rapporte 7 B$. Il digère 30 minutes.
  - **Prêt** : 10, 50 ou 100 B$ versés tout de suite sur le compte du joueur, et un chèque de -X B$.
    L'encaisser retire X B$ de son compte (le remboursement). 3 chèques max.
  - **Sac** : les snacks achetés ; « Manger » l'annonce à tout le monde.
- B$, sac et chèques sont rangés sous le compte du joueur (`compte:<compte>`).

Les trois monnaies du jeu : l'**euro** (la banque de l'entreprise, dans GloubiCompta), le **gloubi
coin** (frappé avec 100 gloubis dans Gloubi Idle, vendu contre des euros) et le **bueno dollar**
(acheté ici avec des euros). Les gloubis eux-mêmes ne s'échangent pas à la Bueno Bank.

Réglages : `REGLES` et `SNACKS` dans `regles.ts`. Points d'accroche utilisés : `compta:soldes` et
`compta:enregistrer`.
