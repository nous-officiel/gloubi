import { describe, expect, it } from "vitest";
import { AFFAIRES, affaire, aVider, avancer, caisseMax, etatNeuf, htTva, lireEtat, REGLES, saisieAchat, saisieRecette } from "./regles.js";

const H = 3600_000;
const achetee = (at = 0) => ({ ...etatNeuf(), achetee: true, at });

describe("affaires (règles)", () => {
  it("une affaire pas achetée ne rapporte rien", () => {
    const e = etatNeuf();
    expect(avancer(affaire("panneau")!, e, H)).toBe(0);
    expect(e.caisse).toBe(0);
  });

  it("le panneau remplit sa caisse tout seul, au plus 8 h", () => {
    const a = affaire("panneau")!;
    const e = achetee();
    avancer(a, e, H);
    expect(e.caisse).toBeCloseTo(a.parHeure, 6);
    avancer(a, e, 20 * H);
    expect(e.caisse).toBe(caisseMax(a));
    expect(aVider(e)).toBe(a.parHeure * REGLES.caisseHeures);
  });

  it("le distributeur ne vend que tant qu'il est rechargé", () => {
    const a = affaire("distributeur")!;
    const e = { ...achetee(), stock: REGLES.rechargeMin * 60 };
    avancer(a, e, H);
    expect(e.caisse).toBeCloseTo(a.parHeure / 2, 6); // 30 min sur l'heure
    expect(e.stock).toBe(0);
    avancer(a, e, 2 * H);
    expect(e.caisse).toBeCloseTo(a.parHeure / 2, 6);
  });

  it("la cabine casse, et ne rapporte plus jusqu'à la réparation", () => {
    const a = affaire("cabine")!;
    const e = achetee();
    const tirages = [0, 0.25]; // elle casse, au quart de l'heure
    avancer(a, e, H, undefined, () => tirages.shift()!);
    expect(e.panne).toBe(true);
    expect(e.caisse).toBeCloseTo(a.parHeure / 4, 6);
    avancer(a, e, 2 * H, undefined, () => 0);
    expect(e.caisse).toBeCloseTo(a.parHeure / 4, 6);
    e.panne = false;
    avancer(a, e, 3 * H, undefined, () => 0.99); // pas de panne cette fois
    expect(e.caisse).toBeCloseTo((a.parHeure * 5) / 4, 6);
  });

  it("la soupe consomme des gloubis, et s'arrête sans eux", () => {
    const a = affaire("soupe")!;
    let marmite = 20_000;
    const prendre = (n: number) => (marmite >= n ? ((marmite -= n), true) : false);
    const e = achetee();
    avancer(a, e, H / 2, prendre); // 18 000 gloubis pour 30 min
    expect(marmite).toBe(2_000);
    expect(e.caisse).toBeCloseTo(a.parHeure / 2, 6);
    avancer(a, e, H, prendre); // pas assez pour 30 min : la moitié, le quart… jusqu'à ce qu'on puisse payer (1 min 52 s)
    expect(marmite).toBe(2_000 - 1_125);
    expect(e.caisse).toBeCloseTo(a.parHeure / 2 + a.parHeure / 32, 6);
    marmite = 0;
    expect(avancer(a, e, 2 * H, prendre)).toBe(0);
  });

  it("des prix qui montent, et un remboursement en quelques heures", () => {
    for (let i = 1; i < AFFAIRES.length; i++) expect(AFFAIRES[i]!.prix).toBeGreaterThan(AFFAIRES[i - 1]!.prix);
    for (const a of AFFAIRES) expect(a.prix / a.parHeure).toBeLessThanOrEqual(10);
  });

  it("des écritures équilibrées : achat 215 + 44566 / 512, recette 512 / 70x + 44571", () => {
    const a = affaire("cabine")!;
    const achat = saisieAchat(a, "2026-12-17", "Zorg");
    expect(achat.lignes.map((l) => l.compte)).toEqual(["215", "44566", "512"]);
    const recette = saisieRecette(a, 12_345, "2026-12-17", "Zorg");
    for (const s of [achat, recette]) expect(s.lignes.reduce((t, l) => t + l.debit - l.credit, 0)).toBe(0);
    expect(htTva(120)).toEqual({ ht: 100, tva: 20 });
  });

  it("relit un état abîmé sans planter", () => {
    expect(lireEtat({ achetee: "oui", caisse: -3, stock: Number.NaN }, 5)).toEqual({ achetee: false, caisse: 0, stock: 0, panne: false, at: 5 });
  });
});

describe("affaires (serveur)", () => {
  async function partie(solde512: number) {
    const { default: setup } = await import("./server.js");
    const handlers: Record<string, (from: string, p: unknown) => void> = {};
    const ecoute: Record<string, (d: never) => void> = {};
    const data = new Map<string, unknown>();
    const ecritures: Array<{ lignes: Array<{ compte: string; debit: number; credit: number }> }> = [];
    const immos: unknown[] = [];
    const reponses: Array<{ ok: boolean; texte: string }> = [];
    const composants = new Map<string, Map<string, Record<string, unknown>>>();
    const comp = (n: string) => {
      if (!composants.has(n)) composants.set(n, new Map());
      const m = composants.get(n)!;
      return { add: (id: string, v: Record<string, unknown>) => void m.set(id, { ...v }), get: (id: string) => m.get(id) };
    };
    let banque = solde512;
    let n = 0;
    const ctx = {
      on: (ev: string, fn: (d: never) => void) => void (ecoute[ev] = fn),
      emit: (ev: string, d: Record<string, unknown>) => {
        if (ev === "compta:soldes") (d.soldes as Record<string, number>)["512"] = banque;
        if (ev === "compta:enregistrer") {
          const s = d.saisie as (typeof ecritures)[number];
          ecritures.push(s);
          for (const l of s.lignes) if (l.compte === "512") banque += l.debit - l.credit;
          d.resultat = { ok: true, id: `E${ecritures.length}` };
        }
        if (ev === "compta:immobiliser") {
          immos.push(d.immo);
          d.resultat = { ok: true, id: "I1" };
        }
      },
      log: () => {},
      defineComponent: (nom: string) => comp(nom),
      component: (nom: string) => (nom === "transform" && false ? undefined : nom === "player" ? { get: () => ({ name: "Zorg" }) } : comp(nom)),
      store: { get: (k: string) => data.get(k), set: (k: string, v: unknown) => void data.set(k, structuredClone(v)) },
      onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
        handlers[type] = (from, p) => fn(from, schema.parse(p));
      },
      sendTo: (_id: string, type: string, p: { ok: boolean; texte: string }) => void (type === "reponse" && reponses.push(p)),
      broadcast: () => {},
      world: { create: () => `e${++n}`, destroy: () => {} },
    };
    setup(ctx as never);
    (ecoute["world:ready"] as unknown as () => void)();
    const ici = (cle: string) => {
      const a = affaire(cle)!;
      comp("transform").add("moi", { x: a.x, y: 0, z: a.z });
    };
    const etat = (cle: string) => (data.get("etat") as Record<string, { achetee: boolean; caisse: number }>)[cle]!;
    return { handlers, ecritures, immos, reponses, ici, etat, banque: () => banque };
  }

  it("achète avec les euros de la banque, inscrit l'immobilisation, puis vide la caisse en recette", async () => {
    const p = await partie(1_200_00);
    p.ici("distributeur");
    p.handlers.acheter!("moi", { cle: "distributeur" });
    expect(p.etat("distributeur").achetee).toBe(true);
    expect(p.banque()).toBe(20_000);
    expect(p.immos).toHaveLength(1);
    p.handlers.acheter!("moi", { cle: "distributeur" }); // déjà à nous
    expect(p.reponses.at(-1)!.ok).toBe(false);
    p.ici("cabine");
    p.handlers.acheter!("moi", { cle: "cabine" }); // 200 € en banque : refusé
    expect(p.reponses.at(-1)!.ok).toBe(false);
    expect(p.etat("cabine").achetee).toBe(false);
    p.handlers.vider!("moi", { cle: "distributeur" }); // trop loin : rien
    expect(p.ecritures).toHaveLength(1);
  });

  it("refuse si l'on n'est pas à côté", async () => {
    const p = await partie(10_000_000);
    p.ici("panneau");
    p.handlers.acheter!("moi", { cle: "cabine" });
    expect(p.reponses.at(-1)).toEqual({ ok: false, texte: expect.stringContaining("Approche") });
  });
});
