# Déployer gloubi avec Arcane

Deux projets Arcane indépendants, chacun avec ses propres données :

| Projet | Fichier | Port | Quand il change |
|---|---|---|---|
| **gloubi-latest** | [`latest/compose.yaml`](latest/compose.yaml) | 2567 | tout seul, après chaque fusion sur `main` (webhook Arcane) |
| **gloubi-stable** | [`stable/compose.yaml`](stable/compose.yaml) | 2568 | quand **tu** changes l'image dans son `.env` |

Une seule image (`ghcr.io/nous-officiel/gloubi`) sert le jeu et la page web sur le même port.
Quand le conteneur redémarre, les joueurs voient leur page se recharger toute seule.

## Installation

1. **latest** : *Projects → New*, nom `gloubi-latest`, colle `latest/compose.yaml`, déploie.
   Le jeu répond sur `http://<ip-du-vps>:2567`.
2. **Webhook** : dans Arcane, crée un webhook entrant, cible le conteneur `gloubi-latest`
   (ou le projet `gloubi-latest`), action **update**. Copie l'URL complète
   (`https://<arcane>/api/webhooks/trigger/<jeton>` : le jeton n'est affiché qu'une fois).
3. **GitHub** : *Settings → Secrets and variables → Actions*, secret `DEPLOY_WEBHOOK_URL` = cette URL.
   Le jeton est le seul mot de passe : garde l'URL secrète.
4. **stable** : *Projects → New*, nom `gloubi-stable`, colle `stable/compose.yaml`, et dans son
   `.env` (voir `stable/.env.example`) mets `GLOUBI_IMAGE` = une image figée par son digest.

Si le paquet ghcr.io est privé, ajoute le registre dans Arcane (*Registries*, type générique,
hôte `ghcr.io`, ton login GitHub et un jeton qui a le droit `read:packages`). Plus simple :
rends le paquet public (*nous-officiel → Packages → gloubi → Package settings*).

## Passer une version en stable

1. Récupère le digest de la version qui tourne sur latest : *Images* dans Arcane, ou la page du
   paquet sur GitHub (chaque version y a son `sha256:…`). Le commit correspondant est donné par
   `http://<ip-du-vps>:2567/version`.
2. Dans le `.env` de `gloubi-stable` :
   `GLOUBI_IMAGE=ghcr.io/nous-officiel/gloubi@sha256:…`
3. *Redeploy*. Pour revenir en arrière, remets l'ancien digest (garde-le en commentaire dans le `.env`).

Un digest ne change jamais : l'auto-update d'Arcane ne touche pas à stable, même s'il est activé.

## HTTPS et noms de domaine

Les compose exposent des ports bruts. Pour `https://gloubi.ton-domaine`, branche ton reverse proxy
(celui d'Arcane, Traefik, Caddy, Nginx Proxy Manager…) sur les ports 2567 et 2568. Le jeu
utilise des WebSocket sur le même port : la plupart des proxys les laissent passer sans réglage.

## Sauvegardes

Les données des plugins (`ctx.store`) sont un fichier SQLite par instance, dans le volume `data`
de chaque projet (`/data/gloubi.sqlite` dans le conteneur).
