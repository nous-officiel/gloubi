import { createServer } from "node:net";
import { Client, type Room } from "@colyseus/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Gloubi, startGloubi } from "../src/app.js";
import { demarrerFauxOidc, type FauxOidc } from "../src/faux-oidc.js";

/**
 * De bout en bout, avec le vrai serveur et tous les plugins : une progression (le bestiaire)
 * suit le compte d'une machine à l'autre, et celle d'un invité rejoint son compte à la connexion.
 */
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let gloubi: Gloubi;
let fournisseur: FauxOidc;
let url: string;

beforeAll(async () => {
  fournisseur = await demarrerFauxOidc({ clientId: "gloubi" });
  const port = await freePort();
  url = `http://localhost:${port}`;
  gloubi = await startGloubi({
    port,
    dbPath: ":memory:",
    serveClient: false,
    version: "test",
    fournisseurs: [{ id: "faux", nom: "Faux", issuer: new URL(fournisseur.issuer), clientId: "gloubi", scopes: "openid" }],
  });
}, 60_000);
afterAll(async () => {
  await gloubi?.stop();
  await fournisseur?.close();
});

const session = async (jeton?: string, nom = "") =>
  (await (await fetch(`${url}/auth/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jeton, nom }) })).json()) as {
    jeton: string;
    nom: string;
  };

async function connexion(jeton: string): Promise<string> {
  const debut = await fetch(`${url}/auth/debut`, {
    method: "POST",
    redirect: "manual",
    body: new URLSearchParams({ jeton, fournisseur: "faux", retour: `${url}/` }),
  });
  const cookie = debut.headers.get("set-cookie")!.split(";")[0]!;
  const rappel = (await fetch(debut.headers.get("location")!, { redirect: "manual" })).headers.get("location")!;
  const fin = await fetch(rappel, { redirect: "manual", headers: { cookie } });
  return new URLSearchParams(new URL(fin.headers.get("location")!).hash.slice(1)).get("gloubi-session")!;
}

async function entrer(jeton: string, name = "Zorg"): Promise<Room> {
  const room = (await new Client(url).joinOrCreate("world", { name, session: jeton })) as Room;
  room.onMessage("*", () => {});
  return room;
}
async function bestiaire(room: Room): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const d = (room.state as { dresseur?: Map<string, { collection: string }> }).dresseur?.get(room.sessionId);
    if (d) return d.collection;
    await sleep(50);
  }
  throw new Error("pas de dresseur");
}
const store = () => gloubi.runtime.db.storeFor("bestioles");

describe("comptes en jeu", () => {
  it("le bestiaire suit le compte connecté sur une autre machine, et celui de l'invité s'y ajoute", async () => {
    // Machine 1 : un invité capture deux bondouilles, puis se connecte.
    const m1 = await session(undefined, "Alice");
    let room = await entrer(m1.jeton);
    const compte = gloubi.runtime.compteDe.get(room.sessionId);
    expect(compte).toMatch(/^c_/);
    store().set(`bestiaire:${compte}`, { bondouille: 2 });
    await room.leave();
    fournisseur.sujet = "alice";
    const j1 = await connexion(m1.jeton);

    // Machine 2 : un invité capture un pelotin, puis se connecte avec la même identité.
    const m2 = await session(undefined, "Inconnu");
    room = await entrer(m2.jeton, "Inconnu");
    const invite = gloubi.runtime.compteDe.get(room.sessionId)!;
    store().set(`bestiaire:${invite}`, { pelotin: 1, bondouille: 1 });
    const parti = new Promise((r) => room.onLeave(r));
    const j2 = await connexion(m2.jeton);
    await parti; // l'onglet invité est sorti pour la fusion

    room = await entrer(j2, "Inconnu");
    expect(gloubi.runtime.compteDe.get(room.sessionId)).toBe(compte);
    expect(await bestiaire(room)).toBe("bondouille:3,pelotin:1");
    // Le pseudo suit le compte, pas ce que propose la machine.
    expect((room.state as { player: Map<string, { name: string }> }).player.get(room.sessionId)?.name).toBe("Alice");
    expect(store().get(`bestiaire:${invite}`)).toBeUndefined();
    await room.leave();

    // Et l'ancien jeton de la machine 1 marche toujours.
    room = await entrer(j1);
    expect(await bestiaire(room)).toBe("bondouille:3,pelotin:1");
    await room.leave();
  }, 30_000);

  it("un bestiaire rangé par pseudo (avant les comptes) est repris une fois par le compte qui arrive avec ce pseudo", async () => {
    store().set("joueur:Vieux", { pelotin: 4 });
    const s = await session(undefined, "Vieux");
    const room = await entrer(s.jeton, "Vieux");
    expect(await bestiaire(room)).toBe("pelotin:4");
    expect(store().get("joueur:Vieux")).toBeUndefined();
    await room.leave();
  }, 30_000);

  it("le sac (combat) suit le compte : repris sur une autre machine, l'ancienne session ne l'écrase pas", async () => {
    const s1 = await session(undefined, "Bob");
    fournisseur.sujet = "bob";
    const jeton = await connexion(s1.jeton);
    const sacs = gloubi.runtime.world.store<{ arme: string; armes: string; munitions: number; atours: string }>("sac");
    const attendre = async (room: Room) => {
      for (let i = 0; i < 50 && !sacs.get(room.sessionId); i++) await sleep(50);
      return sacs.get(room.sessionId)!;
    };
    // Machine 1 : il ramasse un pistolet.
    const ici = await entrer(jeton, "Bob");
    Object.assign(await attendre(ici), { arme: "pistolet", armes: "pistolet", munitions: 24 });
    await sleep(100); // un pas : le sac part sous le compte
    // Machine 2 : la partie reprend ici, l'autre onglet sort.
    const sorti = new Promise((r) => ici.onLeave(r));
    const labas = await entrer(jeton, "Bob");
    const sac = await attendre(labas);
    expect(sac).toMatchObject({ arme: "pistolet", armes: "pistolet", munitions: 24 });
    sac.munitions = 7;
    await sorti;
    await sleep(100);
    await labas.leave();
    await sleep(100);
    // Il revient plus tard : 7 munitions, pas 24.
    const retour = await entrer(jeton, "Bob");
    expect(await attendre(retour)).toMatchObject({ armes: "pistolet", munitions: 7 });
    await retour.leave();
  }, 30_000);
});
