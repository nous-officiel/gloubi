# Déployer gloubi avec Arcane

Deux projets Arcane indépendants, chacun avec ses propres données :

| Projet | Fichier | Quand il change |
|---|---|---|
| **gloubi-latest** | [`latest/compose.yaml`](latest/compose.yaml) | tout seul : l'auto-update d'Arcane suit `:latest` (label `com.getarcaneapp.arcane.updater`) |
| **gloubi-stable** | [`stable/compose.yaml`](stable/compose.yaml) | quand **tu** changes l'image dans son `.env` |

Une seule image (`ghcr.io/nous-officiel/gloubi`) sert le jeu et la page web sur le port 2567,
WebSocket compris. Traefik (réseau externe `traefik-net`, entrypoint `websecure`) fait le HTTPS.
Quand le conteneur redémarre, les joueurs voient leur page se recharger toute seule.

Pour GloubiOS, consulter la [procédure de vérification et de repli de latest](gloubios.md).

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

Avant de commencer : le projet Arcane doit avoir le `compose.yaml` actuel (celui d'avant la
connexion des joueurs ne transmet pas les variables `GLOUBI_OIDC…` au conteneur : recolle-le), et
l'image de stable doit dater d'après l'arrivée de la connexion (PR 59).

1. [Google Cloud Console](https://console.cloud.google.com/) → crée un projet (ex. « gloubi ») →
   menu *Google Auth Platform* ([accès direct](https://console.cloud.google.com/auth/overview)) →
   *Get started* : nom de l'appli (« gloubi »), email d'assistance, *Audience* : **External**,
   email de contact, puis *Create*.
2. *Audience* → *Publish app* (statut « In production »). Le jeu ne demande que `openid` : Google
   n'exige alors ni vérification de l'appli ni écran d'avertissement.
3. *Clients* → *Create client* → type **Web application**. Laisse *Authorized JavaScript origins*
   vide. *Authorized redirect URIs* : une par instance, à la lettre près (https, pas de `/` final),
   `https://gloubi-latest.ton-domaine/auth/retour` et `https://gloubi.ton-domaine/auth/retour`.
   *Create* : copie tout de suite le *Client ID* et le *Client secret* (Google ne montre le secret
   en entier qu'à ce moment-là ; perdu, il faut en créer un autre dans la fiche du client).
4. Dans le `.env` de chaque projet Arcane (le même client sert aux deux instances) :
   ```
   GLOUBI_OIDC=google
   GLOUBI_OIDC_GOOGLE_CLIENT_ID=….apps.googleusercontent.com
   GLOUBI_OIDC_GOOGLE_CLIENT_SECRET=GOCSPX-…
   ```
   Puis *Redeploy* (un simple redémarrage ne relit pas le `.env`).

`GLOUBI_URL` (l'adresse publique, qui sert à construire `…/auth/retour`) et l'issuer de Google
(`https://accounts.google.com`) sont déjà fixés par les `compose.yaml`.

Vérifier que ça marche :

- le journal du conteneur dit `[gloubi] connexion OIDC : Google (https://accounts.google.com/)` ;
- dans le jeu, la ligne du compte du HUD (en haut à gauche) propose « se connecter avec Google » ;
- après le passage chez Google, on revient dans le jeu connecté, et la même connexion depuis un
  autre navigateur retrouve la même progression.

Si ça coince :

| Ce qu'on voit | Cause |
|---|---|
| pas de bouton, rien dans le journal | `GLOUBI_OIDC` n'arrive pas au conteneur : `compose.yaml` trop ancien, ou pas de *Redeploy* |
| journal : `ISSUER et CLIENT_ID sont obligatoires` | `GLOUBI_OIDC_GOOGLE_CLIENT_ID` vide ou mal nommé |
| chez Google : `Error 400: redirect_uri_mismatch` | l'URI du client ne vaut pas exactement `https://<GLOUBI_HOST>/auth/retour` ; une modification chez Google peut mettre de 5 minutes à quelques heures à s'appliquer |
| chez Google : `Error 403: access_denied`, appli « en cours de test » | l'appli n'est pas publiée (étape 2) |
| retour au jeu avec « la connexion a échoué » | le détail est dans le journal du conteneur ; le plus souvent un secret mal copié (`invalid_client`) |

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
l'autre. Si des joueurs ne s'entendent pas (réseau mobile, d'entreprise… : « liaison impossible »
dans les réglages de la voix), ajoute un relais TURN. Deux façons, au choix (ou les deux) :

**Cloudflare Realtime** (rien à héberger, 1 000 Go gratuits par mois) : crée une clé TURN dans leur
tableau de bord, puis dans le `.env` de gloubi : `GLOUBI_VOIX_CF_TURN_ID` et `GLOUBI_VOIX_CF_TURN_TOKEN`.

**Ton propre relais** (coturn, [`turn/compose.yaml`](turn/compose.yaml)) :

1. Ouvre vers la machine (pare-feu ; redirection de ports si elle est derrière une box) : 3478 en
   UDP et TCP, et 49160 à 49200 en UDP. TURN ne passe pas par Traefik.
2. *Projects → New* `gloubi-turn`, colle `turn/compose.yaml`, et dans son `.env` (voir
   `turn/.env.example`) : `TURN_SECRET` (un long secret au hasard : `openssl rand -hex 32`) et
   `TURN_EXTERNAL_IP` (l'adresse IP publique de la machine). Déploie.
3. Dans le `.env` de gloubi (latest, stable) : `GLOUBI_VOIX_TURN_SECRET` (le même secret) et
   `GLOUBI_VOIX_TURN_URLS=turn:HÔTE:3478?transport=udp,turn:HÔTE:3478?transport=tcp` (HÔTE : un nom
   de domaine qui pointe sur la machine, ou son adresse IP publique). Recolle le compose de gloubi
   s'il date d'avant le chat vocal, puis *Redeploy*.
4. Vérifie : `GLOUBI_VOIX_RELAIS_SEUL=1` dans le `.env` de gloubi force tout à passer par le relais.
   Si deux joueurs s'entendent ainsi, le relais marche ; retire ensuite la variable (ou garde-la
   pour que les joueurs ne voient pas l'adresse IP les uns des autres). Les logs de `gloubi-turn`
   montrent chaque session.

Limites du relais maison : une adresse IP publique qui change (box sans IP fixe) oblige à mettre à
jour `TURN_EXTERNAL_IP` ; et il n'écoute pas en TLS sur le port 443, que seuls les pare-feu les plus
stricts exigent (Cloudflare le fait). Détails et autres réglages : [`plugins/voix/README.md`](../plugins/voix/README.md).
