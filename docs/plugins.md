# Référence des plugins

Tout ce qu'un plugin peut faire. Les signatures exactes et leurs commentaires sont dans
`packages/server/src/context.ts`, `packages/client/src/context.ts` et
`packages/shared/src/{events,components,host}.ts` : en cas de doute, ces fichiers font foi.

## Fichiers d'un plugin

```
plugins/mon-plugin/
  plugin.json   { "name": "mon-plugin", "description": "…", "dependsOn": [], "priority": 0 }
  server.ts     export default function setup(ctx: ServerContext) { … }   (facultatif)
  client.ts     export default function setup(ctx: ClientContext) { … }   (facultatif)
  types.ts      declaration merging : composants et événements que tu ajoutes (facultatif)
  *.test.ts     tests vitest, lancés par pnpm test (facultatif)
```

- `name` = nom du dossier, en kebab-case.
- `dependsOn` : plugins chargés avant le tien. S'il en manque un au démarrage (absent, éteint, planté), le tien ne démarre pas.
- `priority` : à dépendances égales, plus petit = chargé plus tôt (défaut 0), puis ordre alphabétique.
  Chargé plus tard = écouté plus tard = dernier mot sur un payload d'événement.
- `setup` peut être `async` (5 s maximum).
- Éteindre un plugin sans le supprimer : son nom dans `plugins.config.json` → `{ "disabled": ["nom"] }`.
- Imports depuis le cœur et les autres plugins : `import type`. Valeurs : `@babylonjs/core` (client et serveur),
  `zod`, les modules Node (serveur). Une autre bibliothèque s'ajoute au `package.json` racine.

## Le modèle : entités et composants

Le monde est fait d'**entités** (un id) portant des **composants** (des données plates synchronisées
vers tous les clients). Un joueur est une entité dont l'id est son id de session.

| Composant | Défini par | Champs |
|---|---|---|
| `player` | cœur | `name` (le pseudo ; il peut changer en jeu, voir `pseudo:change`) |
| `transform` | cœur | `x y z` (position), `qx qy qz qw` (rotation, quaternion) — éphémère |
| `shape` | plugin `render` | `kind` (`box`/`sphere`/`ellipsoid`/`cylinder`/`cone`/`torus`, tailles détaillées dans `plugins/render/types.ts`), `sx sy sz`, `color` (`#rrggbb`), `glow` (0 à 1 : brille, même la nuit) |
| `body` | plugin `physics` | `shape` (`box`/`sphere`/`capsule`/`cylinder`), `sx sy sz`, `mass` (0 = fixe), `friction`, `restitution`, `lockRotation`, `layers` `collidesWith` (masques de collision), `kinematic` (fixe que tu déplaces toi-même à chaque tick : plateforme, bras tournant), `gravity` (pesanteur du corps : 1 normal, 0 flotte, -1 tombe vers le haut ; « le bas » est le centre de la planète, voir `plugins/physics/planete.ts`) |
| `joint` | plugin `physics` | `to` (entité à laquelle s'attacher), `px py pz` / `tx ty tz` (pivot dans chaque repère local), `swing` `twist` (angles max, 0 = libre), `rx ry rz rw` (pose de repos ; laissée à 0, le serveur la fixe à la création) |
| `move` | plugin `movement` | `x y z` (direction dans le monde, longueur ≤ 1 ; ramenée sur l'horizontale locale, voir `plugins/physics/planete.ts`), `speed`, `jump`, `jumpSpeed`, `fall` (vitesse de chute max, pour planer ; 0 = chute libre) |
| `modele` | plugin `render` | `nom` (annoncé côté client par `render:modele`), `echelle`, `dy` (décalage vertical), `tourne` (rad/s) : un modèle 3D .glb à la place d'une forme |
| `lumiere` | plugin `render` | `couleur`, `portee` (m), `intensite`, `dy` (hauteur au-dessus de l'entité), `nuit` (ne s'allume que la nuit), `vacille` (flamme) : une vraie lumière ; seules les plus proches de la caméra éclairent (6 à la fois), associe-la à une forme qui brille (`glow`) pour qu'elle se voie de loin |
| `parachute` | plugin `parachute` | `ouvert` |
| `vie` | plugin `combat` | `pv`, `max`, `nom` (pour une entité qui n'est pas un joueur : un boss… ; à 0 pv elle déclenche `combat:ko`) |
| `navire`, `aBord` | plugin `bateaux` | `navire` : un bateau libre (`sorte` : "voilier" ou "jetski", `teinte`) ; `aBord` : posé sur un joueur embarqué (`sorte`, `teinte`, `voile` hissée), sa boule est alors la coque |
| `sac` | plugin `combat` | `arme` (en main, `""` = poings), `armes` (séparées par des virgules), `munitions`, `atours` (ce qu'on porte : `cape`…). Gardé sous le compte du joueur (`sac:<compte>`, avec ses pv) : perdu seulement à la mort ou à la relance de prestige |
| `butin` | plugin `combat` | `sorte` (une arme, `soin`, `munitions`), `retour` (s avant de réapparaître ; 0 = jamais), `attente` : un objet à ramasser en passant dessus |
| `boss` | plugin `boss` | `espece`, `nom`, `mult` (multiplicateur), `phase`, `message` (ce qu'il dit), `teinte`, `haut`, `salle` : un boss en combat (il porte aussi `vie`) |
| `enSalle` | plugin `boss` | `salle`, `fantome` : un joueur enfermé avec un boss (mort : dans les gradins) |
| `pupitre` | plugin `boss` | `espece`, `nom`, `chef`, `jauge`, `joueurs`, `mult`, `message`, `rayon`, `record` : le pupitre d'un hall de boss |
| `sortie` | plugin `boss` | `salle`, `rayon` : une sortie de secours |
| `etiquette` | plugin `boss` | `texte`, `taille`, `couleur` : un texte qui flotte, tourné vers la caméra (enseigne, panneau) |
| `progression` | plugin `progression` | `prestige`, `difficulte` (×1, +0,5 par prestige), `faits`, `total` : une seule entité, le résumé des objectifs de la carte |
| `voix` | plugin `voix` | `micro` (0 pas de micro, 1 ouvert, 2 coupé), `sourd` (a coupé les voix), `parle` : le chat vocal de proximité (voir `plugins/voix/README.md`) |
| `motion` | plugin `physics` | vitesses (`vx vy vz`, `wx wy wz`) et vol (`fly fvx fvy fvz`) des corps des joueurs : ce qu'il faut au client pour les prédire |

Une entité avec `transform` + `shape` est affichée. Avec `transform` + `body`, elle est simulée.
Avec `move` en plus, elle se déplace. Combine-les librement, et ajoute les tiens.

### Définir un composant (serveur, pendant `setup`)

```ts
// types.ts : rend ctx.component("hp") typé pour tous les plugins, client compris
declare module "@gloubi/shared" {
  interface Components { hp: { value: number; max: number } }
}
export {};

// server.ts
const hp = ctx.defineComponent("hp", { value: { type: "int16", default: 100 }, max: "int16" });
```

Types de champs : `number` `float32` `float64` `int8` `uint8` `int16` `uint16` `int32` `uint32`
`string` `boolean`, ou `{ type, default }`. Nom du composant en camelCase, unique.
Pour un nombre borné qui change souvent : `{ type: "quantized", min, max, bits?: 8 | 16 }`, envoyé
sur 2 octets (1 avec `bits: 8`) au lieu de 4. Serveur et clients lisent la même valeur arrondie
(précision `(max - min) / 2^bits`), une valeur hors bornes est ramenée à la borne.
3ᵉ argument : `{ ephemeral: true }` pour ce qui change à chaque tick, `{ portee: 12 }` pour ne
l'envoyer qu'aux joueurs à moins de 12 m (voir « Réseau »).

### Utiliser les composants (serveur)

```ts
const t = ctx.component("transform")!;  // composants du cœur : toujours là
const body = ctx.component("body");     // composant d'un autre plugin : undefined s'il est éteint

ctx.on("world:ready", () => {
  const id = ctx.world.create();        // entités : à partir de "world:ready"
  t.add(id, { x: 0, y: 5, z: 0 });
  ctx.component("shape")?.add(id, { kind: "box", color: "#ff8800" });
  body?.add(id, { shape: "box", mass: 1 });
});

ctx.on("tick", () => {
  for (const [id, pos] of t.entries()) pos.y += 0.01;   // modifier un champ le synchronise
  for (const id of ctx.world.query("transform", "hp")) { /* … */ }
});
```

`add` met à jour si le composant existe déjà. `ctx.world.destroy(id)` retire tous ses composants.
Récupère le composant d'un autre plugin au moment de t'en servir (dans un écouteur) :
pendant ton `setup`, il n'est défini que s'il est chargé avant toi (`dependsOn`).

### Lire les composants (client)

```ts
const shapes = ctx.component("shape");
shapes.onAdd((shape, id) => { /* garde `shape` : l'objet est mis à jour en continu */ });
shapes.onRemove((_shape, id) => { /* nettoie ce que tu as créé pour id */ });
ctx.onFrame(() => { const me = ctx.component("transform").get(ctx.selfId); });
```

`transform` est le **dernier état reçu**, brut : bien pour la logique (« suis-je près de l'écran ? »).
Pour **dessiner** quelque chose qui suit une entité (mesh, bulle, étiquette), lis plutôt
`ctx.pose(id)` : la position prédite pour le joueur local, interpolée pour le reste (voir « Réseau »).

## La planète : où est le haut ?

Le monde est une planète ronde (400 m de rayon, centre en (0, -550, 0)) : la pesanteur tire vers
son centre, et « le haut » dépend de l'endroit. Au pôle nord (x = z = 0), c'est le +Y d'avant :
l'archipel flotte au-dessus, l'Île Sauvage est enroulée autour. Tout est dans
`plugins/physics/planete.ts` (fonctions pures, à importer côté serveur comme client) :

- `haut(x, y, z, out)` : le haut local ; `altitude(x, y, z)` : au-dessus de la mer.
- Construire à plat puis poser sur la planète : `planetiser(t, ancre)` (un objet), `repere(ancre)`
  (`versPlanete` / `versPlat` : tout un bâtiment d'un bloc, et le relire à plat).
- Raisonner à plat sur une position du monde : `aplatir(t)` (`y` redevient la hauteur d'avant,
  la mer à -150) : zones, lieux, chutes.
- Loin du centre (plus de 1000 m), on est « hors du monde » : une poche plate (pesanteur -Y),
  où rien n'est converti (les salles du boss).

## Événements (entre plugins, dans un même processus)

`ctx.on(nom, fn)` / `ctx.emit(nom, data)`. `emit` est **synchrone** : quand il rend la main,
tous les écouteurs ont tourné et ont pu modifier `data`. C'est le moyen de demander l'avis
des autres plugins (« ce joueur va prendre 10 dégâts, quelqu'un veut changer ça ? »).

| Événement (serveur) | Données | Quand |
|---|---|---|
| `world:ready` | `{}` | une fois, le monde existe |
| `player:join` | `{ id, name, compte }` | un joueur arrive ; son entité a `player` et `transform` ; `compte` : son identifiant stable (voir « Ce qui appartient à un joueur ») |
| `player:leave` | `{ id, name, compte }` | un joueur part ; son entité est détruite juste après |
| `compte:fusion` | `{ de, vers }` | un joueur qui jouait en invité se connecte à un compte qui existait déjà : fusionne ce que tu ranges sous `de` dans `vers` (personne ne joue avec l'un ou l'autre à ce moment) |
| `tick` | `{ dt, tick }` | 30 fois par seconde, `dt` en secondes ; `ctx.input(…)` donne l'entrée de chaque joueur pour ce pas |
| `player:died` | `{ id, by? }` | libre : à émettre par qui gère la vie |
| `physics:impulse` | `{ id, x, y, z }` | à émettre pour pousser une entité qui a un `body` |
| `physics:launch` | `{ id, x, y, z }` | à émettre pour imposer une vitesse (tremplin, rebond) ; un joueur lancé à l'horizontale vole sans contrôle jusqu'au sol |
| `archipel:exploit` | `{ id, name, lieu }` | un joueur a atteint le sommet de la Tour ou l'Île Céleste |
| `physics:terrain` | `{ id, x, y, z, size, n, heights }` | à émettre (serveur **et** client) pour un sol en relief : `heights[iz * n + ix]`, grille de `size` m centrée en (x, z) |
| `physics:raycast` | `{ from, to, ignore?, hit? }` | à émettre : remplit `hit` (`id`, point, normale, distance ; `id` = `""` pour un terrain) ; marche aussi côté client |
| `physics:conducteur` | `{ conduire(c) }` | à émettre une fois, pendant `setup` : `conduire` est appelée à chaque pas pour chaque corps piloté (`move`), **avant** le pilotage normal. Rends `true` après avoir imposé toi-même ses vitesses (`c.body.setLinearVelocity`…) : c'est ton véhicule (voir `plugins/bateaux/`). Marche pareil côté client, où elle fait partie de la prédiction (`c.entree` = les entrées du pas) : n'y lis que le corps, `c` et l'état répliqué |
| `bateaux:bord`, `bateaux:tour` | `{ id, aBord, sorte }`, `{ id, nom, ms, voile, record }` | plugin `bateaux` : un joueur embarque ou débarque ; il a bouclé le tour du monde |
| `combat:degats` | `{ id, montant, par?, cause?, arme? }` | à émettre pour blesser (> 0) ou soigner (< 0) ; les écouteurs peuvent changer `montant` |
| `combat:zone` | `{ x, y, z, sure }` | demandé avant chaque tir et dégât ; `sure = true` les interdit (par défaut : l'archipel, y > -40) |
| `combat:ko` | `{ id, par?, cause?, arme? }` | une entité qui n'est pas un joueur tombe à 0 pv ; c'est à son plugin de décider (la détruire, la relever) |
| `combat:reapparition` | `{ id, x, y, z }` | un joueur mort réapparaît ; modifie `x y z` pour l'envoyer ailleurs |
| `combat:ramasse` | `{ id, sorte, pris }` | un joueur passe sur un `butin` d'une sorte que le combat ne connaît pas ; mets `pris = true` si tu l'as pris en charge (il disparaît) |
| `combat:tir` | `{ de, arme, x, y, z, dx, dy, dz, portee, touche }` | un coup vient de partir ; `touche = false` : rien sur le chemin (le ciel). Pour viser ce qui n'a pas de corps (la lune) |
| `ciel:avancer` | `{ ms, duree }` | à émettre pour faire avancer le ciel de `ms` (en `duree` s) pour tout le monde ; l'heure du ciel : `instant(horloge)` de `plugins/ciel/heure.ts` |
| `lune:abattue` | `{ par }` | un joueur vient d'abattre la lune (le jour va se lever) |
| `boss:espece` | `{ id, espece }` | à émettre au setup pour déclarer un boss (voir `plugins/boss/README.md`) |
| `boss:vaincu` | `{ espece, mult, joueurs }` | un boss vient d'être vaincu |
| `parachute:change` | `{ id, ouvert }` | une voile s'ouvre ou se replie |
| `progression:declarer` | `{ prestige, difficulte, objectifs }` | au démarrage et à chaque relance : ajoute tes objectifs dans `objectifs` (voir `plugins/progression/types.ts`) |
| `progression:avance` | `{ id, ajoute?, valeur?, par? }` | à émettre : un progrès sur un de tes objectifs |
| `progression:fait` | `{ id, titre, par }` | un objectif vient d'être terminé |
| `progression:difficulte` | `{ facteur, prestige }` | à émettre : remplit la difficulté du moment (1 sans prestige) |
| `progression:relance` | `{ prestige, par }` | le bouton de l'Île Céleste a relancé la partie : efface ton état de partie |
| `pseudo:demande` | `{ id, avant, apres, refus? }` | un joueur veut changer de pseudo (touche N) ; mets `refus` (une phrase) pour l'en empêcher |
| `pseudo:change` | `{ id, avant, apres }` | un joueur a changé de pseudo : déplace ce que tu ranges sous l'ancien |
| `voix:parle` | `{ id, oui }` | un joueur commence ou cesse de parler au micro |
| `chat:annonce` | `{ texte }` | à émettre : une ligne d'annonce dans le chat, sans auteur |

Déclare les tiens dans `types.ts`, préfixés par ton nom de plugin :

```ts
declare module "@gloubi/shared" {
  interface GameEvents { "mon-plugin:boum": { x: number; z: number; force: number } }
}
```

Côté client, le bus existe aussi (entre plugins client) mais le cœur n'y émet rien.

| Événement (client) | Données | Quand |
|---|---|---|
| `son:jouer` | `{ son, sur?, volume?, hauteur? }` | à émettre pour jouer un son : un nom (`saut`, `pop`, `piece`, `choc`, `explosion`, `laser`, `bonus`), des paramètres ZzFX ou l'URL d'un fichier ; `sur` = l'entité d'où il vient (plugin `son`) |
| `render:modele` | `{ nom, url }` | à émettre pour associer un nom de modèle (composant `modele`) à son fichier (`import url from "./assets/x.glb?url"`) |
| `ciel:astres` | `{ soleil, lune, luneVisible, nuit }` | émis à chaque image par le ciel : directions des astres ; `luneVisible = false` cache sa lune (le plugin lune dessine la sienne) |
| `camera:reglage` | `{ epaule, distance?, recul?, fov, sensibilite }` | émis à chaque image par le plugin `camera` : modifie-le pour passer la caméra par-dessus l'épaule (`epaule` = 1), imposer une distance, reculer en gardant la molette (`recul` = 2 : deux fois plus loin), zoomer (`fov`) |
| `pieton:tenue` | `{ id, assis, face?, haut?, dx, dy, dz, penche }` | émis à chaque image par `pieton` pour chaque piéton affiché : modifie-le pour l'asseoir (`assis` = 1), l'orienter (`face`, `haut`), le décaler ou le pencher (un siège, un véhicule) |
| `physics:terrain`, `physics:raycast` | (comme côté serveur) | un sol en relief pour la prédiction ; un rayon dans la simulation locale |
| `ecran:notif` | `{ texte, titre?, icone?, ton?, duree?, cle?, vue? }` | à émettre : une notification à droite sous la barre du haut (3 au plus, elle s'efface seule) et une ligne du journal du chat ; `vue` passe à `true` si le plugin `ecran` l'a affichée |
| `ecran:placer` | `{ el, zone, ordre?, ton?, place? }` | à émettre : range ton élément dans une zone de l'écran (`outils`, `evenement`, `monnaies`, `encours`, `action`) ; `place` passe à `true` si c'est fait (voir `docs/recettes.md`, « Montrer quelque chose à l'écran ») |
| `ecran:journal` | `{ onglet }` | émis par `ecran` (clic sur la cloche) : le chat ouvre l'onglet `jeu` de son journal |
| `qualite:niveau` | `{ niveau, nom, ombres, halo }` | émis par le plugin `qualite` quand la qualité change (0 haute … 3 minimale) : règle là-dessus tes effets coûteux ; `ombres` = taille de la carte d'ombres (0 = aucune), `halo` = lueurs |

## Messages (entre le client.ts et le server.ts d'un même plugin)

```ts
// client.ts
ctx.send("tir", { angle: 1.2 });                          // → server.ts de ce plugin
ctx.onMessage<{ text: string }>("annonce", (m) => { … }); // ← server.ts de ce plugin

// server.ts
ctx.onMessage("tir", z.object({ angle: z.number() }), (from, { angle }) => { … });
ctx.broadcast("annonce", { text: "…" });                  // tous les joueurs
ctx.broadcast("annonce", { text: "…" }, { except: id });  // tous sauf un
ctx.sendTo(id, "annonce", { text: "…" });                 // un seul
```

Les noms sont rangés sous ton plugin : ton `"tir"` ne croise jamais le `"tir"` d'un autre.
Le schéma (zod ou tout [Standard Schema](https://standardschema.dev)) filtre les messages
mal formés avant ton handler : donne-en toujours un, un client peut envoyer n'importe quoi.
Payload : quelques Ko maximum.

## Stockage persistant (serveur)

```ts
ctx.store.set("record", { name, score });   // JSON, gardé en mémoire, sauvegardé en base toutes les heures et à l'arrêt
ctx.store.get<{ name: string; score: number }>("record");
ctx.store.delete("record");
ctx.store.keys("joueur:");                  // clés de ton plugin, filtrées par préfixe
```

Chaque plugin a son espace. Les données survivent aux redémarrages et aux redéploiements.
`set` ne touche pas au disque : appelle-le aussi souvent que tu veux, même à chaque tick. C'est
l'état de la valeur au moment de la sauvegarde qui part en base (un crash brutal perd au plus une heure).
Ce qui doit persister ou non (un monde, des scores) est le choix de chaque plugin.

Ce qu'un joueur regretterait de perdre si le serveur plantait (son sac, ses captures) peut partir
en base sans attendre l'heure : `ctx.store.set(clé, valeur, { vite: true })` (pareil pour `delete`)
l'écrit dans les 10 s. Garde-le pour de petites valeurs, écrites quand elles changent.

### Ce qui appartient à un joueur : range-le sous son compte

Chaque joueur a un **compte** : un identifiant stable (`c_…`), donné par le cœur, à ne pas confondre
avec son id d'entité (qui change à chaque connexion) ni avec son pseudo (qu'il peut changer).
Tant qu'il ne s'est pas connecté, c'est un compte invité, propre à son navigateur ; une fois connecté
(bouton « se connecter » du HUD, fournisseur OpenID Connect), il le retrouve sur toutes ses machines.

```ts
ctx.on("player:join", ({ id, compte }) => {
  const record = ctx.store.get<number>(`record:${compte}`) ?? 0;   // pas `record:${name}`
});
ctx.compte(id);   // le compte d'un joueur en jeu, n'importe quand (undefined s'il est parti)
// Il jouait en invité ici, puis s'est connecté à son compte : on garde le meilleur des deux.
ctx.on("compte:fusion", ({ de, vers }) => {
  const a = ctx.store.get<number>(`record:${de}`) ?? 0;
  if (a > (ctx.store.get<number>(`record:${vers}`) ?? 0)) ctx.store.set(`record:${vers}`, a);
  ctx.store.delete(`record:${de}`);
});
```

Le pseudo suit aussi le compte : le cœur le garde et le redonne à l'arrivée. Pour afficher qui a
fait quoi, utilise le pseudo (`player.name`) ; pour retrouver ce qui est à lui, le compte.

## Client : scène, caméra, interface

- `ctx.scene`, `ctx.engine`, `ctx.canvas` : Babylon.js complet (meshes, matériaux, particules, sons, XR…).
- `ctx.camera` : caméra orbitale. Le plugin `camera` la place (suit le joueur, molette, ne traverse
  ni murs ni sol) ; pour la régler, écoute `camera:reglage` plutôt que de la déplacer toi-même.
- `ctx.ui` : un `<div>` à toi au-dessus du jeu, `pointer-events: none` ; mets `pointer-events: auto`
  sur ce qui doit être cliquable. Écris du texte venant des joueurs avec `textContent`.
  Pour qu'il trouve sa place sans chevaucher les autres, range-le avec `ecran:placer` ou passe par
  `ecran:notif` (plugin `ecran`, voir ci-dessous et `docs/recettes.md`).
- Clavier : ignore les touches quand un champ texte a le focus (voir `isTyping` dans
  `plugins/movement/client.ts`), sinon taper dans le chat déclenche ton action.
- `ctx.onFrame(dtMs)` : chaque image, avant le rendu.

### Rester fluide

`pnpm build && BENCH_SANS_GPU=1 BENCH_LATENCE=40 pnpm bench:client` mesure le temps processeur d'une
image et les appels de dessin par passe (image, ombres, halo) : compare avant et après ton plugin.
`BENCH_LATENCE` simule un serveur distant (ms dans chaque sens) : sans elle, la prédiction ne
rejoue presque rien et paraît gratuite.

- **Un objet qui ne bouge plus : fige-le** (`mesh.freezeWorldMatrix()`). Le plugin `render` range
  alors ce décor par cases et Babylon ne l'examine que si sa case est en vue (sinon, des milliers
  d'objets passés en revue à chaque image). Pour le bouger à nouveau : `unfreezeWorldMatrix()` d'abord.
- **Beaucoup de copies du même objet : des instances** (`mesh.createInstance`, ou `instantiateModelsToScene`
  sans `doNotInstantiate`) : un seul appel de dessin pour toutes. Les formes (`shape`) le font déjà.
- **Ne touche une position, une lumière, une texture que si elle change.** `light.setEnabled()`
  repasse sur tous les meshes de la scène, même pour la même valeur ; une `DynamicTexture` renvoyée
  à la carte graphique à chaque image coûte cher : redessine-la seulement si elle est en vue.
- Une lumière qui fait des ombres, un halo, un post-traitement : écoute `qualite:niveau`.
- **Pas de `scene.pick` à chaque mouvement de souris** : un rayon contre des milliers de meshes.
  Cherche au clic, ou limite le prédicat à tes meshes (`scene.pick(x, y, (m) => mesSet.has(m))`).
- La prédiction physique ne simule que ce qui est à moins de 40 m du joueur (le décor plus loin
  n'est que dans le monde des rayons de `physics:raycast`) : elle rejoue plusieurs pas à chaque
  état reçu, chaque corps simulé y coûte plusieurs fois par image.

## Réseau : le serveur décide, le client prédit

- Le client envoie des **intentions** (« je vais à gauche », « je tire »). Le serveur vérifie et
  modifie les composants. Les clients affichent ce qu'ils reçoivent.
- Le serveur fait 30 pas par seconde et envoie l'état juste après chaque pas.
- **Éphémère** (`{ ephemeral: true }`, `reliability: "unreliable"`) : ce qui est renvoyé en continu
  (position, direction, visée). Toujours la valeur complète, jamais un delta, pour qu'un paquet perdu
  ne casse rien. **Durable** (défaut) : ce qui a une conséquence (pv, score, mort, inventaire).
  Aujourd'hui tout passe en WebSocket fiable ; le marquage prépare le passage à WebTransport.
- **Chaque octet part 30 fois par seconde, vers chaque joueur.** Seul ce qui change est envoyé :
  n'écris pas une valeur qui n'a pas vraiment bougé (un objet posé qui tremble d'un millimètre
  coûte autant qu'un objet qui vole). Un `transform` modifié coûte ~30 octets.
- **Portée** (`{ portee: m }`) : un composant qui ne sert qu'à côté (vitesses pour la prédiction,
  détails d'animation) n'est envoyé qu'aux joueurs à moins de `m` mètres de l'entité (et toujours
  au joueur lui-même). Plus loin, il disparaît chez ce client (`onRemove`), puis revient : lis-le
  avec `get`, sans supposer qu'il est là. Le `transform` du cœur, lui, est envoyé à tous.
- `transform` : position en `float32`, rotation quantifiée (chaque composante à 1/32767 près).
  Renormalise le quaternion avant de le donner à un moteur physique.
- Pour mesurer : `pnpm bench:net` (débit par joueur, ce qui remplit les patchs, temps de chaque
  plugin par pas), `pnpm bench:client` (temps par image, décodage, appels de dessin) et
  `pnpm bench:prediction` (corrections de prédiction en courant et sautant).

### Entrées : ce que le joueur veut faire, à chaque pas

Pour ce qui part **en continu** et doit réagir **tout de suite** (déplacement, visée, tir), une
**entrée** plutôt qu'un message : le cœur en envoie une par pas (30/s), numérotée, et le serveur
les applique une par une, dans l'ordre. C'est ce qui rend la prédiction possible.

```ts
// types.ts
declare module "@gloubi/shared" {
  interface Inputs { tir: { visee: number; feu: boolean } }
}

// server.ts
ctx.defineInput("tir", { visee: "float32", feu: "boolean" });
ctx.on("tick", () => {
  for (const [id] of ctx.component("player")!.entries()) {
    const i = ctx.input("tir", id)!;   // l'entrée de CE pas pour ce joueur
    if (i.feu) tirer(id, i.visee);
  }
});

// client.ts
const tir = ctx.input("tir");          // objet vivant : modifie ses champs quand tu veux
ctx.onFrame(() => { tir.visee = ctx.camera.alpha; });
window.addEventListener("mousedown", () => { tir.feu = true; });
```

- **Nombres tenus** : la dernière valeur vaut jusqu'à ce que tu la changes. **Booléens d'un seul
  pas** : remis à `false` après chaque envoi (un clic = un tir ; pour un bouton tenu, remets `true`
  à chaque image).
- Côté serveur, valeurs par défaut (0, `false`) tant que le joueur n'a rien envoyé ; un joueur
  muet plus d'une demi-seconde (onglet en arrière-plan) retombe à 0. Les valeurs viennent d'un
  client : ce sont des nombres finis, mais à toi d'en borner le sens (longueur ≤ 1, cadence de tir…).
- Les messages (`ctx.send`) restent faits pour le ponctuel : une commande, un choix dans un menu.

### Prédiction : réagir sans attendre le serveur

Sans rien faire, un joueur voit le résultat de son action après un aller-retour réseau. Pour
qu'il la voie **tout de suite**, un plugin client refait chez lui ce que le serveur va faire :

```ts
ctx.predict({
  entities: () => [ctx.selfId],          // ce que tu prédis
  adopt() { /* repars de l'état serveur : lis les composants (transform…) */ },
  step(input, { dt }) { /* applique input.move, input.tir… et avance de dt, comme le serveur */ },
  read(id, out) { /* écris la pose simulée de id dans out (x y z qx qy qz qw) */ },
});
```

Le cœur appelle `step` à chaque entrée envoyée. Quand un état serveur arrive, il appelle
`adopt` puis rejoue `step` pour les entrées que le serveur n'a pas encore prises en compte ;
l'écart éventuel (le serveur a vu autre chose : une collision, un tremplin) est absorbé en
douceur. Tout repose sur `Predict` / `SimReconciler` de `@colyseus/sdk`.

**Aujourd'hui, le plugin `physics` prédit le joueur local** (sa boule et son pantin) avec Havok,
et simule avec lui ce qui bouge tout près (caisses, balles, autres joueurs) pour qu'on puisse
les pousser. Ce qu'il ne prédit pas, et que tu verras donc arriver avec un aller-retour de
retard puis corrigé en douceur : les effets décidés par d'autres plugins côté serveur
(`physics:launch` d'un champignon, `physics:impulse` d'un bumper, une téléportation). Un plugin
qui veut les rendre instantanés peut les rejouer dans son propre `ctx.predict`.

### Afficher : `ctx.pose`

`ctx.pose(id)` donne où **dessiner** une entité maintenant : prédite si un plugin la prédit
(le joueur local), sinon **interpolée** entre deux états serveur, environ 80 ms dans le passé.
C'est ce qu'utilisent `render` et `peeps`. `ctx.net.rtt` donne l'aller-retour mesuré (ms).

## Plantages

Une exception dans ton code (setup, écouteur, handler, `onFrame`, `onAdd`…) **éteint ton plugin**,
et lui seul. Le jeu continue, et **un bandeau rouge s'affiche chez tous les joueurs** avec le nom du
plugin, l'erreur, et chez qui elle s'est produite. Un plugin qui dépend du tien continue de tourner :
lis ce que tu reçois de lui avec prudence (`?.`). Ton plugin revient au prochain redémarrage du serveur
(serveur) ou rechargement de la page (client).

Ce qui tourne hors du contexte (`setTimeout`, `addEventListener`, callbacks de Babylon) n'est pas
surveillé : une erreur y est seulement affichée en console. Préfère `tick`, `onFrame` et `onMessage` ;
sinon entoure ton code d'un `try/catch`. Un plugin éteint garde ce qu'il a créé (meshes, éléments DOM,
entités).

## Déboguer

- Serveur : le terminal de `pnpm dev` (`ctx.log`, erreurs). Client : la console du navigateur.
- `window.gloubi` dans la console : `scene`, `engine`, `room` (état brut), `plugins`, `report`,
  `net` (`gloubi.net.stats()` : aller-retour, entrées en vol, dernière correction de la prédiction).
- `http://localhost:5173/?net` : panneau réseau de Colyseus (prédiction en direct, **latence
  simulée** pour tester ton plugin comme sur un vrai réseau) et mesure des corrections.
- `http://localhost:5173/?webgpu` : essaie WebGPU (WebGL par défaut).
- `pnpm dev` redémarre le serveur à chaque modification de `plugins/` : les pages se rechargent seules.
