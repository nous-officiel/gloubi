# gloubi — consignes pour les agents (et les humains)

## Le but

gloubi est un jeu navigateur multijoueur qui sert de **bac à sable collectif**.
Plusieurs amis, chacun avec son IA, y ajoutent leurs idées en vrac, sans game design
imposé. **Le chaos est voulu** : des idées contradictoires ou un résultat injouable
sont acceptés. C'est une expérience, pas un produit.

Ce qu'on protège, c'est la capacité de chacun à ajouter son idée **sans casser celle
des autres**. Le reste est libre.

## La stack

- Monorepo pnpm, TypeScript strict, ESM, Node 22+.
- `packages/shared` : état partagé (schema Colyseus), types des hooks/événements, système de plugins (`PluginHost`).
- `packages/server` : Colyseus 0.16 en WebSocket, lancé avec tsx. Port 2567.
- `packages/client` : Vite + Babylon.js + colyseus.js 0.16. Port 5173.
- Plugins : `hookable` (hooks) et `emittery` (événements). Tests : vitest.

Le cœur ne contient **aucune règle de jeu**. Tout est plugin : déplacement, rendu des joueurs, chat, modes de jeu…

## Règle n°1 : reste dans ton dossier

- Tu travailles **uniquement** dans `plugins/<ton-plugin>/`.
- Tu ne modifies **jamais** le dossier d'un autre plugin. Pour changer son comportement :
  écoute ses événements, branche-toi sur les mêmes hooks, ou surcharge-le
  (un plugin chargé plus tard a le dernier mot : `dependsOn` ou `priority` plus grande).
- Tu ne touches à `packages/` que si c'est **indispensable**, dans une PR séparée étiquetée **`core`**.
- Pour éteindre un plugin (le tien ou un autre) sans le supprimer : ajoute son nom à
  `plugins.config.json` → `{ "disabled": ["nom"] }`.

## Anatomie d'un plugin

Copie `plugins/example-hello/` : c'est le modèle commenté (serveur seulement).
Pour un exemple serveur + client + test, regarde `plugins/chat/`.

```
plugins/mon-plugin/
  plugin.json   # obligatoire
  server.ts     # optionnel : export default function setup(ctx: ServerContext)
  client.ts     # optionnel : export default function setup(ctx: ClientContext)
  *.test.ts     # optionnel : tests vitest, lancés par `pnpm test`
```

`plugin.json` :

```json
{ "name": "mon-plugin", "description": "…", "dependsOn": [], "priority": 0 }
```

- `name` **doit** être identique au nom du dossier (sinon le plugin est désactivé).
- `dependsOn` : plugins chargés avant le tien. S'il en manque un, ou s'il est désactivé, le tien l'est aussi.
- `priority` : à dépendances égales, plus petit = chargé plus tôt (défaut 0). Puis ordre alphabétique.
- Tout dossier de `plugins/` est actif par défaut, côté serveur ET côté client.

⚠️ **Aucun code au niveau module dans `client.ts`** : tout dans `setup()`.
Côté client, les `client.ts` sont importés d'un bloc au démarrage ; une exception
levée au chargement du module (ou une erreur de syntaxe) **casse la page entière
pour tout le monde**. Côté serveur, le même cas désactive seulement ton plugin.

Types : **toujours `import type`** depuis le cœur.

```ts
import type { ServerContext } from "@gloubi/server/context";
import type { ClientContext } from "@gloubi/client/context";
```

Tu peux faire `import type` depuis un autre plugin (ex. un type de message), mais
pas modifier ses fichiers. Pour coopérer à l'exécution, utilise hooks et événements.

Tu peux importer des **valeurs** de `@babylonjs/core` (client), `@colyseus/core` et
`@colyseus/schema` (serveur) : ces paquets sont installés à la racine. Pour une
autre bibliothèque, ajoute-la au `package.json` **racine** (PR `core`).

### Contexte commun (serveur et client)

| Membre | Rôle |
|---|---|
| `ctx.name` | nom du plugin |
| `ctx.hook(nom, fn)` | s'abonner à un hook (appels en série, dans l'ordre de chargement) |
| `ctx.callHook(nom, payload)` | appeler un hook (surtout pour ceux que tu déclares) |
| `ctx.on(evt, fn)` | écouter un événement (`fn` reçoit directement les données) |
| `ctx.emit(evt, données)` | émettre un événement (asynchrone, sans savoir qui écoute) |
| `ctx.log(...)` | `console.log` préfixé `[ton-plugin]` |

Tous renvoient (pour `hook`/`on`) une fonction de désabonnement.

### Côté serveur : `ServerContext`

Hooks appelés par le cœur (room `"game"`), chacun reçoit un objet :

| Hook | Payload | Quand |
|---|---|---|
| `room:create` | `{ room }` | création de la room |
| `player:join` | `{ room, id, player }` | un joueur arrive (déjà ajouté à `state.players`) |
| `player:leave` | `{ room, id, player }` | un joueur part (retiré de l'état juste après) |
| `input` | `{ room, id, player, input }` | message `"input"` reçu d'un client. `input` est `unknown` : **valide-le** |
| `tick` | `{ room, dt }` | 20 fois par seconde, `dt` en ms |

`room` = `{ roomId, state, broadcast(type, message) }`. Un seul jeu de hooks sert
toutes les rooms `"game"` : si tu gardes un état par joueur, la clé `id` suffit ;
un état par room se range sous `room.roomId`. `state.players` est une
`MapSchema<Player>` (clé = id de session). `Player` : `name`, `hp` (100 au départ), `x`, `y`, `z`.

`ctx.defineRoom(nom, ClasseRoom)` : apporte une room Colyseus complète (un mode de jeu
entier). Attention : les hooks ci-dessus ne concernent que la room `"game"`.

**Tous les messages client → serveur passent par le type `"input"`.** Le cœur ne
transforme que celui-là en hook ; un autre type n'est reçu par personne. Plusieurs
plugins reçoivent donc les mêmes `input` : distingue les tiens par leur forme
(ex. `movement` n'utilise que ceux qui ont `dx`/`dz` ; un chat enverrait `{ chat: "…" }`).
Ignore silencieusement ce qui ne te concerne pas.

### Côté client : `ClientContext`

| Membre | Rôle |
|---|---|
| `scene`, `canvas` | scène Babylon.js (caméra, lumière, sol existent déjà) |
| `room` | room colyseus.js. `room.state.players`, `room.onMessage(type, fn)` |
| `selfId` | id du joueur local |
| `onFrame(fn(dtMs))` | chaque frame avant le rendu (protégé) |
| `players.onAdd(fn(player, id))` | chaque joueur présent ou qui arrive, soi compris (protégé) |
| `players.onRemove(fn(player, id))` | départ d'un joueur (protégé) |
| `send(type, payload, { reliability })` | message au serveur (utilise `type = "input"`, voir plus haut) |

Pour lire la position d'un joueur à chaque frame, garde la référence `player` reçue
dans `onAdd` et lis `player.x` dans `onFrame` : l'objet est mis à jour par Colyseus.

Un message diffusé que personne n'écoute produit en console
`colyseus.js: onMessage() not registered for type '…'` : c'est normal
(ex. le `"hello"` d'`example-hello`).

⚠️ `ctx.room.onMessage(...)`, les `addEventListener` du DOM, `setTimeout`/`setInterval`
**ne sont pas protégés** : une exception là-dedans ne désactive pas ton plugin mais
s'affiche en console à chaque fois. Mets un `try/catch` ou passe par `onFrame`/les hooks.
Côté serveur, préfère le hook `tick` à `setInterval`. Quand ton plugin est désactivé,
ses hooks, écouteurs et callbacks protégés sont coupés, mais pas tes `addEventListener`
ni tes meshes : c'est sans conséquence en général, garde-le en tête.

Clavier : si tu lis des touches, ignore-les quand un champ texte a le focus
(voir `isTyping` dans `plugins/movement/client.ts`), sinon le chat fait bouger les joueurs.

## Créer un hook ou un événement (declaration merging)

Dans ton `server.ts` ou `client.ts` (ou un `types.ts` de ton dossier) :

```ts
import type { HookResult } from "@gloubi/shared";

declare module "@gloubi/shared" {
  // Événement : « il s'est passé ça », pour qui veut l'entendre.
  interface GameEvents {
    "mon-plugin:explosion": { x: number; z: number };
  }
  // Hook : « laissez-moi demander aux autres plugins », ils peuvent modifier le payload.
  interface GameHooks {
    "mon-plugin:degats": (p: { cible: string; montant: number }) => HookResult;
  }
}

// puis :
void ctx.emit("mon-plugin:explosion", { x: 0, z: 0 });
const p = { cible: id, montant: 10 };
await ctx.callHook("mon-plugin:degats", p); // les autres ont pu changer p.montant
```

Préfixe tes noms par le nom de ton plugin pour éviter les collisions.
Événements prédéfinis : `player:died` `{ id, by? }`, `chat` `{ id, text }`.
Hooks et événements sont **par processus** : un `emit` côté serveur n'arrive pas
côté client. Pour parler au client : `room.broadcast(...)` / `ctx.room.onMessage(...)`.

## Fiable / non fiable (état partagé)

Règle :

- **Éphémère** : tout ce qui change à chaque tick (position, rotation, vitesse, visée).
  On envoie toujours la **valeur complète, jamais un delta** : perdre un paquet ne doit rien casser.
- **Durable** : tout ce qui a une conséquence durable (pv, score, mort, début/fin de partie, inventaire).

Dans `packages/shared/src/fields.ts`, `@durable(type)` et `@ephemeral(type)` se comportent
aujourd'hui comme un champ normal (WebSocket = tout est fiable). Le jour du passage à
WebTransport, seule `ephemeral` changera. N'utilise **jamais** `@unreliable` de Colyseus
directement : en WebSocket, le champ resterait figé.

Pareil pour les messages : `send(..., { reliability: "unreliable" })` pour ce qui est
envoyé en continu (ex. directions), `"reliable"` (défaut) pour les actions ponctuelles.
Aujourd'hui tout part en fiable.

**Le serveur est autoritaire** : le client envoie des intentions (directions, « je tire »),
jamais des positions ni des dégâts. Le serveur valide et applique.

## Limite connue (v0) : l'état partagé est figé

Les plugins **ne peuvent pas ajouter de champs** au schéma (`Player`, `GameState`).
Contournements en attendant :

- garder ton état côté serveur dans ton plugin (`Map<id, …>`) ;
- l'envoyer aux clients par `room.broadcast("mon-plugin:…", données)` ;
- réutiliser les champs existants (`hp`, `y`…), en sachant que d'autres plugins le font aussi.

Ajouter un champ au schéma = modification du cœur (PR `core`).

## Commandes

```bash
pnpm install      # une fois
pnpm dev          # serveur (2567) + client (http://localhost:5173)
pnpm typecheck    # tsc partout, plugins compris
pnpm test         # vitest (cœur + plugins/**/*.test.ts)
pnpm smoke        # charge les plugins serveur, échoue si l'un est désactivé
pnpm check        # typecheck + test + smoke : à lancer avant chaque PR
pnpm build        # build du client (lent : ~2-3 min, Babylon est gros)
```

En `pnpm dev`, le serveur redémarre tout seul quand un fichier de `plugins/` change
(les clients sont alors déconnectés : recharge la page), et le client se recharge.
Un nouveau dossier de plugin est détecté des deux côtés sans relancer.
Les logs serveur (`ctx.log`, erreurs) sont dans le terminal de `pnpm dev` ;
les logs client dans la console du navigateur.

## ⚠️ Plantage = désactivation, mais la CI est stricte

- **En dev**, un plugin qui lève une exception (setup, hook, écouteur, `onFrame`…) est
  **désactivé** avec un message `[gloubi] plugin "x" désactivé : …` dans la console
  (serveur ou navigateur) et dans le HUD en haut à gauche. Le jeu continue sans lui.
  Ses dépendants sont désactivés aussi. Il est réactivé au prochain redémarrage
  (sauvegarder un fichier du plugin suffit côté serveur) / rechargement de la page.
- **En CI**, `pnpm smoke` échoue si un plugin est désactivé **au chargement** côté serveur
  (setup qui plante, import cassé, dépendance manquante, cycle…). Seuls les plugins
  éteints dans `plugins.config.json` sont tolérés.
- La CI ne voit **pas** un plugin qui plante plus tard (dans un `tick`) ni côté client :
  vérifie toi-même avec `pnpm dev`, deux onglets, et un œil sur les deux consoles.
  Mieux : écris un petit test vitest dans ton dossier.

## Checklist avant de proposer une contribution

1. Tout est dans `plugins/<ton-plugin>/` (ou `plugins.config.json`).
2. `plugin.json` : `name` = nom du dossier.
3. Imports du cœur en `import type`. Rien au niveau module dans `client.ts`.
4. `pnpm check` passe.
5. `pnpm dev` : ton plugin apparaît dans « chargés » du HUD, rien de nouveau dans « désactivés ».
