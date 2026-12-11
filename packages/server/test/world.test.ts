import { Decoder, Encoder, Reflection, type Schema } from "@colyseus/schema";
import { describe, expect, it } from "vitest";
import { WorldRegistry } from "../src/world.js";

describe("WorldRegistry", () => {
  it("fournit les composants du cœur et en accepte d'autres pendant le chargement", () => {
    const w = new WorldRegistry();
    w.define("p", "fire", { intensity: "float32", label: { type: "string", default: "feu" } });
    expect(w.definitions().map((d) => d.name)).toEqual(["player", "transform", "fire"]);
    w.buildState();
    const e = w.create();
    const fire = w.store<{ intensity: number; label: string }>("fire").add(e, { intensity: 2 });
    expect(fire).toMatchObject({ intensity: 2, label: "feu" });
    expect(w.store<{ qw: number }>("transform").add(e).qw).toBe(1); // valeur par défaut
    expect(w.query("fire", "transform")).toEqual([e]);
    w.destroy(e);
    expect(w.query("fire")).toEqual([]);
    expect(w.exists(e)).toBe(false);
  });

  it("refuse les noms invalides, les doublons et les définitions tardives", () => {
    const w = new WorldRegistry();
    expect(() => w.define("p", "Mauvais-Nom", { a: "number" })).toThrow(/invalide/);
    expect(() => w.define("p", "transform", { a: "number" })).toThrow(/déjà défini par "cœur"/);
    expect(() => w.define("p", "vide", {})).toThrow(/aucun champ/);
    expect(() => w.define("p", "bizarre", { a: "pas-un-type" as never })).toThrow(/type de champ inconnu/);
    w.buildState();
    expect(() => w.define("p", "tard", { a: "number" })).toThrow(/pendant le setup/);
  });

  it("explique qu'il faut attendre world:ready", () => {
    const w = new WorldRegistry();
    expect(() => w.create()).toThrow(/world:ready/);
    expect(() => w.store("player").add("x")).toThrow(/world:ready/);
  });

  it("oublie les composants d'un plugin désactivé au chargement", () => {
    const w = new WorldRegistry();
    w.define("casse", "fire", { a: "number" });
    w.forgetOwner("casse");
    expect(w.has("fire")).toBe(false);
  });

  it("quantifie les champs bornés : même valeur arrondie au serveur et chez le client", () => {
    const w = new WorldRegistry();
    w.define("p", "jauge", { v: { type: "quantized", min: 0, max: 1, bits: 8 } });
    const state = w.buildState();
    const e = w.create();
    const t = w.store<{ qx: number; qw: number }>("transform").add(e, { qx: 0.123456789, qw: 0.9 });
    const j = w.store<{ v: number }>("jauge").add(e, { v: 2 });
    expect(j.v).toBe(1); // hors bornes : ramené à la borne
    expect(Math.abs(t.qx - 0.123456789)).toBeLessThan(2 / 65534);
    expect(t.qx).not.toBe(0.123456789); // le serveur lit déjà la valeur arrondie
    // Le client reconstruit les types par réflexion et lit exactement la même valeur.
    const encoder = new Encoder(state);
    const decoder = Reflection.decode(Reflection.encode(encoder)) as Decoder;
    decoder.decode(encoder.encodeAll());
    const recu = (decoder.state as unknown as Record<string, Map<string, Record<string, number>>>).transform!.get(e)!;
    expect(recu.qx).toBe(t.qx);
    expect(recu.qw).toBe(t.qw);
  });

  it("n'envoie un composant à portée qu'aux joueurs proches (avec hystérésis)", () => {
    const w = new WorldRegistry();
    w.define("p", "vitesse", { v: "float32" }, { portee: 10 });
    new Encoder(w.buildState()); // comme dans la salle : la vue s'attache à l'encodeur de l'état
    expect(w.hasRanged).toBe(true);
    const transforms = w.store<{ x: number; y: number; z: number }>("transform");
    const vitesses = w.store<{ v: number }>("vitesse");
    const moi = "joueur";
    w.adopt(moi);
    transforms.add(moi, { x: 0, y: 0, z: 0 });
    vitesses.add(moi);
    const autre = w.create();
    transforms.add(autre, { x: 8, y: 0, z: 0 });
    const v = vitesses.add(autre);
    const sansPosition = w.create();
    const v2 = vitesses.add(sansPosition);
    const view = w.newView();
    w.updateViews([{ id: moi, view }]);
    expect(view.has(vitesses.get(moi) as unknown as Schema)).toBe(true); // le sien : toujours
    expect(view.has(v as unknown as Schema)).toBe(true);
    expect(view.has(v2 as unknown as Schema)).toBe(true); // pas de transform : visible
    transforms.get(autre)!.x = 11.5; // au-delà de 10 m, mais dans la marge de 25 %
    w.updateViews([{ id: moi, view }]);
    expect(view.has(v as unknown as Schema)).toBe(true);
    transforms.get(autre)!.x = 13;
    w.updateViews([{ id: moi, view }]);
    expect(view.has(v as unknown as Schema)).toBe(false);
    transforms.get(autre)!.x = 11; // il faut repasser sous 10 m pour réapparaître
    w.updateViews([{ id: moi, view }]);
    expect(view.has(v as unknown as Schema)).toBe(false);
  });

  it("refuse une portée ou des bornes absurdes", () => {
    const w = new WorldRegistry();
    expect(() => w.define("p", "a", { v: "float32" }, { portee: 0 })).toThrow(/portee/);
    expect(() => w.define("p", "b", { v: { type: "quantized", min: 1, max: 1 } })).toThrow(/min < max/);
  });
});
