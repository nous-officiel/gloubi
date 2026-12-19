import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CABINET, PORTEE as PORTEE_CABINET } from "../comptable/regles.js";
import { CENTRE, PORTEE_TABLE } from "../syndicat/regles.js";
import { pieces } from "./server.js";
import { chercher, GUIDE, PORTEE, SUJETS } from "./sujets.js";

/** Ce qui s'ouvre déjà avec E sur la Place : [quoi, x, z, portée]. Trop près, E ouvrirait les deux. */
const E_AILLEURS: Array<[string, number, number, number]> = [
  ["écran compta", -4, 9, 2.8],
  ["écran compta", 0, 9, 2.8],
  ["écran compta", 4, 9, 2.8],
  ["guichet du banquier", 8.5, 10.4, 3],
  ["cabinet comptable", CABINET.x, CABINET.z, PORTEE_CABINET],
  ["table du syndicat", CENTRE.x, CENTRE.z, PORTEE_TABLE],
  ["tremplin des santiags", 16, 8, 7],
];

/**
 * Les plugins qui n'ont rien à expliquer à un joueur (technique, exemple, le guide lui-même). Tous
 * les autres doivent figurer dans le `plugins` d'un sujet de sujets.ts.
 */
const SANS_GUIDE = ["avatars", "example-hello", "guide", "physics", "render", "son"];

describe("guide", () => {
  it("Gloubinette connaît tous les plugins", () => {
    const dossiers = readdirSync(join(import.meta.dirname, ".."), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const expliques = new Set(SUJETS.flatMap((s) => s.plugins));
    for (const nom of dossiers) {
      expect(
        expliques.has(nom) || SANS_GUIDE.includes(nom),
        `Gloubinette ne connaît pas le plugin « ${nom} » : explique-le dans plugins/guide/sujets.ts (le \`plugins\` d'un sujet, ses touches, ses questions), ou ajoute-le à SANS_GUIDE s'il n'y a rien à expliquer à un joueur`,
      ).toBe(true);
    }
    // Et rien de périmé : un plugin supprimé ou renommé sort du guide.
    for (const nom of [...expliques, ...SANS_GUIDE]) expect(dossiers, `« ${nom} » n'est plus un plugin : retire-le du guide`).toContain(nom);
  });


  it("chaque sujet a une clé unique, des mots-clés et des questions", () => {
    expect(new Set(SUJETS.map((s) => s.cle)).size).toBe(SUJETS.length);
    for (const s of SUJETS) {
      expect(s.motsCles.length, s.cle).toBeGreaterThan(5);
      expect(s.questions.length, s.cle).toBeGreaterThan(0);
      for (const { q, r } of s.questions) expect(q && r, s.cle).toBeTruthy();
    }
  });

  it("le guide ne se tient pas là où E ouvre déjà autre chose", () => {
    for (const [quoi, x, z, r] of E_AILLEURS) expect(Math.hypot(GUIDE.x - x, GUIDE.z - z), quoi).toBeGreaterThan(r + PORTEE);
    expect(pieces()[0]!.forme.kind).toBe("cylinder");
  });

  it("oriente vers la bonne réponse GloubiOS dès le premier résultat", () => {
    const cas: Array<[string[], string]> = [
      [["GloubiOS"], "C’est quoi GloubiOS"],
      [["U", "touche u", "appairage", "connecter mon telephone"], "connecter mon téléphone"],
      [["sans smartphone", "sans téléphone"], "sans smartphone"],
      [["gloubi store", "installer des applis"], "installer des applications"],
      [["Gloubinder"], "trouver l’amour"],
      [["gloubizik", "jouer de la musique"], "jouer de la musique"],
      [["Gloubipoule", "Gloubiano", "Gloubifion", "Gloubipette"], "instruments"],
      [["comment couper la musique ?", "plus de son", "couper GloubiZik"], "couper la musique"],
      [["GlouP*rn", "glouporn"], "GlouP*rn"],
      [["GloubiFlan", "GloubiPif", "Vanessa"], "autres applications"],
      [["abribus 404"], "abribus"],
      [["QR code expiré", "mon telephone se connecte pas"], "QR code"],
      [["déconnecter"], "déconnecter"],
    ];
    for (const [recherches, extrait] of cas) {
      for (const saisie of recherches) {
        const premier = chercher(saisie)[0];
        expect(premier?.sujet.cle, saisie).toBe("gloubios");
        expect(premier?.q, saisie).toContain(extrait);
      }
    }
  });

  it("explique où sont les infos à l'écran (plugin ecran)", () => {
    const cas: Array<[string, string]> = [
      ["où sont les notifications", "Comment l'écran est rangé"],
      ["c'est quoi la cloche", "Comment l'écran est rangé"],
      ["c'est quoi en cours", "Comment l'écran est rangé"],
      ["revoir une notification", "J'ai raté une notification"],
      ["liste des plugins", "🧩 plugins"],
    ];
    for (const [saisie, extrait] of cas) expect(chercher(saisie)[0]?.q, saisie).toContain(extrait);
  });

  it("annonce U dans les bases et limite les raccourcis aux sujets actifs", () => {
    const bases = SUJETS.find((s) => s.cle === "bases")!;
    expect(bases.touches.some(([t, aide]) => t === "U" && aide.includes("GloubiOS"))).toBe(true);
    expect(chercher("Gloubi Store")).toHaveLength(1);
    expect(chercher("U", [bases])).toEqual([]);
    expect(chercher("U", SUJETS, 0)).toEqual([]);
  });

  it("trouve la bonne réponse à des questions tapées comme on parle", () => {
    const premier = (q: string) => chercher(q)[0]?.sujet.cle;
    expect(premier("comment on lance une fusée ?")).toBe("fusee");
    expect(premier("c'est quoi le cours du gloubi")).toBe("gloubis");
    expect(premier("comment je touille la marmite")).toBe("gloubis");
    expect(premier("comment on s’en sert ?")).toBe("compta");
    expect(premier("comment ouvrir la compta")).toBe("compta");
    expect(premier("le banquier veut quoi")).toBe("banquier");
    expect(premier("pourquoi je suis en grève")).toBe("salaires");
    expect(premier("comment remonter de l'ile sauvage")).toBe("sauvage");
    expect(premier("comment battre le maestro")).toBe("boss");
    expect(premier("SANTIAG")).toBe("santiag");
    expect(premier("comment monter les étoiles d'une bestiole")).toBe("bestioles");
    expect(chercher("comment monter les étoiles")[0]?.q).toBe("Comment monter les étoiles d'une bestiole ?");
    expect(chercher("faire évoluer mon canigun")[0]?.q).toBe("Comment faire évoluer une bestiole ?");
    expect(premier("comment construire un mur")).toBe("bestioles");
    expect(premier("comment activer mon micro")).toBe("voix");
    expect(premier("qui m'entend quand je parle")).toBe("voix");
    expect(premier("où voir mes succès de fusée")).toBe("fusee");
    expect(premier("pourquoi mon personnage change en bas")).toBe("sauvage");
    expect(premier("comment faire le tour du monde")).toBe("bateaux");
    expect(premier("où trouver un bateau")).toBe("bateaux");
    expect(premier("comment faire de la voile")).toBe("bateaux");
    expect(premier("mon voilier n'avance pas")).toBe("bateaux");
    expect(premier("jet ski")).toBe("bateaux");
    expect(premier("je me noie dans la mer")).toBe("bateaux");
    expect(premier("on peut tirer sur la lune")).toBe("ciel");
    expect(premier("combien de temps dure la nuit")).toBe("ciel");
    expect(premier("comment me connecter avec google")).toBe("bases");
    expect(premier("le jeu rame")).toBe("bases");
    expect(premier("plein écran")).toBe("bases");
    expect(premier("changer de pseudo")).toBe("bases");
    expect(premier("payer un gréviste en gloubis")).toBe("salaires");
    expect(premier("j'ai marché dans le caca")).toBe("caca");
    expect(premier("pourquoi je pue ?")).toBe("caca");
    expect(premier("comment nettoyer les crottes du chat")).toBe("caca");
    expect(premier("comment avoir des bueno dollars")).toBe("bueno");
    expect(premier("combien coute un kitkat")).toBe("bueno");
    expect(premier("comment gagner des euros automatiquement")).toBe("affaires");
    expect(premier("reparer la cabine telephonique")).toBe("affaires");
    expect(premier("payer un repas au banquier")).toBe("bueno");
    expect(premier("ou est la fosse a balles")).toBe("archipel");
    expect(chercher("encaisser mon chèque")[0]?.sujet.cle).toBe("bueno");
    expect(chercher("comment quoi ?")).toEqual([]);
  });
});
