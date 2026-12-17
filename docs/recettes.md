# Recettes

« Je veux… » → le plus court chemin. Chaque recette part d'un plugin neuf (`pnpm new-plugin mon-idee`).
L'API complète est dans [`plugins.md`](plugins.md).

## Un objet dans le monde

```ts
// server.ts
ctx.on("world:ready", () => {
  const id = ctx.world.create();
  ctx.component("transform")!.add(id, { x: 3, y: 1, z: 0 });
  ctx.component("shape")?.add(id, { kind: "cylinder", sx: 1, sy: 2, sz: 1, color: "#33aaff" });
  // Avec ça il tombe, roule et se fait pousser :
  ctx.component("body")?.add(id, { shape: "box", sx: 1, sy: 2, sz: 1, mass: 2 });
});
```

Sans `body`, l'objet reste où tu le mets. `mass: 0` = immobile mais solide (mur, plateforme).
Pour qu'il bouge tout seul (plateforme, bras qui tourne) : `mass: 0, kinematic: true`, puis modifie
son `transform` à chaque `tick` ; il pousse et porte ce qu'il touche.
Exemples complets : `plugins/arena/` (simple), `plugins/archipel/` (îles, tremplins, bras tournants).

Pour qu'il éclaire la nuit (lampe, feu, enseigne) : `ctx.component("lumiere")?.add(id, { couleur:
"#ffd59a", portee: 10, dy: 0.5 })`, et un `glow: 1` sur sa forme pour qu'il se voie de loin.

Le monde est un archipel : la Place (y = 0, rayon 24) au centre, quatre îles autour (nord, est,
sud, ouest, à 56-58 du centre) et l'Île Céleste en l'air. Les positions sont dans
`plugins/archipel/lieux.ts` : pose ton idée quelque part de libre, ou bâtis ta propre île plus loin.

## Une action au clavier

```ts
// client.ts
export default function setup(ctx: ClientContext) {
  const isTyping = () => document.activeElement instanceof HTMLInputElement
    || document.activeElement instanceof HTMLTextAreaElement;
  addEventListener("keydown", (e) => {
    if (e.code === "KeyF" && !e.repeat && !isTyping()) ctx.send("boum");
  });
}

// server.ts
ctx.onMessage("boum", z.object({}), (from) => {
  const me = ctx.component("transform")!.get(from);
  if (!me) return;
  for (const [id, t] of ctx.component("transform")!.entries()) {
    const dx = t.x - me.x, dz = t.z - me.z, d = Math.hypot(dx, dz);
    if (id !== from && d > 0 && d < 5) ctx.emit("physics:impulse", { id, x: (dx / d) * 8, y: 4, z: (dz / d) * 8 });
  }
});
```

Exemple complet : `plugins/example-hello/` (touche H).

Le message part à l'appui et l'effet revient après un aller-retour réseau : parfait pour une action
ponctuelle. Pour ce qui doit répondre **à l'instant** (bouger, viser, tirer), voir la recette suivante.

## Une commande qui répond tout de suite (déplacement, visée, tir)

Une **entrée** (envoyée à chaque pas, dans l'ordre) plutôt qu'un message, et, si l'effet doit se voir
sans attendre le serveur, une **prédiction** côté client. Le modèle : `plugins/movement/` (l'entrée
`move`) et `plugins/physics/client.ts` (qui prédit le joueur avec Havok). Le détail est dans
[`plugins.md`](plugins.md#entrées--ce-que-le-joueur-veut-faire-à-chaque-pas).

```ts
// types.ts : declare module "@gloubi/shared" { interface Inputs { dash: { go: boolean } } }

// server.ts : un dash. Le client dit seulement « dash ! », le serveur décide de l'effet.
ctx.defineInput("dash", { go: "boolean" });
ctx.on("tick", () => {
  for (const [id] of ctx.component("player")!.entries()) {
    if (ctx.input("dash", id)?.go) ctx.emit("physics:impulse", { id, x: 0, y: 2, z: 6 });
  }
});

// client.ts
const dash = ctx.input("dash");
addEventListener("keydown", (e) => { if (e.code === "KeyE" && !e.repeat) dash.go = true; });
```

Sans prédiction, ce dash se voit après un aller-retour. Pour qu'il parte tout de suite, rejoue-le
dans un `ctx.predict` (même effet que le serveur, sur la simulation locale) ou demande au plugin
`physics` un point d'accroche pour les impulsions prédites.

## Un modèle 3D, une texture, un ciel, un son

`pnpm asset` va chercher des fichiers gratuits (CC0 : Poly Haven, ambientCG, KayKit, Kenney),
les allège et les range dans ton plugin. Mots-clés en anglais.

```bash
pnpm asset cherche barrel --type modele      # aussi : texture, ciel, son
pnpm asset prends kaykit-dungeon:barrel_large mon-idee
```

`prends` écrit `plugins/mon-idee/assets/barrel-large.glb`, note sa provenance dans
`assets/CREDITS.md` et affiche sa taille en mètres et le code pour le charger. Un personnage
animé : garde seulement tes animations avec `--anims Idle,Walking_A` (sinon plusieurs Mo).
Ton propre modèle (Blender, Meshy…) : `pnpm asset optimise mon-modele.glb` réduit textures et
données inutiles. Chaque joueur télécharge ces fichiers : vise moins de 1,5 Mo chacun.

Pour poser le modèle dans le monde sans écrire de code d'affichage, le composant `modele`
(plugin render) : le client annonce le fichier, le serveur pose des entités.

```ts
// client.ts
import url from "./assets/barrel-large.glb?url";
ctx.emit("render:modele", { nom: "tonneau", url });

// server.ts : à "world:ready" ; dy décale le modèle (utile si la boîte de collision est centrée)
const id = ctx.world.create();
ctx.component("transform")!.add(id, { x: 3, y: 0.55, z: 2 });
ctx.component("modele")?.add(id, { nom: "tonneau", echelle: 0.55, dy: -0.55 });
ctx.component("body")?.add(id, { shape: "box", sx: 1, sy: 1.1, sz: 1, mass: 0 });
```

Un son se joue avec le plugin `son`, sans fichier : `ctx.emit("son:jouer", { son: "choc", sur: id })`
(sons prêts, ou tes paramètres [ZzFX](https://killedbyapixel.github.io/ZzFX/)), ou avec un
fichier pris par `pnpm asset` (`son: url`). Le serveur veut un son : il envoie un message à son
client.ts, qui émet.

## Une donnée sur les joueurs (pv, score, équipe…)

Définis un composant, ajoute-le à l'arrivée : tous les clients le voient.

```ts
// types.ts
declare module "@gloubi/shared" {
  interface Components { score: { points: number } }
}
export {};

// server.ts
const score = ctx.defineComponent("score", { points: "int32" });
ctx.on("player:join", ({ id }) => score.add(id));

// client.ts : affiche son propre score
const el = ctx.ui.appendChild(document.createElement("div"));
ctx.onFrame(() => { el.textContent = `${ctx.component("score").get(ctx.selfId)?.points ?? 0} pts`; });
```

## Sur l'Île Sauvage : un lieu, une arme, un danger

L'île est 150 m sous l'archipel (plugin `ile-sauvage`) ; on y tombe en parachute, on s'y bat
(plugin `combat`). Son relief se calcule partout pareil, sans réseau :

```ts
import { grille, LIEUX, solMonde } from "../ile-sauvage/terrain.js";
const g = grille();                        // une fois (≈ 0,5 s)
const y = solMonde(120, -40, g);           // le sol à (120, -40), en y du monde
```

- Un objet à ramasser : une entité avec `transform` + `butin { sorte, retour }` (`sorte` : une
  arme de `plugins/combat/armes.ts`, `"soin"` ou `"munitions"`). Une nouvelle arme : une ligne
  dans `armes.ts` et un modèle `assets/<nom>.glb` dans `plugins/combat/`.
- Blesser ou soigner : `ctx.emit("combat:degats", { id, montant, cause: "lave" })` (négatif = soin).
- Un abri sûr : écoute `combat:zone` et mets `sure = true` là où tu veux.
- Un sol en relief à toi : `ctx.emit("physics:terrain", { id, x, y, z, size, n, heights })` côté
  serveur **et** client (pour la prédiction), puis dessine-le côté client.

## Un boss

Un plugin qui dépend de `boss` et déclare son espèce : `ctx.emit("boss:espece", { id, espece })`.
Le socle (`plugins/boss/`) construit son bâtiment sur l'Île Sauvage, gère le pupitre, les salles,
le multiplicateur selon le nombre de joueurs, les morts dans les gradins et le butin. Toi : le
faire bouger et attaquer (`tick`), le dessiner (client). Mode d'emploi dans
`plugins/boss/README.md`, exemple complet dans `plugins/maestro/`.

Un objet que ton boss lâche et que le combat ne connaît pas : pose un `butin` de ta sorte, et
écoute `combat:ramasse` (mets `pris = true`). Un unique : une ligne dans `plugins/combat/armes.ts`
avec `rarete: "unique"`.

## Un objectif de la carte (et le prestige)

Les objectifs sont communs à tous et gardés en base (plugin `progression`, touche O). Ton plugin
déclare les siens quand on les lui demande, et signale ses progrès ; pas besoin de `dependsOn` :

```ts
import type {} from "../progression/types.js";

ctx.on("progression:declarer", (d) => {
  // d.prestige : plus il monte, plus la cible peut être haute
  d.objectifs.push({
    id: "mon-plugin:pieges",
    titre: "Déclencher 20 pièges",
    cible: 20 * (1 + d.prestige),
    unite: "pièges",
    // Sa constellation dans le ciel (facultatif) : un chemin SVG au trait dans 100 × 100.
    dessin: "M20 80 L50 20 L80 80 Z M35 60 L65 60",
  });
});
ctx.emit("progression:avance", { id: "mon-plugin:pieges", ajoute: 1, par: nom }); // ou { valeur: 1 } pour du fait / pas fait
```

À 100 %, un bouton sort sur l'Île Céleste et relance tout au prestige suivant : si ton plugin
garde un état de partie (scores, stock, records), efface-le dans `ctx.on("progression:relance", …)`.
Pour rendre ton idée plus dure avec le prestige : `const d = { facteur: 1, prestige: 0 };
ctx.emit("progression:difficulte", d)` (exemple : les pv des boss). Détails dans `plugins/progression/README.md`.

## Réagir à ce que fait un autre plugin

Écoute ses événements, lis ou modifie ses composants. Pour changer une règle d'un autre plugin,
charge-toi après lui (`dependsOn` ou `priority` plus grande) et modifie le payload :

```ts
// Plus personne ne saute plus haut que 3 (le composant move vient du plugin movement)
ctx.on("tick", () => {
  for (const [, m] of ctx.component("move")?.entries() ?? []) m.jumpSpeed = Math.min(m.jumpSpeed, 3);
});
```

Si une idée a besoin d'un point d'accroche que l'autre plugin n'offre pas, ajoute-le chez lui
(un `ctx.emit("lui:avant-x", data)` qu'il respecte ensuite) : c'est une amélioration, pas une casse.

## Proposer un point d'accroche aux autres

```ts
// types.ts
declare module "@gloubi/shared" {
  interface GameEvents { "pieges:declenche": { id: string; degats: number } }
}

// server.ts : les autres plugins peuvent modifier `degats` avant qu'on l'applique
const coup = { id, degats: 10 };
ctx.emit("pieges:declenche", coup);
hp.value -= coup.degats;
```

## Retenir quelque chose entre deux parties

```ts
const best = ctx.store.get<number>("record") ?? 0;
if (points > best) ctx.store.set("record", points);
```

Exemple complet : `plugins/chat/` (historique conservé). Pour ce qui appartient à **un** joueur
(sa collection, son record), range-le sous son compte, `ctx.store.set("record:" + compte, …)`,
jamais sous son pseudo : voir « Ce qui appartient à un joueur » dans `docs/plugins.md`
(exemples : `plugins/bestioles/`, `plugins/santiag-air-race/`).

## Expliquer mon idée aux joueurs (les guides de Gloubinette)

Gloubinette, sur la Place, répond aux questions des joueurs (touche E). Tout ce qu'elle sait est
dans `plugins/guide/sujets.ts` : à chaque évolution du jeu, mets-le à jour dans la même PR.

```ts
{
  cle: "pluie",
  plugins: ["pluie-de-grenouilles"],          // les dossiers que ce sujet explique
  titre: "La pluie de grenouilles",
  emoji: "🐸",
  requiert: "grenouille",                      // un composant du plugin : éteint, le sujet se cache
  motsCles: "pluie grenouille grenouilles meteo parapluie", // ce que les joueurs taperont, sans accents
  touches: [["U", "ouvrir le parapluie"]],
  questions: [{ q: "Comment s'abriter ?", r: "Appuie sur U : le parapluie tient 10 secondes." }],
}
```

Un petit ajout va dans un sujet existant (une touche, une question, le nom du plugin dans
`plugins`). Écris pour un joueur, pas pour un codeur : où aller, quelle touche, ce que ça fait, les
chiffres utiles. `guide.test.ts` refuse un plugin absent de tous les sujets (et de `SANS_GUIDE`,
réservé à ce qui n'a rien à expliquer) ; ajoute-y une question tapée « comme on parle » pour
vérifier que la recherche trouve ta réponse.

## Montrer quelque chose à l'écran

`ctx.ui` est ton calque HTML. Exemple complet avec un champ de saisie : `plugins/chat/client.ts`.
Pour du texte venant d'un joueur, utilise `textContent`.

L'écran est rangé par le plugin `ecran` : chaque sorte d'info a sa place, pour que rien ne se
superpose. Ne pose pas ton élément n'importe où, range-le :

```ts
import type {} from "../ecran/types.js";

// Un message passager (« Prêt accordé », « Gros Minet a fait caca ») : une notification à droite,
// 3 au plus, qui s'efface seule et reste dans le journal du chat (onglet Jeu).
ctx.emit("ecran:notif", { texte: "🏦 Prêt accordé : +50 B$", ton: "ok" }); // alerte, ok, info, neutre

// Un élément qui dure : crée-le, remplis-le, cache-le (`hidden`) comme d'habitude, et range-le.
const etat = ctx.ui.appendChild(document.createElement("div"));
ctx.emit("ecran:placer", { el: etat, zone: "encours" }); // ou "action", "monnaies", "outils", "evenement"
```

Les zones : `outils` (barre du haut à gauche : pseudo, micro…), `evenement` (centre de la barre :
boss, vol de fusée), `monnaies` (barre du haut à droite, une monnaie par élément), `encours` (colonne
de gauche : ce qui dure), `action` (en bas au centre : « E : parler à … »). `ecran` annule la
position de ton élément et l'habille comme ses voisins ; `dataset.ecranTon = "alerte"` change la
couleur de son liseré dans « En cours ». Garde les grands moments (un boss vaincu, un objectif
atteint) au centre de l'écran, s'ils sont rares. Voir `plugins/ecran/types.ts`.

## Afficher autrement les entités

`plugins/render/client.ts` affiche toutes les `shape`. Pour un rendu à toi (modèle 3D, particules,
effet), lis les composants avec `ctx.component(…).onAdd` et crée tes meshes dans `ctx.scene`.
Pour remplacer complètement le rendu, éteins `render` dans `plugins.config.json`.
Exemple avec un modèle 3D (`.glb`) dont le squelette suit des corps physiques (pantin) : `plugins/peeps/`.

## Un mode de jeu (manches, équipes, score)

Un plugin serveur qui garde l'état de la partie dans des variables, avance dans `tick`,
annonce les étapes avec `ctx.broadcast` et les rend visibles avec un composant
(par ex. une entité « partie » avec `{ phase, chrono }`). Les autres plugins écoutent tes
événements (`"mon-mode:debut"`, `"mon-mode:fin"`).

## Tester sans navigateur

```ts
// mon-plugin.test.ts : voir plugins/chat/chat.test.ts pour un faux ctx complet
import { describe, expect, it } from "vitest";
```

`pnpm smoke` lance aussi de vrais bots qui envoient des messages aléatoires à tous les plugins.
