import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Saisie } from "../compta/livre.js";
import { contratRempli, ecritureAchat, ecriturePenalite, ecritureVente, nouveauContrat, prime, type Contrat } from "./contrats.js";
import { CONTROLE } from "./lieu.js";
import { atmosphere, bilan, HASARD, MODELES, normaliserConception, orbite, simuler, TERRE } from "./physique.js";
import { dessinPropre } from "../progression/regles.js";
import setup, { type MesSucces } from "./server.js";
import { aLaFin, aLaSauvegarde, auDecollage, type BilanVol, carnetVide, ecussons, fusionner, LUNE, relireCarnet, SUCCES } from "./succes.js";

const tirer = HASARD.tirer;
beforeEach(() => void (HASARD.tirer = () => 0.99)); // pas de panne
afterEach(() => void (HASARD.tirer = tirer));

const modele = (nom: string) => structuredClone(MODELES.find((m) => m.nom.startsWith(nom))!);
const equilibree = (s: { lignes: Array<{ debit: number; credit: number }> }) => s.lignes.reduce((t, l) => t + l.debit - l.credit, 0);

describe("physique", () => {
  it("atmosphère standard : 1,225 kg/m³ au sol, presque rien à 100 km", () => {
    expect(atmosphere(0).rho).toBeCloseTo(1.225, 2);
    expect(atmosphere(11_000).T).toBeCloseTo(216.65, 1);
    expect(atmosphere(100_000).rho).toBeLessThan(1e-6);
  });

  it("orbite circulaire : apogée = périgée, période de ~90 min à 300 km", () => {
    const r = TERRE.R + 300_000;
    const v = Math.sqrt(TERRE.mu / r);
    const o = orbite(0, r, v, 0);
    expect(o.e).toBeLessThan(1e-6);
    expect(o.apogee / 1000).toBeCloseTo(300, 0);
    expect(o.perigee / 1000).toBeCloseTo(300, 0);
    expect(o.periode / 60).toBeGreaterThan(89);
    expect(o.periode / 60).toBeLessThan(92);
    expect(orbite(0, r, v * 1.5, 0).evasion).toBe(true);
  });

  it("bilan : Δv de Tsiolkovski, prix et poussée/poids", () => {
    const b = bilan(modele("Gloubi 9"));
    expect(b.dv).toBeGreaterThan(9_000);
    expect(b.twrDecollage).toBeGreaterThan(1.2);
    expect(b.prix).toBeGreaterThan(1_000);
    expect(b.etages).toHaveLength(2);
  });

  it("normaliserConception borne ce qu'envoie un client", () => {
    const c = normaliserConception({ nom: "", etages: [{ moteur: "??", nombre: 1e9, ergols: -5, diametre: Number.NaN }], charge: -1, coiffe: true, plan: { altitudeCible: 1, vitesseBascule: 1e6, angleBascule: 90, limiteG: 0 } });
    expect(c.nom).toBe("Fusée");
    expect(c.etages[0]).toMatchObject({ moteur: "merlu", nombre: 33, ergols: 50, diametre: 0.5 });
    expect(c.charge).toBe(0);
    expect(c.plan).toMatchObject({ altitudeCible: 150_000, vitesseBascule: 300, angleBascule: 25, limiteG: 1.5 });
  });

  it.each([
    ["Gloubi 9", 250_000],
    ["Ariane Gloubi", 300_000],
    ["Gros Gloubi", 250_000],
  ])("%s atteint son orbite", (nom, cible) => {
    const c = modele(nom);
    const v = simuler(c);
    expect(v.resultat).toBe("orbite");
    const o = orbite(v.x, v.y, v.vx, v.vy);
    expect(o.perigee).toBeGreaterThan(cible - 15_000);
    expect(o.apogee).toBeLessThan(cible + 15_000);
    expect(v.evenements.some((e) => e.texte.startsWith("Max-Q"))).toBe(true);
  });

  it("la fusée de jardin fait un saut de puce et retombe", () => {
    const v = simuler(modele("Fusée de jardin"));
    expect(["crash", "suborbital"]).toContain(v.resultat);
    expect(v.altitudeMax).toBeGreaterThan(10_000);
    expect(v.altitudeMax).toBeLessThan(140_000);
  });

  it("trop lourde : clouée au sol", () => {
    const c = modele("Gloubi 9");
    c.charge = 400_000;
    expect(simuler(c).resultat).toBe("clouee");
  });

  it("une panne d'un moteur à poudre fait tout sauter", () => {
    HASARD.tirer = () => 0;
    expect(simuler(modele("Ariane Gloubi")).resultat).toBe("explosion");
  });
});

describe("contrats", () => {
  const k: Contrat = { id: "C1", client: "GloubiSat", satellite: "Touille-1", masse: 10_000, altitude: 250_000, prime: prime(10_000, 250_000) };

  it("des contrats tirés au hasard, payés plus cher quand c'est lourd ou haut", () => {
    const c = nouveauContrat(4, () => 0.3);
    expect(c.id).toBe("C4");
    expect(c.masse).toBeGreaterThanOrEqual(1_000);
    expect(prime(20_000, 250_000)).toBeGreaterThan(prime(10_000, 250_000));
    expect(prime(10_000, 600_000)).toBeGreaterThan(prime(10_000, 250_000));
    // Une Gloubi 9 qui remplit un contrat de 12 t rapporte plus qu'elle ne coûte.
    expect(prime(12_000, 250_000)).toBeGreaterThan(bilan(modele("Gloubi 9")).prix * 100);
  });

  it("rempli seulement en orbite, avec assez de charge, à la bonne altitude", () => {
    const c = modele("Gloubi 9");
    const o = { perigee: 245_000, apogee: 255_000 } as never;
    expect(contratRempli(k, c, "orbite", o)).toBe(true);
    expect(contratRempli(k, c, "explosion", o)).toBe(false);
    expect(contratRempli(k, { ...c, charge: 5_000 }, "orbite", o)).toBe(false);
    expect(contratRempli({ ...k, altitude: 500_000 }, c, "orbite", o)).toBe(false);
  });

  it("écritures équilibrées", () => {
    for (const e of [ecritureAchat(1, "X", 1_060_700), ecritureVente(2, k), ecriturePenalite(3, k)]) expect(equilibree(e)).toBe(0);
    expect(ecritureAchat(1, "X", 1_000).lignes.map((l) => l.compte)).toEqual(["604", "44566", "512"]);
    expect(ecritureVente(1, k).lignes.map((l) => l.compte)).toEqual(["512", "706", "44571"]);
  });
});

/** Un faux monde : composants, événements, messages, et une compta réduite à des soldes. */
function monde() {
  const comps = new Map<string, Map<string, Record<string, unknown>>>();
  const store = (name: string) => {
    if (!comps.has(name)) comps.set(name, new Map());
    const m = comps.get(name)!;
    return {
      add: (id: string, init: Record<string, unknown> = {}) => {
        const v = Object.assign(m.get(id) ?? { x: 0, y: 0, z: 0 }, init);
        m.set(id, v);
        return v;
      },
      get: (id: string) => m.get(id),
      has: (id: string) => m.has(id),
      remove: (id: string) => void m.delete(id),
      entries: () => m.entries(),
    };
  };
  const listeners = new Map<string, Array<(d: never) => void>>();
  const handlers = new Map<string, (from: string, p: unknown) => void>();
  const base = new Map<string, unknown>();
  const soldes: Record<string, number> = {};
  const saisies: Saisie[] = [];
  let refuser = "";
  let n = 0;
  const ctx = {
    name: "fusee",
    log: vi.fn(),
    broadcast: vi.fn(),
    sendTo: vi.fn(),
    store: { get: (k: string) => base.get(k), set: vi.fn((k: string, v: unknown) => void base.set(k, structuredClone(v))), delete: (k: string) => void base.delete(k) },
    compte: (id: string) => (store("player").has(id) ? `c_${id}` : undefined),
    defineComponent: (name: string) => store(name),
    component: (name: string) => store(name),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
    onMessage: (type: string, _s: unknown, fn: (from: string, p: unknown) => void) => void handlers.set(type, fn),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        if (refuser) d.resultat = { ok: false, erreur: refuser };
        else {
          const s = d.saisie as Saisie;
          saisies.push(s);
          for (const l of s.lignes) soldes[l.compte] = (soldes[l.compte] ?? 0) + l.debit - l.credit;
          d.resultat = { ok: true, id: `E${saisies.length}` };
        }
      }
      for (const fn of listeners.get(ev) ?? []) fn(d as never);
    },
    world: {
      create: () => `e${++n}`,
      destroy: (id: string) => comps.forEach((m) => m.delete(id)),
      query: (...names: string[]) => [...(comps.get(names[0]!)?.keys() ?? [])].filter((id) => names.every((c) => comps.get(c)?.has(id))),
    },
  };
  setup(ctx as never);
  ctx.emit("world:ready", {});
  store("player").add("p", { name: "Zoé" });
  store("transform").add("p", { x: CONTROLE.x + 1, y: 0.5, z: CONTROLE.z });
  const tick = (secondes: number, dt = 0.1) => {
    for (let t = 0; t < secondes; t += dt) ctx.emit("tick", { dt, tick: 0 });
  };
  const envoyer = (type: string, p: unknown = {}) => handlers.get(type)!("p", p);
  const reponses = () => ctx.sendTo.mock.calls.filter(([, t]) => t === "reponse").map(([, , r]) => r as { ok: boolean; texte: string });
  const dernierEtat = () => ctx.broadcast.mock.calls.filter(([t]) => t === "etat").at(-1)?.[1] as { etat: string; contrats: Contrat[]; records: { orbites: number; echecs: number } };
  const centre = () => [...store("centreSpatial").entries()][0]![1];
  const mesSucces = () => ctx.sendTo.mock.calls.filter(([, t]) => t === "succes").map(([, , r]) => r as MesSucces);
  const gagnes = () => mesSucces().at(-1)?.ecussons.filter((e) => e.quand).map((e) => e.id) ?? [];
  return { listeners, mesSucces, gagnes, ctx, store, tick, envoyer, reponses, dernierEtat, centre, saisies, soldes, refuserCompta: (e: string) => void (refuser = e) };
}

describe("centre spatial (serveur)", () => {
  it("construit l'île et une fusée sur le pas de tir, avec ses flammes éteintes", () => {
    const m = monde();
    expect([...m.store("shape").entries()].length).toBeGreaterThan(40);
    const flammes = [...m.store("tuyere").entries()];
    expect(flammes).toHaveLength(2); // Gloubi 9 : deux étages
    expect(flammes.every(([, f]) => f.allume === false)).toBe(true);
    expect(m.centre().etat).toBe("pret");
  });

  it("il faut être au pupitre", () => {
    const m = monde();
    m.store("transform").add("p", { x: 0, z: 0 });
    m.envoyer("lancer");
    expect(m.reponses().at(-1)).toMatchObject({ ok: false });
    expect(m.saisies).toHaveLength(0);
  });

  it("lancement sous contrat : achat en compta, vol, prime encaissée", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.3); // contrats : 3,7 t à 320 km
    const m = monde();
    vi.restoreAllMocks();
    const c = modele("Gloubi 9");
    m.envoyer("concevoir", c);
    const k = m.dernierEtat().contrats[0]!;
    expect(k).toMatchObject({ masse: 3_700, altitude: 320_000 });
    c.charge = k.masse;
    c.plan.altitudeCible = k.altitude;
    m.envoyer("concevoir", c);
    m.envoyer("lancer", { contrat: k.id });
    expect(m.reponses().at(-1)).toMatchObject({ ok: true });
    expect(m.saisies[0]!.lignes.map((l) => l.compte)).toEqual(["604", "44566", "512"]);
    expect(m.centre().etat).toBe("compte");
    m.tick(10.5);
    expect(m.centre().etat).toBe("vol");
    m.envoyer("warp", { facteur: 100 });
    m.tick(12);
    const fin = m.dernierEtat();
    expect(fin.etat).toBe("fin");
    expect(fin.records.orbites).toBe(1);
    expect(m.saisies.at(-1)!.lignes.map((l) => l.compte)).toEqual(["512", "706", "44571"]);
    expect(m.soldes["706"]).toBe(-k.prime);
    expect(m.soldes["512"]).toBeGreaterThan(0); // la prime paie la fusée
    expect(fin.contrats.some((x) => x.id === k.id)).toBe(false); // remplacé par un nouveau
    // Puis une nouvelle fusée revient sur le pas de tir.
    m.tick(21);
    expect(m.centre().etat).toBe("pret");
  });

  it("vol d'essai réussi : la fusée est payée, pas de prime", () => {
    const m = monde();
    m.envoyer("lancer");
    m.tick(10.5);
    m.envoyer("warp", { facteur: 100 });
    m.tick(12);
    expect(m.dernierEtat().etat).toBe("fin");
    expect(m.dernierEtat().records.orbites).toBe(1);
    expect(m.saisies).toHaveLength(1);
    expect(m.soldes["512"]).toBeLessThan(0);
  });

  it("contrat raté (sauvegarde en vol) : pénalité 6711", () => {
    const m = monde();
    const c = modele("Gloubi 9");
    m.envoyer("concevoir", c);
    const cible = m.dernierEtat().contrats[0]!;
    c.charge = cible.masse;
    m.envoyer("concevoir", c);
    m.envoyer("lancer", { contrat: cible.id });
    m.tick(12);
    m.envoyer("abandon");
    expect(m.dernierEtat().etat).toBe("fin");
    expect(m.saisies.at(-1)!.lignes[0]!.compte).toBe("6711");
    expect(m.dernierEtat().records.echecs).toBe(1);
  });

  it("compte à rebours interrompu : la fusée reste payée, on ne la repaie pas", () => {
    const m = monde();
    m.envoyer("lancer");
    m.tick(3);
    m.envoyer("abandon");
    expect(m.centre().etat).toBe("pret");
    m.envoyer("lancer");
    expect(m.saisies).toHaveLength(1);
    expect(m.centre().etat).toBe("compte");
  });

  it("si la compta refuse l'achat, pas de lancement", () => {
    const m = monde();
    m.refuserCompta("ordinateurs saisis");
    m.envoyer("lancer");
    expect(m.reponses().at(-1)).toMatchObject({ ok: false });
    expect(m.centre().etat).toBe("pret");
  });

  it("charge utile trop légère pour le contrat : refusé", () => {
    const m = monde();
    const c = modele("Gloubi 9");
    c.charge = 0;
    m.envoyer("concevoir", c);
    const k = m.dernierEtat().contrats[0]!;
    m.envoyer("lancer", { contrat: k.id });
    expect(m.reponses().at(-1)).toMatchObject({ ok: false });
  });
});

describe("succès (règles)", () => {
  const vol = (v: Partial<BilanVol>): BilanVol => ({ resultat: "orbite", altitudeMax: 250_000, charge: 12_000, perigee: 246_000, apogee: 250_000, prix: 10_607_00, panne: false, rempli: false, prime: 0, ...v });
  const ids = (l: Array<{ id: string }>) => l.map((s) => s.id);

  it("des ids uniques, et un compteur va toujours avec sa cible", () => {
    expect(new Set(SUCCES.map((s) => s.id)).size).toBe(SUCCES.length);
    for (const s of SUCCES) expect(!!s.compteur).toBe(!!s.cible);
  });

  it("premier décollage, puis première orbite : chaque succès ne se gagne qu'une fois", () => {
    const c = carnetVide();
    expect(ids(auDecollage(c, { prix: 10_607_00 }, 1))).toEqual(["mise-a-feu"]);
    expect(ids(aLaFin(c, vol({}), 2))).toEqual(["karman", "orbite"]);
    expect(auDecollage(c, { prix: 10_607_00 }, 3)).toEqual([]);
    expect(aLaFin(c, vol({}), 4)).toEqual([]);
    expect(c).toMatchObject({ lancements: 2, orbites: 2, obtenus: { orbite: 2 } });
  });

  it("la fusée de jardin, les ratés, le bouton rouge", () => {
    const c = carnetVide();
    expect(ids(auDecollage(c, { prix: 32_00 }, 1))).toEqual(["mise-a-feu", "jardin"]);
    expect(ids(aLaFin(c, vol({ resultat: "explosion", altitudeMax: 20_000 }), 1))).toEqual(["explosion"]);
    expect(ids(aLaFin(c, vol({ resultat: "clouee", altitudeMax: 0 }), 1))).toEqual(["clouee"]);
    expect(ids(aLaSauvegarde(c, 1))).toEqual(["bouton-rouge"]);
  });

  it("persévérance : une orbite juste après trois échecs (la sauvegarde ne compte pas)", () => {
    const c = carnetVide();
    for (const resultat of ["crash", "abandon", "suborbital", "explosion"] as const) aLaFin(c, vol({ resultat, altitudeMax: 0 }), 1);
    expect(c.echecs).toBe(3);
    expect(ids(aLaFin(c, vol({}), 2))).toContain("perseverance");
    expect(c.echecs).toBe(0);
  });

  it("les exploits : lourd, haut, pas cher, en panne, plus loin que la Lune", () => {
    expect(ids(aLaFin(carnetVide(), vol({ charge: 60_000 }), 1))).toEqual(["karman", "orbite", "poids-lourd"]);
    expect(ids(aLaFin(carnetVide(), vol({ charge: 100_000 }), 1))).toEqual(["karman", "orbite", "poids-lourd", "titan"]);
    expect(ids(aLaFin(carnetVide(), vol({ perigee: 1_169_000, apogee: LUNE * 7, prix: 3_490_00, panne: true }), 1))).toEqual(["karman", "orbite", "low-cost", "orbite-haute", "panne", "lune"]);
    expect(ids(aLaFin(carnetVide(), vol({ resultat: "evasion", altitudeMax: 2_100_000 }), 1))).toEqual(["karman", "lune"]);
  });

  it("les compteurs : contrats, primes, orbites, lancements", () => {
    const c = carnetVide();
    const gagnes: string[] = [];
    for (let i = 0; i < 20; i++) {
      gagnes.push(...ids(auDecollage(c, { prix: 10_607_00 }, 1)));
      gagnes.push(...ids(aLaFin(c, vol({ rempli: true, prime: 2_400_000 }), 1)));
    }
    expect(gagnes).toEqual(["mise-a-feu", "karman", "orbite", "contrat", "cinq-contrats", "primes", "dix-orbites", "vingt-lancements"]);
    expect(c).toMatchObject({ contrats: 20, primes: 48_000_000 });
  });

  it("un secret ne dit rien tant qu'il n'est pas gagné ; les compteurs montrent où on en est", () => {
    const c = carnetVide();
    c.contrats = 3;
    const avant = ecussons(c);
    expect(avant.find((e) => e.id === "panne")).toMatchObject({ titre: "Succès secret", icone: "❔", quand: 0 });
    expect(avant.find((e) => e.id === "cinq-contrats")).toMatchObject({ valeur: 3, cible: 5 });
    aLaFin(c, vol({ panne: true }), 7);
    expect(ecussons(c).find((e) => e.id === "panne")).toMatchObject({ titre: "Même pas peur", quand: 7 });
  });

  it("relit un carnet abîmé, et fusionne invité + compte sans rien perdre", () => {
    expect(relireCarnet({ obtenus: { orbite: 5, inconnu: 9, karman: "x" }, orbites: -2, contrats: 2.7 })).toEqual({ ...carnetVide(), obtenus: { orbite: 5 }, contrats: 2 });
    const a = { ...carnetVide(), obtenus: { orbite: 50, karman: 10 }, orbites: 2, echecs: 1 };
    const b = { ...carnetVide(), obtenus: { orbite: 20, contrat: 30 }, orbites: 1, contrats: 1, echecs: 2 };
    expect(fusionner(a, b)).toEqual({ ...carnetVide(), obtenus: { orbite: 20, karman: 10, contrat: 30 }, orbites: 3, contrats: 1, echecs: 2 });
  });
});

describe("succès (serveur)", () => {
  it("à l'arrivée, le joueur reçoit ses écussons (aucun de gagné)", () => {
    const m = monde();
    m.ctx.emit("player:join", { id: "p", name: "Zoé", compte: "c_p" });
    expect(m.mesSucces().at(-1)).toMatchObject({ nouveaux: [] });
    expect(m.mesSucces().at(-1)!.ecussons).toHaveLength(SUCCES.length);
    expect(m.gagnes()).toEqual([]);
  });

  it("contrat honoré : les succès vont au compte du lanceur, se fêtent, et l'objectif de la carte avance", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.3);
    const m = monde();
    vi.restoreAllMocks();
    const avance = vi.fn();
    const annonces = vi.fn();
    m.ctx.on("progression:avance", avance);
    m.ctx.on("chat:annonce", annonces);
    const c = modele("Gloubi 9");
    const k = m.dernierEtat()?.contrats[0] ?? (m.envoyer("concevoir", c), m.dernierEtat().contrats[0]!);
    c.charge = k.masse;
    c.plan.altitudeCible = k.altitude;
    m.envoyer("concevoir", c);
    m.envoyer("lancer", { contrat: k.id });
    expect(m.gagnes()).toEqual([]); // pas avant le décollage
    m.tick(10.5);
    expect(m.mesSucces().at(-1)!.nouveaux).toEqual(["mise-a-feu"]);
    m.envoyer("warp", { facteur: 100 });
    m.tick(12);
    expect(m.mesSucces().at(-1)!.nouveaux).toEqual(["karman", "orbite", "contrat"]);
    expect(m.gagnes()).toEqual(["mise-a-feu", "karman", "orbite", "contrat"]);
    expect(avance).toHaveBeenCalledWith({ id: "fusee:contrats", ajoute: 1, par: "Zoé" });
    expect(annonces).toHaveBeenCalledTimes(4);
    expect(annonces.mock.calls[0]![0].texte).toContain("Zoé");
    const fetes = m.ctx.broadcast.mock.calls.filter(([t]) => t === "succes-fete").map(([, f]) => f);
    expect(fetes.at(-1)).toMatchObject({ joueur: "p", nom: "Zoé", succes: [{ titre: "Astronaute officiel" }, { titre: "En orbite !" }, { titre: "Livraison à domicile" }] });
    // Rangé sous le compte, pas sous le pseudo ni l'entité.
    expect(relireCarnet(m.ctx.store.get("succes:c_p"))).toMatchObject({ lancements: 1, orbites: 1, contrats: 1, primes: k.prime });
  });

  it("le lanceur est parti pendant le vol : ses succès l'attendent sous son compte", () => {
    const m = monde();
    m.envoyer("lancer");
    m.tick(10.5);
    m.envoyer("warp", { facteur: 100 });
    m.store("player").remove("p"); // il quitte la partie (ctx.compte ne le connaît plus)
    m.tick(12);
    expect(m.dernierEtat().etat).toBe("fin");
    expect(Object.keys(relireCarnet(m.ctx.store.get("succes:c_p")).obtenus)).toEqual(["mise-a-feu", "karman", "orbite"]);
  });

  it("la sauvegarde en vol récompense celui qui appuie, pas un compte à rebours arrêté", () => {
    const m = monde();
    m.envoyer("lancer");
    m.tick(3);
    m.envoyer("abandon");
    expect(m.gagnes()).toEqual([]);
    m.envoyer("lancer");
    m.tick(12);
    m.envoyer("abandon");
    expect(m.gagnes()).toEqual(["mise-a-feu", "bouton-rouge"]);
  });

  it("déclare l'objectif de la carte (un contrat de plus par prestige) et fusionne les comptes", () => {
    const m = monde();
    const d = { prestige: 2, difficulte: 2, objectifs: [] as Array<{ id: string; cible?: number; dessin?: string }> };
    m.ctx.emit("progression:declarer", d);
    expect(d.objectifs).toHaveLength(1);
    expect(d.objectifs[0]).toMatchObject({ id: "fusee:contrats", cible: 3 });
    expect(dessinPropre(d.objectifs[0]!.dessin)).not.toBe("");
    m.ctx.store.set("succes:invite", { ...carnetVide(), obtenus: { orbite: 5 }, orbites: 1 });
    m.ctx.store.set("succes:vrai", { ...carnetVide(), obtenus: { karman: 3 }, lancements: 4 });
    m.ctx.emit("compte:fusion", { de: "invite", vers: "vrai" });
    expect(m.ctx.store.get("succes:invite")).toBeUndefined();
    expect(relireCarnet(m.ctx.store.get("succes:vrai"))).toMatchObject({ obtenus: { orbite: 5, karman: 3 }, orbites: 1, lancements: 4 });
  });
});
