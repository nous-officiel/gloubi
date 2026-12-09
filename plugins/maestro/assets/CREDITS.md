# D'où viennent ces fichiers

- `maestro.glb` : « Maestro of the Baguette », généré avec Meshy AI par Simon (décembre 2026), rig
  automatique « SmartRig » (28 os), sans animation : les gestes sont dans `../gestes.ts`.
  Retouché avant d'être rangé ici :
  - la baguette (une pièce à part du maillage, 1 176 sommets) était collée au bras droit **et à la
    jambe droite** par le rig automatique : elle se pliait dès qu'il bougeait. Ses sommets suivent
    maintenant la main droite seule (`Bone_015`, poids 1) ;
  - 7,6 Mo → 0,43 Mo : textures en WebP (couleur et normales 1024 px, métal/rugosité 512 px),
    sommets quantifiés (`@gltf-transform/functions` : dedup, prune, weld, textureCompress, quantize).
