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
