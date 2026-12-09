import { afterEach, describe, expect, it, vi } from "vitest";
import setup, { COMPTE_PTT, compteClient, REGLAGES, tarif } from "./server.js";

function monde() {
  const listeners = new Map<string, (d: never) => void>();
  const enregistrements: Array<Record<string, unknown>> = [];
  const ctx = {
    name: "facturation-standard",
    log: vi.fn(),
    broadcast: vi.fn(),
    component: () => ({ get: () => ({ name: "Zorg" }) }),
    on: (ev: string, fn: (d: never) => void) => void listeners.set(ev, fn),
    emit: (ev: string, d: Record<string, unknown>) => {
      if (ev === "compta:enregistrer") {
        enregistrements.push(d);
        d.resultat = { ok: true, id: `E${enregistrements.length}` };
      }
    },
  };
  setup(ctx as never);
  const fire = (ev: string, d: unknown) => listeners.get(ev)!(d as never);
  const tick = (s: number) => {
    for (let t = 0; t < s; t += 1) fire("tick", { dt: 1, tick: 0 });
  };
  return { ctx, fire, tick, enregistrements };
}

const lignes = (e: Record<string, unknown>) => ((e.saisie as { lignes: Array<{ compte: string; debit: number; credit: number }> }).lignes).map((l) => [l.compte, l.debit, l.credit]);

describe("facturation du standard", () => {
  const hasard = REGLAGES.hasard;
  afterEach(() => void (REGLAGES.hasard = hasard));

  it("fabrique des comptes clients lisibles et des tarifs stables", () => {
    expect(compteClient("Mme Lefèvre")).toBe("411LEFEVRE");
    expect(compteClient("M. Colombo")).toBe("411COLOMBO");
    expect(compteClient("???")).toBe("411ABONNE");
    expect(tarif("Brest")).toBe(tarif("Brest"));
    for (const v of ["Mulhouse", "Ajaccio", "Vichy", ""]) {
      expect(tarif(v)).toBeGreaterThanOrEqual(150);
      expect(tarif(v)).toBeLessThanOrEqual(600);
    }
  });

  it("facture un appel réussi, crée le client, puis encaisse son chèque", () => {
    REGLAGES.hasard = () => 0.5; // bon payeur, chèque au milieu du délai
    const m = monde();
    m.fire("standard:patched", { id: "p1", caller: "M. Durand", city: "Mulhouse", dest: "Sète-45" });
    const ht = tarif("Mulhouse");
    const tva = Math.round(ht * 0.2);
    expect(m.enregistrements[0]).toMatchObject({ saisie: { journal: "VE" }, comptes: { "411DURAND": expect.stringContaining("Durand") } });
    expect(lignes(m.enregistrements[0]!)).toEqual([["411DURAND", ht + tva, 0], ["706", 0, ht], ["44571", 0, tva]]);
    m.tick(60);
    expect(m.enregistrements).toHaveLength(1);
    m.tick(30);
    expect(lignes(m.enregistrements[1]!)).toEqual([["512", ht + tva, 0], ["411DURAND", 0, ht + tva]]);
  });

  it("les mauvais payeurs ne paient jamais", () => {
    REGLAGES.hasard = () => 0;
    const m = monde();
    m.fire("standard:patched", { id: "p1", caller: "Mme Rossi", city: "Marseille", dest: "Roanne-12" });
    m.tick(500);
    expect(m.enregistrements).toHaveLength(1);
  });

  it("un appel perdu coûte une ligne aux PTT", () => {
    const m = monde();
    m.fire("standard:perdu", { caller: "M. Petit", city: "Roubaix", dest: "Évian-112", raison: "impatience" });
    expect(m.enregistrements[0]).toMatchObject({ saisie: { journal: "AC", libelle: expect.stringContaining("raccroché") }, comptes: { [COMPTE_PTT]: expect.any(String) } });
    expect(lignes(m.enregistrements[0]!)).toEqual([["626", 80, 0], ["44566", 16, 0], [COMPTE_PTT, 0, 96]]);
  });
});
