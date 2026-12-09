# Déployer gloubi avec Arcane

Deux projets Arcane indépendants, chacun avec ses propres données :

| Projet | Fichier | Quand il change |
|---|---|---|
| **gloubi-latest** | [`latest/compose.yaml`](latest/compose.yaml) | tout seul : l'auto-update d'Arcane suit `:latest` (label `com.getarcaneapp.arcane.updater`) |
| **gloubi-stable** | [`stable/compose.yaml`](stable/compose.yaml) | quand **tu** changes l'image dans son `.env` |

Une seule image (`ghcr.io/nous-officiel/gloubi`) sert le jeu et la page web sur le port 2567,
WebSocket compris. Traefik (réseau externe `traefik-net`, entrypoint `websecure`) fait le HTTPS.
Quand le conteneur redémarre, les joueurs voient leur page se recharger toute seule.

## Installation

1. *Projects → New* `gloubi-latest`, colle `latest/compose.yaml`, et dans son `.env` :
   `GLOUBI_HOST=gloubi-latest.ton-domaine` (voir `latest/.env.example`). Déploie.
2. *Projects → New* `gloubi-stable`, colle `stable/compose.yaml`, et dans son `.env` :
   `GLOUBI_HOST` et `GLOUBI_IMAGE` (une image figée par son digest, voir `stable/.env.example`).
3. Si le paquet ghcr.io est privé : rends-le public (*nous-officiel → Packages → gloubi →
   Package settings*), ou ajoute `ghcr.io` dans *Registries* d'Arcane avec un jeton `read:packages`.

Facultatif, pour un déploiement immédiat au lieu d'attendre le passage de l'updater : un webhook
entrant Arcane (action **update** sur le conteneur `gloubi-latest`), dont l'URL va dans le secret
GitHub `DEPLOY_WEBHOOK_URL`. Il faut alors qu'Arcane soit joignable depuis internet.

## Passer une version en stable

1. Récupère le digest de la version qui tourne sur latest : *Images* dans Arcane, ou la page du
   paquet sur GitHub (chaque version y a son `sha256:…`). Le commit correspondant est donné par
   `https://gloubi-latest.ton-domaine/version`.
2. Dans le `.env` de `gloubi-stable` :
   `GLOUBI_IMAGE=ghcr.io/nous-officiel/gloubi@sha256:…`
3. *Redeploy*. Pour revenir en arrière, remets l'ancien digest (garde-le en commentaire dans le `.env`).

Le label `com.getarcaneapp.arcane.updater: 'false'` et le digest garantissent que l'auto-update
ne touche jamais à stable.

## Sauvegardes

Les données des plugins (`ctx.store`) sont un fichier SQLite par instance, dans le volume `data`
de chaque projet (`/data/gloubi.sqlite` dans le conteneur).
