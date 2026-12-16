import { afterEach, describe, expect, it, vi } from "vitest";
import setup from "./server.js";
import { profils } from "./profils.js";

function jeu() {
  vi.useFakeTimers();
  const messages: Record<string, (id: string, demande?: { renouveler: boolean }) => void> = {};
  const events: Record<string, (p: { id?: string; tick?: number }) => void> = {};
  let post!: (body: unknown) => { secret?: string; tour?: number; reponse?: string } | undefined;
  const sendTo = vi.fn();
  const broadcast = vi.fn();
  setup({
    sendTo, broadcast,
    world: { query: () => ["a", "b", "c"] },
    component: () => ({ get: (id: string) => ({ x: id === "a" ? 0 : id === "b" ? 39 : 40, y: 1, z: 2 }) }),
    on: (type: string, f: typeof events[string]) => { events[type] = f; },
    onPost: (f: typeof post) => { post = f; },
    onMessage: (type: string, _: unknown, f: typeof messages[string]) => { messages[type] = f; },
  } as never);
  function qr(id: string) {
    messages.ouvrir!(id);
    return sendTo.mock.lastCall![2].secret as string;
  }
  function lier(id: string) {
    return post({ action: "lier", secret: qr(id) })!.secret!;
  }
  return { qr, lier, post, sendTo, broadcast, messages, events };
}

afterEach(() => { vi.useRealTimers(); });

describe("Gloubinder", () => {
  it("limite les accords par musicien et ne transmet qu’aux voisins", () => {
    const { qr, lier, post, sendTo } = jeu();
    const frappe = { action: "note", instrument: 3, note: 7, secret: qr("a") };
    expect(post(frappe)).toBeUndefined();
    frappe.secret = lier("a");
    const autre = lier("b");
    sendTo.mockClear();
    for (const invalide of [{ note: 8 }, { note: 1.1 }, { instrument: 4 }, { id: "b" }]) {
      expect(post({ ...frappe, ...invalide })).toBeUndefined();
    }
    for (let i = 0; i < 3; i++) expect(post(frappe)).toEqual({ attente: false });
    expect(post(frappe)).toEqual({ attente: true });
    expect(sendTo.mock.calls.map(c => c[0])).toEqual(["a", "b", "a", "b", "a", "b"]);
    expect(sendTo).toHaveBeenCalledWith("b", "note", { id: "a", instrument: 3, note: 7 });
    expect(post({ ...frappe, secret: autre })).toEqual({ attente: false });
    vi.advanceTimersByTime(125);
    expect(post(frappe)).toEqual({ attente: false });
    expect(post({ action: "etat", secret: frappe.secret })).toEqual({ tour: 0 });
    post({ action: "fin", secret: frappe.secret });
    expect(post(frappe)).toBeUndefined();
  });

  it("révoque le QR au premier scan, expire après trois minutes et refuse les secrets inventés", () => {
    const { qr, post } = jeu();
    const scan = { action: "lier", secret: qr("a") };
    expect(post(scan)?.secret).not.toEqual(scan.secret);
    expect(post(scan)).toBeUndefined();
    expect(post({ action: "etat", secret: scan.secret })).toBeUndefined();
    expect(post({ action: "lier", secret: "0".repeat(48) })).toBeUndefined();
    const autre = qr("b");
    vi.advanceTimersByTime(180_000);
    expect(post({ action: "lier", secret: autre })).toBeUndefined();
  });

  it("renouvelle le QR sans pouvoir écraser une liaison active", () => {
    const { qr, post, messages } = jeu();
    const ancien = qr("a");
    expect(qr("a")).toBe(ancien);
    messages.ouvrir!("a", { renouveler: true });
    expect(post({ action: "lier", secret: ancien })).toBeUndefined();
    const secret = post({ action: "lier", secret: qr("a") })!.secret!;
    messages.ouvrir!("a", { renouveler: true });
    expect(post({ action: "etat", secret })).toEqual({ tour: 0 });
  });

  it("accepte le code court une seule fois et uniquement pour lier", () => {
    const { qr, post } = jeu();
    const complet = qr("a");
    const secret = complet.slice(0, 12);
    expect(post({ secret: secret.slice(1), action: "lier" })).toBeUndefined();
    expect(post({ secret, action: "etat" })).toBeUndefined();
    const mobile = post({ secret, action: "lier" })!.secret!;
    expect(mobile).toHaveLength(48);
    expect(post({ secret, action: "lier" })).toBeUndefined();
    expect(post({ secret: complet, action: "lier" })).toBeUndefined();
    expect(post({ secret: mobile.slice(0, 12), action: "etat" })).toBeUndefined();
    expect(post({ secret: mobile, action: "etat" })).toEqual({ tour: 0 });
    const expire = qr("b").slice(0, 12);
    vi.advanceTimersByTime(180_000);
    expect(post({ secret: expire, action: "lier" })).toBeUndefined();
  });

  it("isole 100 joueurs, y compris si un téléphone fournit un id étranger", () => {
    const { lier, post, broadcast, sendTo } = jeu();
    const secrets = Array.from({ length: 100 }, (_, i) => lier(String(i)));
    expect(new Set(secrets).size).toBe(100);
    const secret = secrets[7];
    for (const body of [null, [], 42, {}, {secret, action: "aimer", tour: 0, id: "8"}, {secret, action: "repondre", tour: 0, choix: 0}]) {
      expect(post(body)).toBeUndefined();
    }
    expect(post({secret, action: "aimer", tour: 0})).toEqual({tour: 1});
    vi.advanceTimersByTime(200);
    const reponse = { secret, action: "repondre", tour: 1, choix: 0 };
    for (let i = 0; i < 200; i++) post(reponse);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith("rencard", {id: "7", index: 0});
    expect(sendTo).toHaveBeenLastCalledWith("7", "chute", {index: 0, choix: 0});
    expect(post({secret: secrets[8], action: "etat"})).toEqual({tour: 0});
    expect(post({secret, action: "passer", tour: 2})).toEqual({tour: 2, attente: true});
  });

  it("accepte les deux répliques de chaque profil et reboucle sans doubler une rencontre", () => {
    const { lier, post, broadcast } = jeu();
    const secret = lier("a");
    let tour = 0;
    for (const choix of [0, 1]) for (const profil of profils) {
      post({secret, action: "aimer", tour: tour++});
      vi.advanceTimersByTime(250);
      expect(post({secret, action: "repondre", choix, tour: tour++})?.reponse).toBe(profil.choix[choix]![1]);
      vi.advanceTimersByTime(2600);
    }
    expect(broadcast).toHaveBeenCalledTimes(2 * profils.length);
    post({secret, action: "passer", tour});
    expect(post({secret, action: "etat"})).toEqual({tour: tour + 2});
  });

  it.each(["PC", "mobile", "départ", "expiration"])("révoque la liaison après %s", raison => {
    const { lier, post, messages, events } = jeu();
    const secret = lier("a");
    if (raison === "PC") messages.fin!("a");
    if (raison === "mobile") post({secret, action: "fin"});
    if (raison === "départ") events["player:leave"]!({id: "a"});
    if (raison === "expiration") {
      vi.advanceTimersByTime(30 * 60_000);
      events.tick!({tick: 30});
    }
    expect(post({secret, action: "etat"})).toBeUndefined();
    expect(lier("a")).not.toBe(secret);
  });
});
