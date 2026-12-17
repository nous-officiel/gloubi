# gloubi : consignes pour les agents (et les humains)

gloubi est un jeu 3D multijoueur dans le navigateur, et un **bac à sable collectif** : des amis,
chacun avec son IA, y ajoutent leurs idées en vrac. Pas de game design imposé ; des idées qui se
contredisent ou un résultat absurde font partie du jeu. Ce qu'on protège : chacun peut ajouter son
idée **en laissant vivre celles des autres**.

Le cœur (`packages/`) ne contient aucune règle de jeu. Tout ce qui se voit et se joue est un
**plugin** dans `plugins/<nom>/` : rendu, physique, déplacement, chat, décor…

## Ajouter une idée

1. `pnpm new-plugin mon-idee` crée `plugins/mon-idee/` (plugin.json, server.ts, client.ts).
2. Trouve la recette la plus proche dans [`docs/recettes.md`](docs/recettes.md) et pars d'elle.
   L'API complète (contexte, composants, événements, messages, stockage) est dans
   [`docs/plugins.md`](docs/plugins.md). Le plugin le plus commenté : `plugins/example-hello/`.
3. `pnpm dev`, puis ouvre http://localhost:5173 dans **deux onglets** (deux joueurs).
   Fini quand : ton idée marche dans les deux onglets, ton plugin est listé « chargés » dans le
   HUD en haut à gauche, et aucune erreur nouvelle dans la console du navigateur ni dans le terminal.
4. **Mets à jour les guides de Gloubinette** (`plugins/guide/sujets.ts`) dans la même PR. C'est
   l'aide en jeu : elle doit dire ce que le jeu fait aujourd'hui. Toute évolution qu'un joueur peut
   voir (fonctionnalité, touche, règle, chiffre, bestiole, lieu, comportement) y est expliquée :
   la touche dans `touches`, la réponse corrigée ou une question en plus, les mots que les joueurs
   taperont dans `motsCles`. Ce qui disparaît du jeu disparaît du guide. Vérifie les chiffres
   contre le code, pas de mémoire.
   Fini quand : Gloubinette (sur la Place, touche E) répond juste à la question qu'un joueur
   poserait sur ton changement, et `guide.test.ts` passe (il refuse un plugin qu'elle ne connaît pas).
5. `pnpm check` (types, tests, bots), puis `pnpm build && pnpm smoke:client` si tu as un `client.ts`.
   (La première fois : `pnpm exec playwright install chromium`.)
   Fini quand : les deux passent. C'est exactement ce que la CI vérifie avant de fusionner.
6. Une PR. Elle peut toucher plusieurs plugins. Si elle modifie le cœur, explique pourquoi dans la PR.
   Dis-y aussi ce que tu as changé dans les guides (ou pourquoi rien n'était à changer).

## Comment le jeu est construit

- **Entités et composants.** Le monde est fait d'entités (un id) qui portent des composants : des
  données plates que le serveur synchronise vers tous les clients (`transform`, `shape`, `body`,
  `move`… et les tiens). Une idée = souvent un composant + du code qui le fait vivre.
- **Le serveur décide, le client prédit.** Le client envoie des intentions (« je vais à gauche »,
  « je tire »), le serveur vérifie, modifie les composants, et les clients affichent ce qu'ils
  reçoivent. La physique (Havok) tourne sur le serveur ; le client la refait pour son propre joueur
  (prédiction) afin de réagir sans attendre le réseau. Pour dessiner, `ctx.pose(id)` ; pour une
  commande qui doit répondre tout de suite, une entrée (`defineInput`) plutôt qu'un message.
- **Les plugins coopèrent par le monde et les événements.** Pour réagir à un autre plugin, lis ses
  composants ou écoute ses événements. Pour changer son comportement, charge-toi après lui
  (`dependsOn`, `priority`) et modifie ce qu'il expose. Modifier son dossier se fait pour l'améliorer
  dans le sens de son idée (une correction, un point d'accroche en plus).
- **Un plugin qui plante s'éteint, et tout le monde le voit.** Une exception dans ton code éteint
  ton plugin et affiche un bandeau rouge chez tous les joueurs (quel plugin, quelle erreur). Le jeu
  continue. La CI, elle, refuse une PR qui fait planter un plugin. Le code que tu lances hors de `ctx` (`setTimeout`,
  `addEventListener`…) n'est pas surveillé : un `try/catch` y est le bienvenu.
- **La progression d'un joueur se range sous son compte.** `compte` (dans `player:join`, ou
  `ctx.compte(id)`) est stable d'une partie à l'autre, et d'une machine à l'autre quand le joueur
  s'est connecté (OIDC, bouton du HUD). Le pseudo peut changer, l'id d'entité change à chaque fois :
  ni l'un ni l'autre ne sont des clés de sauvegarde. Voir « Ce qui appartient à un joueur » dans
  `docs/plugins.md`.
- **Chaque info a sa place à l'écran (plugin `ecran`).** Ne pose pas un bandeau ou un badge
  n'importe où : les zones existent pour que rien ne se superpose. Un message passager (« prêt
  accordé », « contrôle fiscal ! ») : `ctx.emit("ecran:notif", { texte, ton })`, il s'empile à droite
  et reste dans le journal du chat. Ce qui dure (état, quête, compteur) : ton élément dans la zone
  `encours`. Une nouvelle monnaie : la zone `monnaies` de la barre du haut. Un « E : … » : la zone
  `action`. Un bouton de réglage : `outils`. Un boss ou un événement en cours : `evenement`. Tout
  ça avec `ctx.emit("ecran:placer", { el, zone })`. Seuls les grands moments rares (objectif
  atteint, boss vaincu) et les fenêtres restent au centre. Recette : « Montrer quelque chose à
  l'écran » dans `docs/recettes.md`.
- **Tout passe par `ctx`.** Chaque `server.ts` / `client.ts` exporte `setup(ctx)` et range son code
  dedans. Les types du cœur et des autres plugins s'importent avec `import type`.

## Où regarder

| Pour… | Va voir |
|---|---|
| une recette (« je veux… ») | `docs/recettes.md` |
| l'aide en jeu (à tenir à jour à chaque évolution) | `plugins/guide/sujets.ts` |
| où afficher une info (notification, monnaie, état, action) | `plugins/ecran/types.ts`, `docs/recettes.md` |
| un modèle 3D, une texture, un son | `pnpm asset cherche <mots>` (voir `docs/recettes.md`) |
| l'API, les composants et événements existants | `docs/plugins.md`, puis `packages/*/src/context.ts` |
| un exemple de chaque chose | `plugins/example-hello/` (messages, stockage), `plugins/chat/` (interface, test), `plugins/arena/` (objets), `plugins/archipel/` (le monde, mécaniques), `plugins/ile-sauvage/` (terrain, bâtiments), `plugins/combat/` (vie, armes), `plugins/ciel/` (ambiance, client seul), `plugins/physics/` (simulation), `plugins/render/` (affichage) |
| les commandes | `package.json` (`dev`, `check`, `smoke`, `smoke:client`, `new-plugin`, `asset`) |
| le déploiement | `deploy/README.md` |

## Le cœur (`packages/`)

`shared` (système de plugins, types), `server` (Colyseus 0.18, monde, stockage SQLite), `client`
(Vite, Babylon.js 9, chargement des plugins). Il change rarement : il ne grossit que de ce dont
**plusieurs** plugins ont besoin et qu'aucun ne peut faire seul. Une bibliothèque en plus
s'ajoute au `package.json` racine. Les fichiers du cœur, ces consignes, la CI et le déploiement
sont relus par le propriétaire du dépôt (`.github/CODEOWNERS`) ; le reste peut fusionner seul
quand la CI passe.
