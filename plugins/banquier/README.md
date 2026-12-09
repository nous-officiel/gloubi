# banquier

La Banque gloubique veille sur le compte **512**.

- **Découvert** : après 30 s dans le rouge, un banquier en haut-de-forme (monocle, sac d'écus) arrive par
  l'est jusqu'à son guichet, derrière les bureaux de la compta. Il propose un **prêt** : le découvert
  + 1 000 €, arrondi aux 500 € supérieurs.
- **Touche E** près de lui : l'offre, avec le **tableau d'emprunt** (6 échéances à annuités constantes,
  3 % par échéance, une toutes les 5 minutes).
  - **Signer** : 512 / 164 en compta, puis chaque échéance est prélevée (164 + 661 / 512) si le compte est
    assez approvisionné. Sinon, rejet et 20 € de frais (627).
  - **Refuser** (ou ne rien dire pendant 90 s) : il repasse 3 minutes plus tard.
- **La saisie** : au 2e refus, ou après 2 échéances rejetées, l'huissier emporte les **ordinateurs de la
  compta**. Les écrans passent au rouge « SAISI » et plus personne ne peut saisir d'écriture pendant
  4 minutes. Le matériel éteint la dette (164 ou 512 / 775), avec 300 € de frais d'huissier (622).
  Ensuite, on **rachète** les ordinateurs à la banque (2183 / 512, valeur + 10 %)… et le découvert revient.
- En haut à droite : le capital restant dû, la prochaine échéance, les rejets, ou le compte à rebours de la saisie.

Réglages : `REGLAGES` dans `emprunt.ts`. Composants `banquier` et `agence`, événement `banquier:operation`
(voir `types.ts`). La compta est lue et écrite par `compta:soldes` et `compta:enregistrer` ; la saisie passe
par le composant `ordinateur` (logiciel `"saisi"`), que la compta sait afficher et bloquer.
