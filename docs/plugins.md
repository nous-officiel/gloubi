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
| `player` | cœur | `name` |
| `transform` | cœur | `x y z` (position), `qx qy qz qw` (rotation, quaternion) — éphémère |
| `shape` | plugin `render` | `kind` (`box`/`sphere`/`ellipsoid`/`cylinder`/`cone`/`torus`, tailles détaillées dans `plugins/render/types.ts`), `sx sy sz`, `color` (`#rrggbb`), `glow` (0 à 1 : brille, même la nuit) |
| `body` | plugin `physics` | `shape` (`box`/`sphere`/`capsule`/`cylinder`), `sx sy sz`, `mass` (0 = fixe), `friction`, `restitution`, `lockRotation`, `layers` `collidesWith` (masques de collision), `kinematic` (fixe que tu déplaces toi-même à chaque tick : plateforme, bras tournant) |
| `joint` | plugin `physics` | `to` (entité à laquelle s'attacher), `px py pz` / `tx ty tz` (pivot dans chaque repère local), `swing` `twist` (angles max, 0 = libre) |
| `move` | plugin `movement` | `x z` (direction, longueur ≤ 1), `speed`, `jump`, `jumpSpeed` |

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
`{ ephemeral: true }` en 3ᵉ argument pour ce qui change à chaque tick (voir « Réseau »).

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

## Événements (entre plugins, dans un même processus)

`ctx.on(nom, fn)` / `ctx.emit(nom, data)`. `emit` est **synchrone** : quand il rend la main,
tous les écouteurs ont tourné et ont pu modifier `data`. C'est le moyen de demander l'avis
des autres plugins (« ce joueur va prendre 10 dégâts, quelqu'un veut changer ça ? »).

| Événement (serveur) | Données | Quand |
|---|---|---|
| `world:ready` | `{}` | une fois, le monde existe |
| `player:join` | `{ id, name }` | un joueur arrive ; son entité a `player` et `transform` |
| `player:leave` | `{ id, name }` | un joueur part ; son entité est détruite juste après |
| `tick` | `{ dt, tick }` | 30 fois par seconde, `dt` en secondes |
| `player:died` | `{ id, by? }` | libre : à émettre par qui gère la vie |
| `physics:impulse` | `{ id, x, y, z }` | à émettre pour pousser une entité qui a un `body` |
| `physics:launch` | `{ id, x, y, z }` | à émettre pour imposer une vitesse (tremplin, rebond) ; un joueur lancé à l'horizontale vole sans contrôle jusqu'au sol |
| `archipel:exploit` | `{ id, name, lieu }` | un joueur a atteint le sommet de la Tour ou l'Île Céleste |

Déclare les tiens dans `types.ts`, préfixés par ton nom de plugin :

```ts
declare module "@gloubi/shared" {
  interface GameEvents { "mon-plugin:boum": { x: number; z: number; force: number } }
}
```

Côté client, le bus existe aussi (entre plugins client) mais le cœur n'y émet rien.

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
ctx.store.set("record", { name, score });   // JSON, écrit tout de suite (SQLite)
ctx.store.get<{ name: string; score: number }>("record");
ctx.store.delete("record");
ctx.store.keys("joueur:");                  // clés de ton plugin, filtrées par préfixe
```

Chaque plugin a son espace. Les données survivent aux redémarrages et aux redéploiements.
Ce qui doit persister ou non (un monde, des scores) est le choix de chaque plugin.

## Client : scène, caméra, interface

- `ctx.scene`, `ctx.engine`, `ctx.canvas` : Babylon.js complet (meshes, matériaux, particules, sons, XR…).
- `ctx.camera` : caméra orbitale, suivie du joueur par `render`. Tu peux la régler ou en activer une autre.
- `ctx.ui` : un `<div>` à toi au-dessus du jeu, `pointer-events: none` ; mets `pointer-events: auto`
  sur ce qui doit être cliquable. Écris du texte venant des joueurs avec `textContent`.
- Clavier : ignore les touches quand un champ texte a le focus (voir `isTyping` dans
  `plugins/movement/client.ts`), sinon taper dans le chat déclenche ton action.
- `ctx.onFrame(dtMs)` : chaque image, avant le rendu.

## Réseau : le serveur décide

- Le client envoie des **intentions** (« je vais à gauche », « je tire »). Le serveur vérifie et
  modifie les composants. Les clients affichent ce qu'ils reçoivent.
- **Éphémère** (`{ ephemeral: true }`, `reliability: "unreliable"`) : ce qui est renvoyé en continu
  (position, direction, visée). Toujours la valeur complète, jamais un delta, pour qu'un paquet perdu
  ne casse rien. **Durable** (défaut) : ce qui a une conséquence (pv, score, mort, inventaire).
  Aujourd'hui tout passe en WebSocket fiable ; le marquage prépare le passage à WebTransport.
- Le serveur simule à 30 Hz. Le client lisse l'affichage (voir `plugins/render/client.ts`).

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
- `window.gloubi` dans la console : `scene`, `engine`, `room` (état brut), `plugins`, `report`.
- `http://localhost:5173/?webgpu` : essaie WebGPU (WebGL par défaut).
- `pnpm dev` redémarre le serveur à chaque modification de `plugins/` : les pages se rechargent seules.
