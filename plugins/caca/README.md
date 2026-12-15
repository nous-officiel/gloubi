# caca

Un gros caca (plus de 4 m) trône sur la Place, en (-3, -10.5), à quelques pas au sud de l'endroit où l'on
apparaît. Quatre boudins empilés, une pointe tortillée, deux yeux et un sourire tournés vers le
spawn. Des mouches tournent autour, il fume vert, et une pancarte compte combien de fois on a
marché dedans (gardé en stockage : le compteur survit aux redémarrages).

- **On peut grimper dessus** : chaque étage est un cylindre immobile (plugin physics).
- **Qui le touche pue 30 s** (composant `pue` sur le joueur) : mouches, fumet, badge à l'écran,
  et un « PROUT ! » pour tout le monde.
- **La puanteur se refile** : coller un joueur (< 1,4 m) quand on pue lui en passe la moitié.

Fichiers : `forme.ts` (place, étages, règles, pur et testé), `server.ts` (construction, détection,
puanteur), `client.ts` (mouches, fumets, pancarte, son, interface).

Pour les autres plugins : l'événement serveur `caca:marche { id, total }`, et le composant `pue`.
