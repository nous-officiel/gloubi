/**
 * Chat vocal de proximité, côté serveur. La voix ne passe PAS par ici : elle va directement d'un
 * navigateur à l'autre (WebRTC). Le serveur ne fait que trois choses :
 *
 *   1. décider qui est relié à qui (les joueurs proches dont l'un au moins a un micro), et le dire
 *      aux deux (`lien` / `fin`) : personne ne peut écouter de loin ;
 *   2. passer les messages de mise en relation entre deux joueurs reliés (`signal`) ;
 *   3. tenir le composant `voix` (micro ouvert ou coupé, en train de parler) pour l'affichage.
 *
 * Mise en relation : des serveurs STUN publics et gratuits par défaut. Certains réseaux (4G,
 * entreprise, université) exigent un relais TURN : voir README.md (variables GLOUBI_VOIX_*).
 */
import { createHmac } from "node:crypto";
import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";
import { calculerLiens, clePaire, MORCEAU, MORCEAUX_MAX, PORTEE_ETAT, type Voisin } from "./regles.js";
import type { Config, Etat, Lien, ServeurIce, Signal } from "./types.js";
import "./types.js";

const EtatRecu = z.object({ ecoute: z.boolean(), micro: z.number().int().min(0).max(2) });
const ParleRecu = z.object({ oui: z.boolean() });
const SignalRecu = z.object({
  a: z.string().max(64),
  m: z.number().int().min(0).max(1e9),
  i: z.number().int().min(0).max(MORCEAUX_MAX - 1),
  n: z.number().int().min(1).max(MORCEAUX_MAX),
  d: z.string().max(MORCEAU),
});

/** Les liaisons sont recalculées tous les tant de pas (30 pas par seconde). */
const PAS_LIENS = 10;
/** Signaux par joueur : une rafale de 80, puis 20 par seconde (une négociation en envoie une vingtaine). */
const RAFALE = 80;
const PAR_SECONDE = 20;

const STUN_DEFAUT = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"];

const liste = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Les serveurs fixes, lus dans l'environnement (voir README.md). */
export function configFixe(env: Record<string, string | undefined> = process.env): Config {
  const iceServers: ServeurIce[] = [];
  const stun = env.GLOUBI_VOIX_STUN === undefined ? STUN_DEFAUT : liste(env.GLOUBI_VOIX_STUN);
  if (stun.length) iceServers.push({ urls: stun });
  const turn = liste(env.GLOUBI_VOIX_TURN_URLS);
  // Avec un secret partagé, les identifiants sont fabriqués pour chaque joueur (voir identifiantsSecret).
  if (turn.length && !env.GLOUBI_VOIX_TURN_SECRET) iceServers.push({ urls: turn, username: env.GLOUBI_VOIX_TURN_USER ?? "", credential: env.GLOUBI_VOIX_TURN_PASS ?? "" });
  return { iceServers, relaisSeul: env.GLOUBI_VOIX_RELAIS_SEUL === "1" };
}

/** Durée de vie des identifiants temporaires (s) : plus longue que la plus longue partie. */
const DUREE_IDENTIFIANTS = 86400;

/**
 * Identifiants temporaires pour ton propre relais (coturn lancé avec `use-auth-secret`) : le nom
 * porte sa date de fin, le mot de passe est sa signature par le secret que seuls gloubi et coturn
 * connaissent. Le secret ne quitte pas le serveur, et un identifiant qui fuit ne vaut que 24 h.
 */
export function identifiantsSecret(
  qui: string,
  env: Record<string, string | undefined> = process.env,
  maintenant = Date.now(),
): ServeurIce | undefined {
  const urls = liste(env.GLOUBI_VOIX_TURN_URLS);
  const secret = env.GLOUBI_VOIX_TURN_SECRET;
  if (!urls.length || !secret) return undefined;
  const username = `${Math.floor(maintenant / 1000) + DUREE_IDENTIFIANTS}:${qui.replace(/[^\w-]/g, "")}`;
  return { urls, username, credential: createHmac("sha1", secret).update(username).digest("base64") };
}

/**
 * Identifiants TURN de Cloudflare Realtime, valables 24 h, pour un joueur. `undefined` si la clé
 * n'est pas configurée ou si Cloudflare ne répond pas (le jeu continue avec les serveurs fixes).
 */
export async function identifiantsCloudflare(
  env: Record<string, string | undefined> = process.env,
  appel: typeof fetch = fetch,
): Promise<ServeurIce[] | undefined> {
  const id = env.GLOUBI_VOIX_CF_TURN_ID;
  const jeton = env.GLOUBI_VOIX_CF_TURN_TOKEN;
  if (!id || !jeton) return undefined;
  const r = await appel(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl: DUREE_IDENTIFIANTS }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`Cloudflare TURN : ${r.status}`);
  const json = (await r.json()) as { iceServers?: unknown };
  const serveurs = (Array.isArray(json.iceServers) ? json.iceServers : [json.iceServers]).filter(
    (s): s is ServeurIce => !!s && typeof s === "object" && "urls" in s,
  );
  // Les navigateurs refusent le port 53 (Chrome et Firefox le bloquent) : ces adresses ne feraient que ralentir.
  for (const s of serveurs) if (Array.isArray(s.urls)) s.urls = s.urls.filter((u) => !/:53(\?|$)/.test(u));
  return serveurs.length ? serveurs : undefined;
}

export default function setup(ctx: ServerContext) {
  const voix = ctx.defineComponent("voix", { micro: "uint8", sourd: "boolean", parle: "boolean" }, { portee: PORTEE_ETAT });
  const fixe = configFixe();

  /** Joueurs qui ont annoncé leur état : ceux qui écoutent peuvent être reliés. */
  const etats = new Map<string, Etat>();
  /** Paires reliées (`a|b`, a < b). */
  let liens = new Set<string>();
  const jetons = new Map<string, { n: number; t: number }>();

  const envoyerConfig = (id: string) => {
    const maison = identifiantsSecret(ctx.compte(id) ?? id);
    const base: Config = maison ? { ...fixe, iceServers: [...fixe.iceServers, maison] } : fixe;
    ctx.sendTo(id, "config", base);
    // Cloudflare : des identifiants de courte durée par joueur, demandés à leur API (jamais la clé elle-même).
    identifiantsCloudflare()
      .then((cf) => {
        if (cf && etats.has(id)) ctx.sendTo(id, "config", { ...base, iceServers: [...cf, ...(maison ? [maison] : [])] } satisfies Config);
      })
      .catch((e: unknown) => ctx.log("relais Cloudflare indisponible :", e instanceof Error ? e.message : String(e)));
  };

  const defaire = (cle: string) => {
    const [a, b] = cle.split("|") as [string, string];
    if (etats.has(a)) ctx.sendTo(a, "fin", { avec: b });
    if (etats.has(b)) ctx.sendTo(b, "fin", { avec: a });
  };

  const recalculer = () => {
    const t = ctx.component("transform")!;
    const joueurs: Voisin[] = [];
    for (const [id, e] of etats) {
      const p = t.get(id);
      if (p && e.ecoute) joueurs.push({ id, x: p.x, y: p.y, z: p.z, micro: e.micro > 0 });
    }
    const voulus = calculerLiens(joueurs, liens);
    for (const cle of liens) if (!voulus.has(cle)) defaire(cle);
    for (const cle of voulus) {
      if (liens.has(cle)) continue;
      const [a, b] = cle.split("|") as [string, string];
      // Le plus petit id fait l'offre : jamais deux offres qui se croisent.
      ctx.sendTo(a, "lien", { avec: b, appelle: true } satisfies Lien);
      ctx.sendTo(b, "lien", { avec: a, appelle: false } satisfies Lien);
    }
    liens = voulus;
  };

  ctx.on("tick", ({ tick }) => {
    if (tick % PAS_LIENS === 0 && (etats.size > 1 || liens.size > 0)) recalculer();
  });

  const taire = (id: string) => {
    const v = voix.get(id);
    if (!v?.parle) return;
    v.parle = false;
    ctx.emit("voix:parle", { id, oui: false });
  };

  ctx.onMessage("etat", EtatRecu, (from, e) => {
    if (!ctx.component("player")!.has(from)) return;
    const premier = !etats.has(from);
    etats.set(from, e);
    if (premier) envoyerConfig(from);
    if (e.micro !== 1) taire(from);
    const v = voix.add(from);
    if (v.micro !== e.micro) v.micro = e.micro;
    if (v.sourd !== !e.ecoute) v.sourd = !e.ecoute;
  });

  ctx.onMessage("parle", ParleRecu, (from, { oui }) => {
    const v = voix.get(from);
    if (!v || v.parle === oui || (oui && v.micro !== 1)) return;
    v.parle = oui;
    ctx.emit("voix:parle", { id: from, oui });
  });

  ctx.onMessage("signal", SignalRecu, (from, s) => {
    if (s.a === from || !liens.has(clePaire(from, s.a))) return;
    const maintenant = Date.now();
    const j = jetons.get(from) ?? { n: RAFALE, t: maintenant };
    j.n = Math.min(RAFALE, j.n + ((maintenant - j.t) / 1000) * PAR_SECONDE);
    j.t = maintenant;
    jetons.set(from, j);
    if (j.n < 1) return;
    j.n--;
    ctx.sendTo(s.a, "signal", { ...s, a: from } satisfies Signal);
  });

  ctx.on("player:leave", ({ id }) => {
    taire(id);
    etats.delete(id);
    jetons.delete(id);
    for (const cle of liens) {
      const [a, b] = cle.split("|");
      if (a !== id && b !== id) continue;
      liens.delete(cle);
      defaire(cle);
    }
  });
}
