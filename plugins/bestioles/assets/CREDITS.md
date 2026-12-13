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
- `canigun.glb` et `caminigun.glb` : un dobermann armé d'une mitraillette, puis d'un minigun,
  générés avec Meshy AI par Simon (décembre 2026), rig automatique « SmartRig » (un rig d'humain
  posé sur un chien), sans animation. Leur pose d'origine (debout, de profil) convenait : pas de
  remise en pose. Retouchés avant d'être rangés ici :
  - l'arme et ses pièces, les sacoches : rigides, chacune sur l'os qui en portait le plus (l'arme
    suit la tête) ; les os du crâne que le rig avait plantés au hasard sont fondus dans la tête ;
  - Caminigun : un os pour les canons du minigun (`Bone_092`, axe z, il tourne pendant le tir) et
    un pour le moignon de queue (`Bone_090`), que le rig avait laissé au bassin ;
  - 6,9 et 7,3 Mo → 0,22 et 0,24 Mo : textures en WebP 512/256 px, sommets quantifiés.
  Leurs gestes sont dans `../chien.ts`.
- `limacon.glb` et `colimacon.glb` : une limace de chantier (casque, gilet orange) puis un escargot à
  coquille casquée, générés avec Meshy AI par Simon (décembre 2026), rig automatique « SmartRig »,
  sans animation. Retouchés avant d'être rangés ici :
  - les casques : rigides, sur l'os de la tête (le rig les avait partagés avec le cou) ;
  - Colimaçon : la coquille et ses pièces rigides sur un seul os (`Bone_003`), elle ne se tord plus ;
  - textures en WebP 512/256 px, sommets quantifiés : 0,14 et 0,34 Mo.
  Leurs gestes sont dans `../limacon.ts`.
- `mur.glb` : un pan de parpaings barbouillé de bave, généré avec Meshy AI par Simon (décembre 2026),
  converti de FBX en glTF, textures en WebP, sommets quantifiés (0,14 Mo). Le jeu l'étire à la taille
  du mur et le découpe par plans de coupe (la montée rang par rang, la fente de la meurtrière).
