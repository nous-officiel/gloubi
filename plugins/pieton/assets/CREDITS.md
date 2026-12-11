# D'où vient ce fichier

- `pieton.glb` : « Pale Pebble Pal », généré avec Meshy AI par Simon (décembre 2026), rig
  automatique « SmartRig » (19 os), sans animation malgré son nom : ses mouvements sont dans
  `../gestes.ts`. Retouché avant d'être rangé ici :
  - le rig automatique répartissait le gros corps rond entre huit os (épaules, cou, colonne) :
    lever un bras tirait la peau du ventre. Le corps suit maintenant le torse seul (`Bone_001`,
    poids 1) et la tête son os (`Bone_017`) ; chaque bras et chaque jambe ne garde que les poids
    de ses propres os. Les sommets sont triés par la géométrie : le corps est une sphère (centre
    0 ; 0,88 ; 0, rayon 0,745), les bras et les jambes sont ce qui en dépasse ;
  - 3,5 Mo → 0,12 Mo : textures en WebP (couleur et normales 1024 px, métal/rugosité 512 px),
    sommets quantifiés (`@gltf-transform/functions` : dedup, prune, weld, textureCompress,
    quantize).
