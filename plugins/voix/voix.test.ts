import { describe, expect, it, vi } from "vitest";
import { aigus, calculerLiens, cheminRetenu, clePaire, decouper, LIEN_ENTRE, LIEN_SORT, PORTEE, PRES, recolleur, reglerOpus, volume, type Voisin } from "./regles.js";
import { createHmac } from "node:crypto";
import setup, { configFixe, identifiantsCloudflare, identifiantsSecret } from "./server.js";

const j = (id: string, x: number, micro = true): Voisin => ({ id, x, y: 0, z: 0, micro });

describe("voix : volume selon la distance", () => {
  it("plein volume de près, rien au-delà de la portée, et toujours décroissant", () => {
    expect(volume(0)).toBe(1);
    expect(volume(PRES)).toBe(1);
    expect(volume(PORTEE)).toBe(0);
    expect(volume(PORTEE + 50)).toBe(0);
    let avant = 1;
    for (let d = PRES; d <= PORTEE; d += 0.5) {
      const v = volume(d);
      expect(v).toBeLessThanOrEqual(avant);
      expect(v).toBeGreaterThanOrEqual(0);
      avant = v;
    }
    expect(volume(12)).toBeGreaterThan(0.5); // à portée de conversation, on s'entend bien
    expect(volume(PORTEE - 0.5)).toBeLessThan(0.01); // pas de marche au bord
  });

  it("une voix lointaine est plus sourde", () => {
    expect(aigus(0)).toBeGreaterThan(15000);
    expect(aigus(PORTEE)).toBeLessThan(2500);
    expect(aigus(Number.NaN)).toBeGreaterThan(0);
  });
});

describe("voix : qui est relié à qui", () => {
  it("relie les joueurs proches dont l'un au moins a un micro", () => {
    const liens = calculerLiens([j("a", 0), j("b", 10, false), j("c", 20, false), j("d", 500)], new Set());
    expect([...liens].sort()).toEqual(["a|b", "a|c"]); // b et c n'ont pas de micro : rien à se dire
  });

  it("tient la liaison un peu plus loin qu'il ne la crée (pas de clignotement au bord)", () => {
    const loin = (LIEN_ENTRE + LIEN_SORT) / 2;
    expect(calculerLiens([j("a", 0), j("b", loin)], new Set()).size).toBe(0);
    expect(calculerLiens([j("a", 0), j("b", loin)], new Set(["a|b"])).has("a|b")).toBe(true);
    expect(calculerLiens([j("a", 0), j("b", LIEN_SORT + 1)], new Set(["a|b"])).size).toBe(0);
  });

  it("garde les plus proches quand un joueur atteint le maximum", () => {
    const foule = [j("moi", 0), j("p1", 1), j("p2", 3), j("p3", 7), j("p4", 15)];
    const liens = calculerLiens(foule, new Set(), 2);
    expect(liens.has(clePaire("moi", "p1"))).toBe(true);
    expect(liens.has(clePaire("moi", "p4"))).toBe(false);
    for (const p of foule) expect([...liens].filter((c) => c.split("|").includes(p.id)).length).toBeLessThanOrEqual(2);
  });
});

describe("voix : messages de mise en relation", () => {
  it("découpe un long message et le recolle, même dans le désordre", () => {
    const texte = "x".repeat(5000) + "fin";
    const morceaux = decouper(texte, 2400);
    expect(morceaux.length).toBe(3);
    const recoller = recolleur();
    expect(recoller(7, 2, 3, morceaux[2]!)).toBeUndefined();
    expect(recoller(7, 0, 3, morceaux[0]!)).toBeUndefined();
    expect(recoller(7, 1, 3, morceaux[1]!)).toBe(texte);
    expect(recoller(8, 0, 1, "court")).toBe("court");
    expect(recoller(9, 5, 2, "hors bornes")).toBeUndefined();
    expect(recoller(9, 0, 99, "trop de morceaux")).toBeUndefined();
  });

  it("règle Opus (silences économes, 32 kbit/s) sans toucher au reste", () => {
    const sdp = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\na=ssrc:1 cname:x\r\n";
    const regle = reglerOpus(sdp);
    expect(regle).toContain("a=fmtp:111 minptime=10;usedtx=1;useinbandfec=1;stereo=0;maxaveragebitrate=32000\r\n");
    expect(regle).toContain("a=ssrc:1 cname:x");
    expect(reglerOpus("a=rtpmap:109 opus/48000/2\r\n")).toContain("a=fmtp:109 usedtx=1");
    expect(reglerOpus("pas de sdp")).toBe("pas de sdp");
  });
});

describe("voix : par où passe la voix (direct ou relais)", () => {
  const cand = (id: string, sorte: "local" | "remote", candidateType: string) => ({ id, type: `${sorte}-candidate`, candidateType });
  const base = [cand("L-host", "local", "host"), cand("L-relay", "local", "relay"), cand("R-srflx", "remote", "srflx"), cand("R-relay", "remote", "relay")];

  it("direct quand la paire retenue ne passe par aucun relais (Chrome : désignée par le transport)", () => {
    const stats = [...base, { type: "transport", selectedCandidatePairId: "P1" },
      { id: "P1", type: "candidate-pair", localCandidateId: "L-host", remoteCandidateId: "R-srflx", nominated: true, state: "succeeded" },
      // une autre paire a réussi par le relais, mais ce n'est pas celle qui sert
      { id: "P2", type: "candidate-pair", localCandidateId: "L-relay", remoteCandidateId: "R-relay", nominated: false, state: "succeeded" }];
    expect(cheminRetenu(stats)).toBe("direct");
  });

  it("relais dès qu'un des deux bouts passe par le relais, le nôtre ou celui de l'autre", () => {
    const paire = (l: string, r: string) => [...base, { type: "transport", selectedCandidatePairId: "P" }, { id: "P", type: "candidate-pair", localCandidateId: l, remoteCandidateId: r }];
    expect(cheminRetenu(paire("L-relay", "R-srflx"))).toBe("relais");
    expect(cheminRetenu(paire("L-host", "R-relay"))).toBe("relais");
    expect(cheminRetenu(paire("L-relay", "R-relay"))).toBe("relais");
  });

  it("sans transport qui la désigne : la paire `selected` (Firefox), sinon une paire nominée qui a réussi", () => {
    expect(cheminRetenu([...base, { id: "A", type: "candidate-pair", localCandidateId: "L-host", remoteCandidateId: "R-srflx", nominated: true, state: "succeeded" },
      { id: "B", type: "candidate-pair", localCandidateId: "L-relay", remoteCandidateId: "R-srflx", selected: true }])).toBe("relais");
    expect(cheminRetenu([...base, { id: "A", type: "candidate-pair", localCandidateId: "L-host", remoteCandidateId: "R-srflx", nominated: true, state: "succeeded" }])).toBe("direct");
  });

  it("ne dit rien tant qu'aucune paire n'est retenue, ou si ses adresses sont inconnues", () => {
    expect(cheminRetenu([])).toBe("");
    expect(cheminRetenu(base)).toBe("");
    // nominée mais en échec : ce n'est pas par là que passe la voix
    expect(cheminRetenu([...base, { id: "A", type: "candidate-pair", localCandidateId: "L-relay", remoteCandidateId: "R-relay", nominated: true, state: "failed" }])).toBe("");
    expect(cheminRetenu([{ type: "transport", selectedCandidatePairId: "P" }, { id: "P", type: "candidate-pair", localCandidateId: "x", remoteCandidateId: "y" }])).toBe("");
  });
});

describe("voix : serveurs de mise en relation", () => {
  it("STUN publics par défaut, TURN et relais seul par l'environnement", () => {
    expect(configFixe({}).iceServers).toEqual([{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }]);
    expect(configFixe({}).relaisSeul).toBe(false);
    const c = configFixe({ GLOUBI_VOIX_STUN: "", GLOUBI_VOIX_TURN_URLS: "turn:t.example:3478, turns:t.example:5349", GLOUBI_VOIX_TURN_USER: "u", GLOUBI_VOIX_TURN_PASS: "p", GLOUBI_VOIX_RELAIS_SEUL: "1" });
    expect(c).toEqual({ iceServers: [{ urls: ["turn:t.example:3478", "turns:t.example:5349"], username: "u", credential: "p" }], relaisSeul: true });
  });

  it("relais maison : des identifiants temporaires signés par le secret, jamais le secret", () => {
    const env = { GLOUBI_VOIX_TURN_URLS: "turn:turn.example:3478", GLOUBI_VOIX_TURN_SECRET: "tres-secret" };
    expect(identifiantsSecret("c_abc", {})).toBeUndefined();
    expect(configFixe(env).iceServers).toHaveLength(1); // seulement STUN : le relais est donné joueur par joueur
    const s = identifiantsSecret("c_abc", env, 1_000_000_000_000)!;
    expect(s.urls).toEqual(["turn:turn.example:3478"]);
    expect(s.username).toBe("1000086400:c_abc"); // fin de validité (24 h plus tard) : c'est ce que coturn vérifie
    expect(s.credential).toBe(createHmac("sha1", "tres-secret").update("1000086400:c_abc").digest("base64"));
    expect(JSON.stringify(s)).not.toContain("tres-secret");
  });

  it("demande à Cloudflare des identifiants de courte durée, sans jamais donner la clé", async () => {
    expect(await identifiantsCloudflare({})).toBeUndefined();
    const appel = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }, { urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:53?transport=udp"], username: "u", credential: "c" }] }), { status: 201 }));
    const s = await identifiantsCloudflare({ GLOUBI_VOIX_CF_TURN_ID: "cle", GLOUBI_VOIX_CF_TURN_TOKEN: "secret" }, appel as never);
    expect(appel.mock.calls[0]![0]).toBe("https://rtc.live.cloudflare.com/v1/turn/keys/cle/credentials/generate-ice-servers");
    expect(s?.[1]).toEqual({ urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" });
    expect(JSON.stringify(s)).not.toContain("secret");
    await expect(identifiantsCloudflare({ GLOUBI_VOIX_CF_TURN_ID: "cle", GLOUBI_VOIX_CF_TURN_TOKEN: "x" }, (async () => new Response("non", { status: 403 })) as never)).rejects.toThrow("403");
  });
});

/** Un faux contexte serveur : deux joueurs qu'on déplace, et ce que le serveur leur envoie. */
function faux() {
  const handlers: Record<string, (from: string, p: unknown) => void> = {};
  const ecouteurs: Record<string, (d: never) => void> = {};
  const positions = new Map<string, { x: number; y: number; z: number }>();
  const composant = new Map<string, { micro: number; sourd: boolean; parle: boolean }>();
  const envois: Array<{ a: string; type: string; p: unknown }> = [];
  const ctx = {
    name: "voix",
    log: vi.fn(),
    emit: vi.fn(),
    on: (nom: string, fn: (d: never) => void) => void (ecouteurs[nom] = fn),
    defineComponent: () => ({
      get: (id: string) => composant.get(id),
      add: (id: string) => composant.get(id) ?? (composant.set(id, { micro: 0, sourd: false, parle: false }), composant.get(id)!),
    }),
    component: (nom: string) => (nom === "transform" ? { get: (id: string) => positions.get(id) } : { has: (id: string) => positions.has(id) }),
    sendTo: (a: string, type: string, p: unknown) => void envois.push({ a, type, p }),
    compte: (id: string) => `c_${id}`,
    onMessage: (type: string, schema: { parse(v: unknown): unknown }, fn: (from: string, p: unknown) => void) => {
      handlers[type] = (from, p) => fn(from, schema.parse(p));
    },
  };
  setup(ctx as never);
  let tick = 0;
  const pas = () => (ecouteurs.tick as (d: { dt: number; tick: number }) => void)({ dt: 1 / 30, tick: (tick += 10) });
  const recus = (a: string, type: string) => envois.filter((e) => e.a === a && e.type === type).map((e) => e.p);
  return { ctx, handlers, ecouteurs, positions, composant, envois, pas, recus };
}

describe("voix (serveur)", () => {
  it("relie deux joueurs proches, relaie leurs signaux, et les sépare quand ils s'éloignent", () => {
    const f = faux();
    f.positions.set("a", { x: 0, y: 0, z: 0 }).set("b", { x: 10, y: 0, z: 0 }).set("c", { x: 900, y: 0, z: 0 });
    f.handlers.etat!("a", { ecoute: true, micro: 1 });
    f.handlers.etat!("b", { ecoute: true, micro: 0 });
    f.handlers.etat!("c", { ecoute: true, micro: 1 });
    expect(f.recus("a", "config")).toHaveLength(1);
    f.pas();
    expect(f.recus("a", "lien")).toEqual([{ avec: "b", appelle: true }]);
    expect(f.recus("b", "lien")).toEqual([{ avec: "a", appelle: false }]);
    expect(f.recus("c", "lien")).toEqual([]);

    f.handlers.signal!("a", { a: "b", m: 1, i: 0, n: 1, d: "offre" });
    expect(f.recus("b", "signal")).toEqual([{ a: "a", m: 1, i: 0, n: 1, d: "offre" }]);
    // c est loin : il ne peut ni écrire à a, ni se faire passer pour quelqu'un.
    f.handlers.signal!("c", { a: "a", m: 1, i: 0, n: 1, d: "espion" });
    expect(f.recus("a", "signal")).toEqual([]);

    f.positions.set("b", { x: 200, y: 0, z: 0 });
    f.pas();
    expect(f.recus("a", "fin")).toEqual([{ avec: "b" }]);
    expect(f.recus("b", "fin")).toEqual([{ avec: "a" }]);
  });

  it("ne relie pas un joueur qui a coupé les voix, et le montre", () => {
    const f = faux();
    f.positions.set("a", { x: 0, y: 0, z: 0 }).set("b", { x: 5, y: 0, z: 0 });
    f.handlers.etat!("a", { ecoute: true, micro: 1 });
    f.handlers.etat!("b", { ecoute: false, micro: 0 });
    f.pas();
    expect(f.recus("a", "lien")).toEqual([]);
    expect(f.composant.get("b")).toEqual({ micro: 0, sourd: true, parle: false });
  });

  it("montre qui parle, seulement micro ouvert, et le fait taire quand il coupe ou part", () => {
    const f = faux();
    f.positions.set("a", { x: 0, y: 0, z: 0 });
    f.handlers.parle!("a", { oui: true }); // pas encore d'état : ignoré
    expect(f.composant.get("a")).toBeUndefined();
    f.handlers.etat!("a", { ecoute: true, micro: 1 });
    f.handlers.parle!("a", { oui: true });
    expect(f.composant.get("a")!.parle).toBe(true);
    expect(f.ctx.emit).toHaveBeenCalledWith("voix:parle", { id: "a", oui: true });
    f.handlers.etat!("a", { ecoute: true, micro: 2 });
    expect(f.composant.get("a")).toEqual({ micro: 2, sourd: false, parle: false });
    f.handlers.parle!("a", { oui: true }); // micro coupé : on ne peut pas « parler »
    expect(f.composant.get("a")!.parle).toBe(false);
  });

  it("limite les rafales de signaux d'un joueur", () => {
    const f = faux();
    f.positions.set("a", { x: 0, y: 0, z: 0 }).set("b", { x: 5, y: 0, z: 0 });
    f.handlers.etat!("a", { ecoute: true, micro: 1 });
    f.handlers.etat!("b", { ecoute: true, micro: 1 });
    f.pas();
    for (let i = 0; i < 500; i++) f.handlers.signal!("a", { a: "b", m: i, i: 0, n: 1, d: "x" });
    expect(f.recus("b", "signal").length).toBeLessThan(120);
    expect(() => f.handlers.signal!("a", { a: "b", m: 1, i: 0, n: 1, d: "x".repeat(5000) })).toThrow();
  });

  it("défait les liaisons d'un joueur qui part", () => {
    const f = faux();
    f.positions.set("a", { x: 0, y: 0, z: 0 }).set("b", { x: 5, y: 0, z: 0 });
    f.handlers.etat!("a", { ecoute: true, micro: 1 });
    f.handlers.etat!("b", { ecoute: true, micro: 1 });
    f.pas();
    (f.ecouteurs["player:leave"] as (d: { id: string }) => void)({ id: "b" });
    expect(f.recus("a", "fin")).toEqual([{ avec: "b" }]);
    expect(f.recus("b", "fin")).toEqual([]);
  });
});
