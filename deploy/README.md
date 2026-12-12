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

## Connexion des joueurs (OIDC)

Sans rien configurer, chacun joue en **invité** : sa progression est rattachée à son navigateur.
Avec un fournisseur OpenID Connect, le HUD propose « se connecter avec … » : la progression suit
alors le joueur sur toutes ses machines (et ce qu'il avait fait en invité rejoint son compte).
Le jeu ne demande que le scope `openid` : il ne connaît ni l'email ni le nom réel, seulement un
identifiant opaque (`sub`) par personne.

### Avec Google (le choix par défaut)

1. [Google Cloud Console](https://console.cloud.google.com/) → un projet (ex. « gloubi ») →
   *Google Auth Platform* → *Branding* : nom de l'appli, email de contact. *Audience* : **External**,
   puis *Publish app* (sinon seuls les « test users » listés peuvent se connecter).
2. *Clients* → *Create client* → **Web application**. *Authorized redirect URIs* : une par instance,
   `https://gloubi-latest.ton-domaine/auth/retour` et `https://gloubi.ton-domaine/auth/retour`.
3. Dans le `.env` de chaque projet Arcane :
   ```
   GLOUBI_OIDC=google
   GLOUBI_OIDC_GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   GLOUBI_OIDC_GOOGLE_CLIENT_SECRET=GOCSPX-…
   ```
   *Redeploy*. Le journal du conteneur dit `connexion OIDC : Google (https://accounts.google.com/)`.

`GLOUBI_URL` (l'adresse publique, qui sert à construire `…/auth/retour`) est déjà fixée par les
`compose.yaml` à partir de `GLOUBI_HOST`.

### Un autre fournisseur

N'importe quel fournisseur OpenID Connect convient (Authentik, Keycloak, Pocket ID, Zitadel,
Microsoft, GitLab…). Pas GitHub ni Discord, qui ne parlent qu'OAuth 2 sans OpenID Connect. Pour
chaque fournisseur, un id dans `GLOUBI_OIDC` (séparés par des virgules : plusieurs boutons) et :

| Variable | |
|---|---|
| `GLOUBI_OIDC_<ID>_ISSUER` | l'issuer (l'URL avant `/.well-known/openid-configuration`), en https |
| `GLOUBI_OIDC_<ID>_CLIENT_ID` | identifiant du client |
| `GLOUBI_OIDC_<ID>_CLIENT_SECRET` | facultatif : sans secret, client public (PKCE seul) |
| `GLOUBI_OIDC_<ID>_NOM` | facultatif : texte du bouton (défaut : l'id) |
| `GLOUBI_OIDC_<ID>_SCOPES` | facultatif (défaut `openid`) |

Ajoute ces variables dans la section `environment` du `compose.yaml` (seules celles de Google y sont).
Les comptes sont liés à (issuer, `sub`) : ajouter un fournisseur plus tard ne casse rien, mais un
joueur qui se connecte avec un autre fournisseur aura un autre compte.

### Sécurité

Code d'autorisation avec PKCE (S256), `state` et `nonce` à usage unique, et un cookie HttpOnly qui
lie le retour au navigateur qui est parti (contre le « login CSRF »). Le secret client et le
`code_verifier` ne quittent jamais le serveur ; l'ID token est vérifié côté serveur (signature par
les clés JWKS du fournisseur, issuer, audience, expiration, nonce). Le jeu remet ensuite au
navigateur son propre jeton de session (256 bits, gardé en localStorage, transmis dans le fragment
de l'adresse de retour, qui n'apparaît dans aucun journal) ; la base n'en garde que l'empreinte
SHA-256. L'adresse de retour est limitée à `GLOUBI_URL`. Une session inutilisée pendant un an expire.

Les tables `comptes`, `identites` et `sessions` sont dans le même fichier SQLite que le reste.

### Essayer en local, sans Google

```
pnpm oidc:local      # un faux fournisseur sur 127.0.0.1:9090, qui demande juste « qui es-tu ? »
GLOUBI_OIDC=local GLOUBI_OIDC_LOCAL_ISSUER=http://127.0.0.1:9090 GLOUBI_OIDC_LOCAL_CLIENT_ID=gloubi-dev pnpm dev
```

## Chat vocal (relais TURN, facultatif)

Le chat vocal de proximité marche sans rien configurer : la voix va directement d'un navigateur à
l'autre. Si des joueurs ne s'entendent pas (réseau mobile, d'entreprise…), ajoute un relais TURN :
une clé Cloudflare Realtime dans le `.env` du projet (`GLOUBI_VOIX_CF_TURN_ID`,
`GLOUBI_VOIX_CF_TURN_TOKEN`). Détails, coût et autres réglages : [`plugins/voix/README.md`](../plugins/voix/README.md).
