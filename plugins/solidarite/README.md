# solidarite

Pour ne plus rester coincé en grève quand il n'y a pas d'argent. Le piège (plugin `salaires`) : la
banque est vide, personne ne verse les salaires, on se met en grève, on traîne des pieds et on ne gagne
plus rien, et on ne sort de la grève qu'une fois payé. Deux portes de sortie :

- **L'activité partielle** (le revenu plancher). Toutes les 30 s, si la banque (512) n'a pas de quoi
  payer ce qu'on doit aux grévistes pour impayés, l'État verse directement à chacun 20 % de son dû
  (au moins 1 €) : `421NOM` au débit, `740` Subventions d'exploitation au crédit. Sans rien faire, un
  gréviste reprend le travail au bout de deux ou trois minutes. Si la banque peut payer, l'État ne
  verse rien : c'est aux comptables de jouer.
- **Le paiement en gloubis** (la solidarité). Un autre joueur, à moins de 3 m d'un gréviste pour
  impayés, appuie sur **P** : la marmite commune de Gloubi Idle paie tout ce qu'on lui doit, au cours du
  moment (paiement en nature : `421NOM` au débit, `701` + `44571` au crédit). Pas assez de gloubis :
  on paie ce qu'on peut.

C'est `salaires` qui constate le paiement et remet le gréviste au travail (il relit les 421 toutes les 3 s).
Les grèves spontanées (touche G) ne sont pas concernées.

Réglages : `REGLAGES` dans `regles.ts`. Le prélèvement dans la marmite passe par les points d'accroche
`idle:prelever` et `idle:rendre` du plugin `idle`.
