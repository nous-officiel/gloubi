# peeps

Chaque joueur est un Wobbly Peep : il **roule sur sa grosse tête** (une sphère physique parfaite,
c'est l'entité du joueur) et son petit corps est un **pantin** (torse, bras, avant-bras, cuisses,
tibias) relié par des articulations. Le corps subit les rotations de la tête et touche le décor.

## Comment c'est fait

- `rig.ts` : le pantin (formes, masses, articulations, quels os du modèle suivent quelle partie).
  Partagé par le serveur et le client.
- `server.ts` : à l'arrivée d'un joueur, transforme sa boule (plugin `avatars`) en tête qui roule,
  crée un corps physique par membre (`body` capsule + `joint`, plugin `physics`), et replace le
  corps quand la tête réapparaît.
- `client.ts` : charge `assets/peep.glb` (une copie par joueur, teintée de sa couleur) et, à chaque
  image, place chaque os d'après la partie du pantin qui le porte. Un pantin hors champ n'est ni
  dessiné ni recalculé ; au-delà de 25 m ses os ne sont recalculés qu'une image sur 2, puis sur 4
  au-delà de 60 m (la tête, elle, suit à chaque image).

Le corps du modèle est minuscule sous sa tête : vu de la caméra, le pantin passait inaperçu. Il est
donc grossi (`BODY_SCALE` dans `rig.ts`, autour du cou), dans la physique comme à l'affichage.

Les membres ne se touchent pas entre eux (couche de collision `LIMB_LAYER`), sinon le pantin se
repousserait lui-même. Ils touchent le décor, les caisses et les têtes.

## Le modèle

`assets/peep.glb` : modèle Meshy (rig « SmartRig », 20 os, sans animation), textures réduites de
2048 à 1024 px en JPEG (4,5 Mo → 300 Ko, même rendu). Pour un autre modèle : un `.glb` riggé, puis
reprends dans `rig.ts` les positions de ses os (pose de repos) et les noms des os de chaque partie.
