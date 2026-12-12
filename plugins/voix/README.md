# voix : chat vocal de proximité

On entend les joueurs proches : plein volume à moins de 4 m, de plus en plus faible jusqu'à 40 m,
plus sourd au loin, et du côté où ils se trouvent (spatialisation HRTF : au casque, on distingue
aussi devant et derrière). L'oreille est à la place du personnage, tournée comme la caméra.

| Touche | Effet |
|---|---|
| `M` | ouvrir son micro (la première fois : une fenêtre explique, puis le navigateur demande l'autorisation), ensuite le couper / le rouvrir |
| `T` | tenir pour parler, en mode « appuyer pour parler » |
| bouton ⚙ (ligne du pseudo) | réglages : détection de voix ou appuyer pour parler, sensibilité, choix du micro, volume des voix, « ne plus entendre personne », volume et sourdine de chaque joueur proche |

Au-dessus des têtes : des barres vertes quand un joueur parle (orange si sa voix n'arrive pas
jusqu'à toi), un micro barré s'il a coupé son micro, un casque barré s'il a coupé les voix.

## Comment ça marche

- **La voix ne passe pas par le serveur du jeu.** Elle va de navigateur à navigateur (WebRTC, codec
  Opus, 32 kbit/s au plus, presque rien pendant les silences). Rien n'est enregistré.
- **Le serveur décide qui est relié à qui** (`server.ts`) : deux joueurs à moins de 48 m dont l'un au
  moins a un micro, jusqu'à 58 m, 10 liaisons par joueur au plus (les plus proches). Il ne relaie
  les messages de mise en relation qu'entre joueurs reliés : on ne peut pas écouter de loin.
- **Le client** : `micro.ts` (capture, détection de voix), `liaisons.ts` (WebRTC, spatialisation),
  `client.ts` (interface), `regles.ts` (distances et courbes, partagées avec le serveur, testées).
- Pour les autres plugins : le composant `voix` (`micro` 0/1/2, `sourd`, `parle`) et l'événement
  serveur `voix:parle` `{ id, oui }`.
- Console du navigateur : `gloubiVoix.etat()` (micro, liaisons, distances, niveaux, et `chemin` : `direct` ou `relais`).

## Réseau : STUN gratuit par défaut, relais TURN en option

Pour se joindre directement, deux navigateurs demandent leur adresse publique à un serveur STUN
(ceux de Cloudflare et de Google, gratuits, rien à configurer). Ça suffit pour la plupart des box.
Certains réseaux (4G/5G, entreprise, université) l'empêchent : la liste des joueurs proches affiche
alors « liaison impossible ». Il faut dans ce cas un **relais TURN**, par lequel la voix transite.

Pour savoir par où passe une voix : dans les réglages, la liste des joueurs proches affiche
« direct » ou « relais » à côté de la distance. « direct » est le cas normal, même avec un relais
configuré : il ne sert que si le direct échoue. Pour vérifier qu'un relais marche, le plus sûr est
`GLOUBI_VOIX_RELAIS_SEUL=1` le temps d'un essai : tout le monde doit alors afficher « relais ».

Variables d'environnement du serveur (toutes facultatives) :

| Variable | Rôle |
|---|---|
| `GLOUBI_VOIX_CF_TURN_ID`, `GLOUBI_VOIX_CF_TURN_TOKEN` | une clé TURN de Cloudflare Realtime (tableau de bord Cloudflare → Realtime → TURN). Le serveur demande pour chaque joueur des identifiants valables 24 h ; la clé ne quitte pas le serveur. 1 000 Go gratuits par mois, puis 0,05 $ par Go (une heure de voix relayée entre deux joueurs : environ 15 Mo). |
| `GLOUBI_VOIX_TURN_URLS`, `GLOUBI_VOIX_TURN_SECRET` | ton propre relais coturn (`deploy/turn/`, pas à pas dans `deploy/README.md`), adresses séparées par des virgules. Le secret est partagé avec coturn (`use-auth-secret`) : le serveur fabrique pour chaque joueur des identifiants valables 24 h, le secret ne quitte pas le serveur. |
| `GLOUBI_VOIX_TURN_USER`, `GLOUBI_VOIX_TURN_PASS` | à la place du secret, pour un relais à identifiants fixes. Ils sont envoyés tels quels aux joueurs. |
| `GLOUBI_VOIX_STUN` | remplace les serveurs STUN par défaut (vide : aucun). |
| `GLOUBI_VOIX_RELAIS_SEUL=1` | tout passe par le relais : les joueurs ne voient plus l'adresse IP les uns des autres (sans relais configuré, plus aucune voix ne passe). |

À savoir : en liaison directe, deux joueurs reliés peuvent connaître l'adresse IP l'un de l'autre
(comme dans tout jeu ou appel pair-à-pair). Entre amis c'est sans importance ; pour un serveur
ouvert à des inconnus, utiliser `GLOUBI_VOIX_RELAIS_SEUL=1` avec un relais.

## Limites connues

- Au-delà d'une dizaine de voix au même endroit, il faudrait un serveur de médias (SFU, par exemple
  LiveKit) plutôt que des liaisons directes : d'où la limite de 10 liaisons par joueur.
- Sans casque, le navigateur enlève l'écho, mais pas toujours parfaitement (surtout sur mobile).
- iPhone : quand le micro est ouvert, iOS bascule le son en mode « appel » (qualité moindre).

## Tester

`pnpm test` couvre les règles et le serveur. Pour la voix elle-même, deux navigateurs Chromium
avec un faux micro : `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`
(Playwright : `context.grantPermissions(["microphone"])`), puis `gloubiVoix.etat()` dans chaque page :
`etat: "ok"` et un `niveau` qui bouge chez celui qui écoute.
