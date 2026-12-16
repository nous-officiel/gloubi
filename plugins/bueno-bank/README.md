# bueno-bank

La **Bueno Bank** : un bâtiment à colonnes (fronton, dôme orange, enseigne) sur l'île au sud de la
Place, à la place de l'ancienne Fosse à Balles. L'île et son pont restent dans `archipel` ; le
bâtiment, le banquier et le coffre-fort sont ici.

- **E près du banquier** (derrière le guichet) : le guichet, en cinq onglets.
  - **B$** : 1 bueno dollar = 1 € = `cours` gloubis, pris dans la marmite commune (plugin `idle`).
  - **Coffre** (aussi E devant le vieux coffre-fort du fond) : les snacks, aux prix de la vraie
    Bueno Bank (Bueno 1 B$, KitKat 0,60…). Stock partagé de 10, +1 de chaque toutes les 2 minutes.
  - **Repas** : payer un repas au banquier (5 € de gloubis) rapporte 7 B$. Il digère 30 minutes.
  - **Prêt** : 1 000, 10 000 ou 100 000 gloubis versés tout de suite dans la marmite, et un chèque
    de -X gloubis. L'encaisser retire X gloubis de la marmite (le remboursement). 3 chèques max.
  - **Sac** : les snacks achetés ; « Manger » l'annonce à tout le monde.
- B$, sac et chèques sont rangés sous le compte du joueur (`compte:<compte>`).

Réglages : `REGLES` et `SNACKS` dans `regles.ts`. Points d'accroche utilisés : `idle:cours`,
`idle:payer` (ajoutés à `idle` pour l'occasion) et `idle:rendre`.
