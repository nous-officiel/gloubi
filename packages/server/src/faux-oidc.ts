import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

/**
 * Un fournisseur OpenID Connect minimal, pour les tests et le développement (pnpm oidc:local).
 * Il fait ce qu'un vrai fait de notre point de vue : découverte, clés JWKS, code d'autorisation
 * vérifié par PKCE S256, ID token RS256 avec nonce. Il ne fait AUCUNE vraie authentification :
 * à ne jamais exposer ailleurs qu'en local.
 */
export interface FauxOidc {
  issuer: string;
  /** Identifiant (sub) de la prochaine connexion, si `auto` (sinon : un formulaire le demande). */
  sujet: string;
  /** Les demandes reçues (pour vérifier ce que le jeu envoie). */
  autorisations: Array<Record<string, string>>;
  /** Pour les tests : trafique l'ID token suivant. */
  piege?: "nonce" | "audience" | "signature";
  close(): Promise<void>;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

async function corps(req: IncomingMessage): Promise<string> {
  let s = "";
  for await (const chunk of req) s += chunk;
  return s;
}

export async function demarrerFauxOidc(opts: { port?: number; clientId: string; clientSecret?: string; auto?: boolean }): Promise<FauxOidc> {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const autreCle = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const kid = b64(randomBytes(8));
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" };
  const codes = new Map<string, { challenge: string; nonce: string; redirect: string; sujet: string; clientId: string }>();

  const etat: FauxOidc = { issuer: "", sujet: "alice", autorisations: [], close: async () => {} };

  const idToken = (sujet: string, nonce: string, clientId: string) => {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: etat.issuer,
      sub: sujet,
      aud: etat.piege === "audience" ? "quelquun-dautre" : clientId,
      iat: now,
      exp: now + 300,
      nonce: etat.piege === "nonce" ? "pas-le-bon" : nonce,
    };
    const data = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid }))}.${b64(JSON.stringify(payload))}`;
    const signature = sign("sha256", Buffer.from(data), etat.piege === "signature" ? autreCle : privateKey);
    etat.piege = undefined;
    return `${data}.${b64(signature)}`;
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", etat.issuer);
      const json = (code: number, v: unknown) => {
        res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(JSON.stringify(v));
      };
      if (url.pathname === "/.well-known/openid-configuration") {
        return json(200, {
          issuer: etat.issuer,
          authorization_endpoint: `${etat.issuer}/authorize`,
          token_endpoint: `${etat.issuer}/token`,
          jwks_uri: `${etat.issuer}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
        });
      }
      if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
      if (url.pathname === "/authorize") {
        const p = Object.fromEntries(url.searchParams);
        etat.autorisations.push(p);
        if (p.client_id !== opts.clientId || p.response_type !== "code" || p.code_challenge_method !== "S256" || !p.code_challenge) {
          res.writeHead(400).end("demande invalide");
          return;
        }
        const sujet = opts.auto === false ? url.searchParams.get("sujet") : etat.sujet;
        if (!sujet) {
          // Mode développement : on demande qui se connecte.
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          const champs = [...url.searchParams].map(([k, v]) => `<input type="hidden" name="${k}" value="${v.replace(/"/g, "&quot;")}">`).join("");
          res.end(
            `<!doctype html><meta charset="utf-8"><title>Faux OIDC</title><body style="font:16px system-ui;margin:3em">` +
              `<h2>Fournisseur OIDC de développement</h2><p>Aucun mot de passe : choisis juste qui tu es.</p>` +
              `<form>${champs}<input name="sujet" placeholder="identifiant (ex. alice)" autofocus required> <button>Se connecter</button></form>`,
          );
          return;
        }
        const code = b64(randomBytes(16));
        codes.set(code, { challenge: p.code_challenge!, nonce: p.nonce ?? "", redirect: p.redirect_uri!, sujet, clientId: p.client_id! });
        const retour = new URL(p.redirect_uri!);
        retour.searchParams.set("code", code);
        if (p.state) retour.searchParams.set("state", p.state);
        retour.searchParams.set("iss", etat.issuer);
        res.writeHead(302, { location: retour.href }).end();
        return;
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const p = new URLSearchParams(await corps(req));
        let [id, secret] = [p.get("client_id"), p.get("client_secret")];
        const basic = req.headers.authorization?.match(/^Basic (.+)$/)?.[1];
        if (basic) [id, secret] = Buffer.from(basic, "base64").toString().split(":").map(decodeURIComponent) as [string, string];
        if (id !== opts.clientId || (opts.clientSecret && secret !== opts.clientSecret)) return json(401, { error: "invalid_client" });
        const c = codes.get(p.get("code") ?? "");
        codes.delete(p.get("code") ?? "");
        if (!c || p.get("grant_type") !== "authorization_code" || p.get("redirect_uri") !== c.redirect) return json(400, { error: "invalid_grant" });
        const verifier = p.get("code_verifier") ?? "";
        if (b64(createHash("sha256").update(verifier).digest()) !== c.challenge) return json(400, { error: "invalid_grant", error_description: "PKCE" });
        return json(200, { access_token: b64(randomBytes(16)), token_type: "Bearer", expires_in: 300, id_token: idToken(c.sujet, c.nonce, c.clientId) });
      }
      res.writeHead(404).end();
    })().catch((err) => {
      res.writeHead(500).end(String(err));
    });
  });
  await new Promise<void>((r) => server.listen(opts.port ?? 0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  etat.issuer = `http://127.0.0.1:${port}`;
  etat.close = () => new Promise((r) => server.close(() => r()));
  return etat;
}
