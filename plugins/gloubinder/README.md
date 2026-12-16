# GloubiOS

Appuie sur **J** pour relier ton téléphone à ta partie. Pendant une bataille, le mode stratégie garde la priorité sur **J** pour son meneur.

Sur la Place, approche de l’abribus 404 (x = 7, z = −13). Ses six pubs changent toutes les 40 secondes. Appuie sur **E** pour agrandir le QR, puis scanne le QR privé sous trois minutes. Pour tester
sans téléphone, clique sur le QR. Si le QR perd son code pendant la connexion,
recopie les 12 caractères affichés sous le QR dans le formulaire mobile. Le bouton **Nouveau QR** invalide le précédent.

Le QR et le code manuel ouvrent directement l’accueil de GloubiOS, même au premier scan.
Les pubs de l’abribus présentent Gloubinder. Le téléphone propose aussi les notifications,
les réglages, la calculatrice taxée, le suivi de Vanessa et les quatre dessins de
GlouP*rn dont tu peux toucher les mosaïques. Le rond ramène à l’accueil.

## Gloubi Store

Trois applis facultatives se lancent depuis le Store ou leur icône sur l’accueil.
GloubiFlan demande de démouler à trois secondes, avec une tolérance de 0,15 s.
GloubiPif combine deux ingrédients pour composer neuf parfums.
L’installation fictive mémorise uniquement un indicateur par appli dans le
localStorage du navigateur. GloubiFlan et GloubiPif fonctionnent localement.

## GloubiZik

Installe GloubiZik et choisis Gloubiano, Gloubipette, Gloubifion ou Gloubipoule.
Les huit touches vont de do à do. Clique dans le jeu sur le PC pour activer le son.
Le bouton **Couper GloubiZik** du panneau **J** masque les notes et coupe les
instruments sur ce navigateur sans couper les autres sons.

Chaque frappe envoie uniquement un numéro de touche et d’instrument avec la clé
de liaison. Le serveur identifie le musicien et relaie aux joueurs à moins de 40 m.
Le client utilise les sons spatialisés du jeu. Les accords de trois notes sont possibles,
puis le serveur autorise une nouvelle frappe toutes les 125 ms par musicien.
La latence dépend du réseau. Aucune frappe n’est rejouée automatiquement.

## Gloubinder

L’application de rencontres approuvée par absolument personne.

Si tu veux jouer, ouvre Gloubinder, passe à gauche ou matche à droite.
Choisis une réponse. Le portrait tourne six secondes autour de ton personnage,
les autres joueurs voient le portrait et toi seul reçois la chute. J permet de
revoir l’état de la liaison et de déconnecter le téléphone.

## Tester à deux écrans

Utilise une adresse accessible depuis les deux appareils. Sur un réseau local
de confiance, ouvre le jeu sur le PC avec l’adresse LAN du serveur, pas localhost.
Sur un aperçu privé, connecte d’abord le navigateur du téléphone à l’aperçu puis
reviens au PC et génère un QR neuf. Ne partage jamais une capture du QR actif.

- Vérifie que le nombre d’avatars reste identique après le scan.
- Recharge le téléphone pendant le dialogue. Depuis l’accueil, rouvre Gloubinder et retrouve la même question.
- Essaie le même QR dans un autre navigateur. Le deuxième scan doit échouer.
- Réponds avec un autre joueur à côté et vérifie que cet autre joueur ne voit pas la réplique privée.
- Ferme la partie PC puis recharge le téléphone. La liaison doit être révoquée.

## Fonctionnement

Le PC passe par les messages habituels du plugin. Le mobile charge uniquement
gloubios.html et ses ressources, puis appelle POST /api/plugins/gloubinder.
Pas de room supplémentaire, de compte mobile ou de données persistées côté serveur.
Le premier scan échange le secret du fragment d’URL contre un secret limité à ce
plugin (30 minutes, sessionStorage de l’onglet). Un rechargement du PC nécessite
un nouvel appairage. Les cartes et dialogues sont dans profils.ts.

## Vérifications automatiques

- `pnpm check` inclut les tests de règles et de révocation.
- Après `pnpm build`, lance `pnpm exec tsx --no-experimental-webstorage plugins/gloubinder/smoke.ts`
  avec Chromium installé pour Playwright ou CHROMIUM_PATH défini. Ce test démarre
  une partie isolée en mémoire avec huit clients et un navigateur mobile simulé.
