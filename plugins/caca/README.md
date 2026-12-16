# caca

Un gros caca (plus de 4 m) trône sur la Place, en (-3, -10.5), à quelques pas au sud de l'endroit où l'on
apparaît. Quatre boudins empilés, une pointe tortillée, deux yeux et un sourire tournés vers le
spawn. Des mouches tournent autour, il fume vert, et une pancarte compte combien de fois on a
marché dedans (gardé en stockage : le compteur survit aux redémarrages).

- **On peut grimper dessus** : chaque étage est un cylindre immobile (plugin physics).
- **Qui le touche pue 30 s** (composant `pue` sur le joueur) : mouches, fumet, badge à l'écran,
  et un « PROUT ! » pour tout le monde.
- **La puanteur se refile** : coller un joueur (< 1,4 m) quand on pue lui en passe la moitié.

## Gros Minet, le chat géant

Un chat roux de 3 m se promène sur la Place. **Toutes les heures** (heure réelle : serveur éteint,
il rattrape au redémarrage), il choisit un coin libre, s'accroupit et laisse une crotte. Les crottes
restent (stockage) tant qu'on ne les nettoie pas : sans entretien, la Place se couvre, sans limite : une
fois pleine, il les fait les unes sur les autres.

- **R** brosse la crotte la plus proche à moins de 2,2 m (de plus loin qu'on ne marche dedans) :
  trois coups, elle rétrécit, puis disparaît. Le compte de chaque joueur est gardé (`nettoyes:<compte>`).
- Marcher dans une crotte fait puer, comme le gros caca.
- Un panneau en bas de l'écran (sur la Place) : crottes, minutes avant la prochaine, ou l'astuce R.
- Pour les autres plugins : composants `chatGeant` et `crotte`, événements `caca:plop` et `caca:nettoye`.

Fichiers : `forme.ts` (place, étages, règles, pur et testé), `server.ts` (construction, détection,
puanteur), `client.ts` (mouches, fumets, pancarte, son, interface), `chat.ts` (le chat et ses crottes :
réglages, forme, règles, pur et testé), `minet.ts` et `minet-client.ts` (le chat, serveur et client).

Pour les autres plugins : l'événement serveur `caca:marche { id, total }`, et le composant `pue`.
