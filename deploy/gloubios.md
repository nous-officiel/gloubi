# GloubiOS sur gloubi-latest

Cette procédure concerne uniquement le projet Arcane **gloubi-latest**.
La [promotion en stable](README.md#passer-une-version-en-stable) reste une opération distincte.
Le plugin s’appelle `gloubios` dans les journaux et dans `plugins.config.json`.
Gloubinder est l’application de rencontres.

Lors du passage de `gloubinder` à `gloubios`, remplacer aussi l’ancien nom dans
toute liste de désactivation personnalisée. Déployer le client et le serveur ensemble.
La route mobile devient `POST /api/plugins/gloubios` et les messages utilisent
le préfixe `gloubios:`. Recharger le jeu sur le PC et scanner un nouveau QR.
L’adresse `/gloubios.html` et les installations du Store restent inchangées.

## Avant de fusionner la PR

1. Relever le SHA de la tête de PR, celui de `main`, la version servie par
   `GET /version` et le digest de l’image **en cours d’exécution** dans Arcane.
   Relever aussi le digest du registre avec
   `docker buildx imagetools inspect ghcr.io/nous-officiel/gloubi:latest`.
   Ils peuvent différer pendant une mise à jour. Conserver le digest de la
   dernière version saine pour le repli. Le tag `latest` peut changer.
2. Vérifier la dernière sauvegarde du volume de données de latest. GloubiOS
   ne migre pas SQLite. Les sessions QR et les liaisons résident en mémoire.
   Prévenir les joueurs que le redémarrage impose un nouvel appairage.
3. Vérifier que la PR est à jour, sans conflit, et que la CI du SHA retenu est verte.
   Si le SHA change, refaire les vérifications. Après accord, fusionner la PR
   avec la méthode squash. Ne pas pousser directement sur main.

Pour reproduire la CI en local, utiliser Node 26 et la version de pnpm du dépôt.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm build
pnpm exec playwright install --with-deps chromium
pnpm smoke:client
```

La commande finale enchaîne deux clients 3D puis `pnpm smoke:mobile`.
Le scénario mobile utilise une partie en mémoire, huit clients et Chromium tactile.
Il contrôle aussi le refus d’une requête sans secret, le retrait du code de l’URL,
le refus du deuxième scan et la révocation au départ. Si le plugin est désactivé
par configuration, le test attend une route absente (404).

## De la fusion au service réel

Dans GitHub Actions, suivre **Deploy latest** pour le SHA de fusion.
Contrôler successivement la CI, la publication de l’image et le job webhook.
Le webhook est facultatif. En son absence, Arcane vérifie périodiquement le tag.
Un job vert ne confirme pas la version servie par le VPS.
Si une autre fusion remplace ce run, identifier le SHA réellement publié avant de conclure.

Sur le domaine HTTPS de latest, renseigner `GLOUBI_URL` sans barre finale et
`SHA_ATTENDU` avec le SHA complet de la fusion. Ne pas utiliser l’URL de stable.

```sh
set -eu
: "${GLOUBI_URL:?}" "${SHA_ATTENDU:?}"
curl -fsS "$GLOUBI_URL/version" | node -e '
  const version = JSON.parse(require("node:fs").readFileSync(0, "utf8")).version
  if (version !== process.argv[1]) throw Error("Version servie " + version)
' "$SHA_ATTENDU"
curl -fsS "$GLOUBI_URL/gloubios.html" | grep -F '<title>GloubiOS</title>'
test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
  --data '{}' "$GLOUBI_URL/api/plugins/gloubios")" = 403
```

Dans le jeu, vérifier les points suivants.

- **U** ouvre le téléphone, **J** laisse le téléphone fermé et **E** agrandit
  le QR près de l’abribus. Le QR est privé et à usage unique pendant trois minutes.
- Sur un vrai téléphone, le scan mène à l’accueil sans créer un autre avatar.
  Si le navigateur perd le fragment, saisir les 12 caractères du panneau.
- Installer GloubiZik, jouer et écouter depuis un deuxième PC proche.
  Tester la sourdine dans le panneau U. Vérifier que les autres sons restent actifs.
- Déconnecter depuis le PC et recharger le téléphone. La liaison doit être refusée.
  Une liaison expire aussi après 30 minutes ou au départ du joueur.

Surveiller les redémarrages, les plugins désactivés, les erreurs 5xx,
les délais des POST et les retards de jeu. Un 403 après expiration est normal.
Ne jamais journaliser de corps de requête, QR, code ou secret de liaison.
Les tests locaux de charge ne prédisent pas la latence du VPS.

## En cas d’incident

Suspendre toute promotion et noter heure, SHA, digest et symptômes. Vérifier d’abord
les routes HTTPS et le SHA servi en cas de 404 inattendu. Si les sessions se croisent,
si l’appairage est indisponible sur la bonne version ou si le jeu régresse,
demander l’autorisation de repli.

- **Retour à l’image saine**. Dans le projet latest uniquement, remplacer temporairement
  l’image de `deploy/latest/compose.yaml` dans Arcane par
  `ghcr.io/nous-officiel/gloubi@sha256:<digest_sain>` et régler le label
  `com.getarcaneapp.arcane.updater` à `'false'`. Redéployer en gardant le même
  volume. Vérifier `/version`, la connexion de deux joueurs et la progression.
  Si la version saine précède GloubiOS, la page mobile et sa route seront absentes.
- **Désactivation ciblée**. Dans une PR dédiée, ajouter `"gloubios"` au tableau
  `disabled` existant de `plugins.config.json`. Reconstruire et redéployer client
  et serveur ensemble. Le client lit cette configuration à la compilation.
  Vérifier la disparition du panneau U, la réponse 404 du POST et les autres plugins.

Ne rétablir le tag et l’actualisation automatique de latest qu’après validation
du correctif. Ne pas restaurer SQLite pour un simple changement d’image.
