# D'où viennent ces fichiers

- `galetou.glb` : « Moss Pebble Golem », généré avec Meshy AI par Simon (décembre 2026), rig
  automatique « SmartRig » (31 os), sans animation malgré son nom : ses mouvements sont dans
  `../galetou.ts`. Retouché avant d'être rangé ici :
  - le rig automatique collait la moitié droite du galet au bras droit (et un bout au bassin) : il
    se serait déformé à chaque geste. Le galet (et le caillou sur sa tête) suit maintenant le torse
    seul (`Bone_014`, poids 1) ; chaque bras et chaque jambe (des pièces à part du maillage) ne
    garde que les poids de ses propres os ;
  - 7,6 Mo → 0,16 Mo : textures en WebP (couleur et normales 512 px, métal/rugosité 256 px : il
    mesure 80 cm en jeu), sommets quantifiés (`@gltf-transform/functions` : dedup, prune, weld,
    textureCompress, quantize).
- `clignotte.glb` : « Polygonal Fox on Concrete », généré avec Meshy AI par Simon (décembre 2026),
  rig automatique « SmartRig » (31 os, un rig d'humain posé sur une renarde), sans animation.
  Le modèle était figé en plein élan (l'avant levé, les pattes avant en l'air, la tête tournée de
  côté, la queue enroulée) : on ne pouvait pas l'animer depuis là. Retouché avant d'être rangé ici :
  - nouvelle pose de repos, debout : colonne remise droite et à plat, cou et tête droit devant
    (oreilles à l'horizontale), pattes avant d'aplomb, pattes arrière ramenées sous les hanches, queue
    en arrière ; la peau a été recuite dans cette pose et les matrices de liaison recalculées ;
  - 4,5 Mo → 0,2 Mo : textures en WebP 512/256 px, sommets quantifiés.
  Ses gestes sont dans `../renard.ts` (le fichier regarde vers +x : le jeu le tourne d'un quart de tour).
