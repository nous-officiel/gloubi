import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Authentification, COOKIE, lireFournisseurs } from "../src/auth.js";
import { Comptes } from "../src/comptes.js";
import { demarrerFauxOidc, type FauxOidc } from "../src/faux-oidc.js";
import { Database } from "../src/store.js";

const CLIENT_ID = "gloubi-test";
const SECRET = "chut";

let fournisseur: FauxOidc;
let serveur: Server;
let base: string;
let comptes: Comptes;
let auth: Authentification;
let fusions: Array<[string, string]>;

beforeAll(async () => {
  fournisseur = await demarrerFauxOidc({ clientId: CLIENT_ID, clientSecret: SECRET });
  fusions = [];
  comptes = new Comptes(new Database(":memory:", 0).sql);
  auth = new Authentification({
    comptes,
    fournisseurs: [{ id: "faux", nom: "Faux", issuer: new URL(fournisseur.issuer), clientId: CLIENT_ID, clientSecret: SECRET, scopes: "openid" }],
    fusion: (de, vers) => void fusions.push([de, vers]),
  });
  const app = express();
  app.use(auth.router());
  await new Promise<void>((r) => (serveur = app.listen(0, "127.0.0.1", () => r())));
  base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => serveur.close(r));
  await fournisseur.close();
});
beforeEach(() => {
  fusions.length = 0;
  fournisseur.piege = undefined;
});

const RETOUR = () => `http://127.0.0.1:5173/?net`;

async function session(jeton?: string, nom = "Zorg") {
  const r = await fetch(`${base}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jeton, nom }) });
  return (await r.json()) as { jeton: string; nom: string; connecte: string[]; fournisseurs: Array<{ id: string; nom: string }> };
}

/** Joue le navigateur : formulaire vers /auth/debut, chez le fournisseur, retour. Renvoie le fragment final. */
async function connexion(jeton: string | undefined, opts: { sansCookie?: boolean; retour?: string } = {}) {
  const debut = await fetch(`${base}/auth/debut`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ jeton: jeton ?? "", fournisseur: "faux", retour: opts.retour ?? RETOUR() }),
  });
  if (debut.status !== 303) return { status: debut.status, fragment: new URLSearchParams() };
  const cookie = debut.headers.get("set-cookie")!.split(";")[0]!;
  const chezLui = await fetch(debut.headers.get("location")!, { redirect: "manual" });
  const rappel = chezLui.headers.get("location")!;
  const fin = await fetch(rappel, { redirect: "manual", headers: opts.sansCookie ? {} : { cookie } });
  const ou = new URL(fin.headers.get("location")!);
  return { status: fin.status, ou, rappel, cookie, fragment: new URLSearchParams(ou.hash.slice(1)) };
}

describe("comptes et connexion OIDC", () => {
  it("lit les fournisseurs dans l'environnement, et refuse ce qui est incomplet ou en clair", () => {
    const { fournisseurs, erreurs } = lireFournisseurs({
      GLOUBI_OIDC: "google, maison,trou,clair",
      GLOUBI_OIDC_GOOGLE_ISSUER: "https://accounts.google.com",
      GLOUBI_OIDC_GOOGLE_CLIENT_ID: "id",
      GLOUBI_OIDC_GOOGLE_CLIENT_SECRET: "s",
      GLOUBI_OIDC_MAISON_ISSUER: "http://localhost:9000/realms/x",
      GLOUBI_OIDC_MAISON_CLIENT_ID: "id2",
      GLOUBI_OIDC_MAISON_NOM: "Chez nous",
      GLOUBI_OIDC_TROU_ISSUER: "https://x.example",
      GLOUBI_OIDC_CLAIR_ISSUER: "http://x.example",
      GLOUBI_OIDC_CLAIR_CLIENT_ID: "id3",
    });
    expect(fournisseurs.map((f) => [f.id, f.nom, f.scopes, !!f.clientSecret])).toEqual([
      ["google", "Google", "openid", true],
      ["maison", "Chez nous", "openid", false],
    ]);
    expect(erreurs).toHaveLength(2);
  });

  it("donne un compte invité à un nouveau navigateur et le retrouve avec son jeton", async () => {
    const a = await session(undefined, "Patate1");
    expect(a.jeton.length).toBeGreaterThan(40);
    expect(a).toMatchObject({ nom: "Patate1", connecte: [], fournisseurs: [{ id: "faux", nom: "Faux" }] });
    const b = await session(a.jeton, "autre chose");
    expect(b.jeton).toBe(a.jeton);
    expect(b.nom).toBe("Patate1"); // le pseudo suit le compte
    const c = await session("n'importe quoi de assez long pour un jeton");
    expect(c.jeton).not.toBe(a.jeton);
  });

  it("se connecter lie l'identité au compte invité du navigateur (PKCE, state, nonce)", async () => {
    fournisseur.sujet = "alice";
    const invite = await session();
    const compte = comptes.session(invite.jeton)!;
    const r = await connexion(invite.jeton);
    expect(r.status).toBe(303);
    expect(r.ou!.origin + r.ou!.pathname + r.ou!.search).toBe(RETOUR());
    const jeton = r.fragment.get("gloubi-session")!;
    expect(jeton).toBeTruthy();
    expect(jeton).not.toBe(invite.jeton);
    expect(comptes.session(jeton)).toBe(compte);
    expect(await session(jeton)).toMatchObject({ connecte: ["faux"] });
    // Ce que le jeu a demandé au fournisseur.
    const demande = fournisseur.autorisations.at(-1)!;
    expect(demande).toMatchObject({ client_id: CLIENT_ID, response_type: "code", scope: "openid", code_challenge_method: "S256" });
    expect(demande.state).toBeTruthy();
    expect(demande.nonce).toBeTruthy();
    expect(demande.redirect_uri).toBe(`${base}/auth/retour`);
    expect(r.cookie).toMatch(new RegExp(`^${COOKIE}=`));
  });

  it("sur une autre machine, la même identité retrouve le même compte, et la progression d'invité y est fusionnée", async () => {
    fournisseur.sujet = "bob";
    const machine1 = await session();
    const compteBob = comptes.session(machine1.jeton)!;
    await connexion(machine1.jeton);
    const machine2 = await session(undefined, "Inconnu");
    const invite2 = comptes.session(machine2.jeton)!;
    const r = await connexion(machine2.jeton);
    const jeton = r.fragment.get("gloubi-session")!;
    expect(comptes.session(jeton)).toBe(compteBob);
    expect(fusions).toEqual([[invite2, compteBob]]);
    expect(comptes.infos(invite2)).toBeUndefined();
    expect(comptes.session(machine2.jeton)).toBeUndefined();
  });

  it("refuse un retour qui n'est pas le jeu, et une connexion terminée dans un autre navigateur", async () => {
    const invite = await session();
    expect((await connexion(invite.jeton, { retour: "https://pirate.example/" })).status).toBe(400);
    const r = await connexion(invite.jeton, { sansCookie: true });
    expect(r.fragment.get("gloubi-session")).toBeNull();
    expect(r.fragment.get("gloubi-erreur")).toMatch(/autre navigateur/);
  });

  it("un retour ne sert qu'une fois", async () => {
    const invite = await session();
    const r = await connexion(invite.jeton);
    expect(r.fragment.get("gloubi-session")).toBeTruthy();
    const encore = await fetch(r.rappel!, { redirect: "manual", headers: { cookie: r.cookie! } });
    expect(encore.status).toBe(400);
    expect(await encore.text()).toMatch(/expirée ou inconnue/);
  });

  it.each(["nonce", "audience", "signature"] as const)("rejette un ID token au %s trafiqué", async (piege) => {
    const erreurs = vi.spyOn(console, "error").mockImplementation(() => {});
    const invite = await session();
    fournisseur.piege = piege;
    const r = await connexion(invite.jeton);
    expect(r.fragment.get("gloubi-session")).toBeNull();
    expect(r.fragment.get("gloubi-erreur")).toBe("la connexion a échoué");
    expect(String(erreurs.mock.calls[0]?.[1])).toMatch(piege === "signature" ? /signature/i : new RegExp(`"${piege === "audience" ? "aud" : "nonce"}"`, "i"));
    erreurs.mockRestore();
  });

  it("se déconnecter ferme la session", async () => {
    const invite = await session();
    await fetch(`${base}/auth/fin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jeton: invite.jeton }) });
    expect(comptes.session(invite.jeton)).toBeUndefined();
  });
});
