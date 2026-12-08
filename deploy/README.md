# Déployer gloubi sur un VPS

Deux instances, chacune avec sa propre base de données :

| Instance | Image | Quand elle change |
|---|---|---|
| **latest** | `ghcr.io/nous-officiel/gloubi:latest` | toute seule, à chaque fusion sur `main` (via le webhook) |
| **stable** | une image figée par son digest (`…@sha256:…`) | quand **tu** lances `./promote.sh` |

Pas d'étiquette à gérer : GitHub ne pousse que `latest`. Le digest sert d'identifiant
exact d'une image. `stable` en garde un, et le précédent pour revenir en arrière.

```
GitHub (fusion sur main)
  └─ Actions : tests → build → push ghcr.io/…/gloubi:latest → POST signé vers le webhook
VPS (docker compose, ce dossier)
  caddy   :80/:443   HTTPS auto ; latest.<domaine> → latest, <domaine> → stable, /hooks/* → webhook
  latest             tire la nouvelle image et redémarre à chaque appel du webhook
  stable             ne bouge pas tant que tu ne lances pas ./promote.sh
  webhook            vérifie la signature HMAC puis lance « docker compose pull/up latest »
```

Quand une instance redémarre, les joueurs connectés voient la page se recharger toute seule.

## Installation (une fois)

Prérequis : Docker et le plugin compose sur le VPS, deux noms de domaine (ou sous-domaines)
qui pointent vers son IP, ports 80 et 443 ouverts.

```bash
git clone https://github.com/nous-officiel/gloubi.git && cd gloubi/deploy
cp .env.example .env
openssl rand -hex 32          # → colle-le dans .env (DEPLOY_WEBHOOK_SECRET) et dans GitHub
nano .env                     # domaines
docker compose up -d
./promote.sh                  # fige stable sur l'image actuelle de latest
```

Si le paquet ghcr.io est privé (page *Packages* du dépôt), connecte d'abord le VPS
avec un jeton GitHub qui a le droit `read:packages` :
`docker login ghcr.io -u <ton-login>`. Le webhook réutilise ces identifiants.

Côté GitHub (*Settings → Secrets and variables → Actions*) :

- `DEPLOY_WEBHOOK_URL` = `https://latest.<ton-domaine>/hooks/deploy`
- `DEPLOY_WEBHOOK_SECRET` = le même secret que dans `.env`

Sans ces deux secrets, la CI pousse l'image et s'arrête là (rien n'échoue).

## Au quotidien

```bash
./promote.sh              # stable ← ce qui tourne sur latest en ce moment
./promote.sh previous     # retour à la version stable d'avant
./promote.sh ghcr.io/nous-officiel/gloubi@sha256:…   # une image précise
docker compose logs -f webhook latest                # suivre un déploiement
curl https://latest.<ton-domaine>/version            # le commit qui tourne
```

Redéployer latest à la main : `docker compose pull latest && docker compose up -d latest`.

## Sauvegardes

Les données des plugins (`ctx.store`) sont dans les volumes `gloubi_latest-data` et
`gloubi_stable-data` (un fichier SQLite chacun). Pour copier celle de stable :

```bash
docker compose cp stable:/data/gloubi.sqlite ./stable-$(date +%F).sqlite
```

## Sécurité

Le conteneur `webhook` a accès au socket Docker : il a donc la main sur tout le VPS.
Il ne fait qu'une chose : vérifier la signature HMAC-SHA256 du corps de la requête avec
ton secret, puis lancer une commande fixe. Personne ne peut lui passer de commande.
Si tu as déjà un reverse proxy sur le VPS (Traefik, nginx…), retire le service
`caddy` et route les deux domaines vers les ports 2567 de `latest` et `stable`, ainsi que
`/hooks/` vers le port 9000 de `webhook`.
