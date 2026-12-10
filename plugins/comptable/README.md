# comptable : le Cabinet Bilan & Associés

Au début, personne ne sait tenir GloubiCompta : on saisit n'importe quoi, on oublie la TVA, on
range tout au 471, et l'inspectrice des impôts colle des amendes. Quand la société a de l'argent,
on peut payer quelqu'un pour s'en occuper.

## Jouer

- Le kiosque du cabinet est à gauche des bureaux de la compta : **E** pour l'ouvrir.
- **Embaucher Gisèle Bilan** demande au moins 2 000 € au compte 512.
- Ses honoraires sont de 250 € HT (300 € TTC). Elle les facture à l'embauche, puis toutes les 5 minutes, avec l'écriture 622 + 44566 / 512.
- Une facture qu'on ne peut pas payer reste impayée. Au bout de deux, elle démissionne.
- Elle s'installe au poste de gauche. Toutes les 45 secondes, elle passe sur les comptes et régularise ce que le contrôleur reprocherait :
  - TVA liquidée et reversée (44551 / 512) ;
  - compte d'attente 471 soldé en charges (658) ou produits (758) divers ;
  - amendes payées (447 / 512) ;
  - dotations aux amortissements et clôture des exercices terminés.
- Elle ne fait pas de miracles : un découvert reste un découvert. Si le banquier a saisi les ordinateurs, elle ne peut rien saisir non plus.
- On peut se séparer d'elle au kiosque.

## Pour les autres plugins

- Le travail passe par les points d'accroche de la compta : `compta:audit` pour savoir quoi faire, `compta:regulariser` pour le faire, `compta:enregistrer` pour les honoraires.
- Composants :
  - `cabinet` : embauchée ou non, prochaine facture, tâches faites, impayés, solde du 512 ;
  - `comptable` : la bulle de dialogue.
- Événement serveur `comptable:action`.
- `REGLAGES` (dans `regles.ts`) : seuil d'embauche, honoraires, période, rythme des passages, impayés tolérés.
