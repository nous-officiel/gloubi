# gloubi

Jeu navigateur multijoueur en bac à sable collectif : chacun ajoute ses idées
sous forme de **plugins**, sans game design imposé. Le chaos est voulu ; un plugin
qui plante est désactivé, le jeu continue.

## Démarrer

Prérequis : Node 22+, pnpm 10.

```bash
pnpm install
pnpm dev
```

Puis ouvre http://localhost:5173 (ou `http://<ip-de-la-machine>:5173` depuis le réseau local),
dans deux onglets pour voir deux joueurs. Déplacement : ZQSD / WASD / flèches. Chat : Entrée.

## Contribuer

Lis **[AGENTS.md](AGENTS.md)** (valable pour les humains comme pour les IA).
En bref : crée `plugins/<ton-idée>/` en copiant `plugins/example-hello/`, ne touche à
rien d'autre, et lance `pnpm check` avant de proposer.

## Structure

```
packages/shared   système de plugins, état partagé, types des hooks/événements
packages/server   serveur Colyseus (room "game" sans règles), port 2567
packages/client   client Vite + Babylon.js, port 5173
plugins/          tout le gameplay (un dossier = un plugin)
plugins.config.json   { "disabled": [] } pour éteindre un plugin
```
