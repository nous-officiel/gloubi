# gloubi

Jeu 3D multijoueur dans le navigateur, en bac à sable collectif : chacun ajoute ses idées sous
forme de **plugins**, sans game design imposé. Un plugin qui plante s'éteint, le jeu continue.

## Jouer en local

Prérequis : Node 22.18+ (26 recommandé), pnpm (`corepack enable` suffit, la version est fixée
dans `package.json`).

```bash
pnpm install
pnpm dev
```

Ouvre http://localhost:5173 (ou `http://<ip-de-la-machine>:5173` sur le réseau local) dans deux
onglets. ZQSD / WASD / flèches pour bouger, Espace pour sauter, souris pour la caméra,
Entrée pour le chat, H pour saluer.

## Contribuer

Lis **[AGENTS.md](AGENTS.md)**, pour les humains comme pour les IA. En bref :
`pnpm new-plugin mon-idee`, une recette de [`docs/recettes.md`](docs/recettes.md), `pnpm check`, une PR.

## Structure

```
plugins/              tout le jeu : un dossier = un plugin
plugins.config.json   { "disabled": ["nom"] } pour éteindre un plugin
docs/                 référence de l'API et recettes
packages/shared       système de plugins, composants, événements
packages/server       Colyseus 0.18, monde, stockage SQLite (port 2567)
packages/client       Vite 8 + Babylon.js 9 (port 5173 en dev)
deploy/               mise en ligne sur un VPS (instances latest et stable)
```

En production, une seule image Docker sert le jeu et le client sur le port 2567 :
`docker run -p 2567:2567 -v gloubi:/data ghcr.io/nous-officiel/gloubi`.
Voir [`deploy/README.md`](deploy/README.md).
