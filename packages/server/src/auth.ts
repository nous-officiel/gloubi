import { describeError } from "@gloubi/shared";
import express, { type Request, type Response, type Router } from "express";
import * as oidc from "openid-client";
import type { Comptes } from "./comptes.js";

/**
 * Connexion des joueurs par OpenID Connect, pour retrouver sa progression d'une machine à l'autre.
 *
 * Fournisseurs configurés par variables d'environnement (aucun = connexion masquée, tout le monde
 * joue en invité) :
 *
 *   GLOUBI_URL=https://gloubi.mon-domaine.fr        adresse publique (sert au redirect_uri)
 *   GLOUBI_OIDC=google,maison                        ids des fournisseurs, dans l'ordre d'affichage
 *   GLOUBI_OIDC_GOOGLE_ISSUER=https://accounts.google.com
 *   GLOUBI_OIDC_GOOGLE_CLIENT_ID=…
 *   GLOUBI_OIDC_GOOGLE_CLIENT_SECRET=…               facultatif (client public : PKCE seul)
 *   GLOUBI_OIDC_GOOGLE_NOM=Google                    facultatif (texte du bouton)
 *   GLOUBI_OIDC_GOOGLE_SCOPES=openid                 facultatif (on n'a besoin que de `sub`)
 *
 * Déroulé (code d'autorisation + PKCE S256 + state + nonce) :
 *   1. le client poste un formulaire (navigation, pas fetch) sur /auth/debut avec son jeton de
 *      session, le fournisseur et l'adresse où revenir. Le serveur retient la demande, pose un
 *      cookie HttpOnly lié au `state` (contre le login CSRF) et redirige chez le fournisseur ;
 *   2. le fournisseur renvoie sur /auth/retour : on vérifie cookie et state, on échange le code
 *      (avec le code_verifier et le secret, qui ne quittent jamais le serveur), on valide l'ID token
 *      (signature JWKS, issuer, audience, expiration, nonce) ;
 *   3. l'identité (issuer, sub) désigne un compte : le compte invité du navigateur s'il est neuf
 *      (on le lie), sinon le compte existant (la progression de l'invité y est fusionnée) ;
 *   4. retour au jeu avec un nouveau jeton de session dans le fragment (#gloubi-session=…),
 *      que le serveur ne voit jamais dans ses journaux et que le client efface aussitôt.
 */

export interface Fournisseur {
  id: string;
  nom: string;
  issuer: URL;
  clientId: string;
  clientSecret?: string;
  scopes: string;
}

/** Lit la configuration. Une erreur désactive le fournisseur concerné, pas les autres. */
export function lireFournisseurs(env: NodeJS.ProcessEnv = process.env): { fournisseurs: Fournisseur[]; erreurs: string[] } {
  const fournisseurs: Fournisseur[] = [];
  const erreurs: string[] = [];
  const ids = (env.GLOUBI_OIDC ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const id of new Set(ids)) {
    if (!/^[a-z0-9-]{1,32}$/.test(id)) {
      erreurs.push(`fournisseur "${id}" : id invalide (lettres, chiffres, -)`);
      continue;
    }
    const v = (k: string) => env[`GLOUBI_OIDC_${id.toUpperCase().replace(/-/g, "_")}_${k}`]?.trim() || undefined;
    const issuer = v("ISSUER");
    const clientId = v("CLIENT_ID");
    if (!issuer || !clientId) {
      erreurs.push(`fournisseur "${id}" : ISSUER et CLIENT_ID sont obligatoires`);
      continue;
    }
    let url: URL;
    try {
      url = new URL(issuer);
    } catch {
      erreurs.push(`fournisseur "${id}" : ISSUER n'est pas une URL`);
      continue;
    }
    if (url.protocol !== "https:" && !estLocal(url)) {
      erreurs.push(`fournisseur "${id}" : ISSUER doit être en https (http seulement pour localhost)`);
      continue;
    }
    fournisseurs.push({
      id,
      nom: v("NOM") ?? id.charAt(0).toUpperCase() + id.slice(1),
      issuer: url,
      clientId,
      clientSecret: v("CLIENT_SECRET"),
      scopes: v("SCOPES") ?? "openid",
    });
  }
  return { fournisseurs, erreurs };
}

const estLocal = (u: URL) => u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";

/** Une connexion en cours, entre /auth/debut et /auth/retour. */
interface Demande {
  fournisseur: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
  retour: string;
  /** Compte invité (ou déjà connecté) du navigateur qui a lancé la connexion. */
  compte?: string;
  expire: number;
}

export const COOKIE = "gloubi_oidc";
const DUREE_DEMANDE_MS = 10 * 60 * 1000;
const MAX_DEMANDES = 1000;

export interface AuthOptions {
  comptes: Comptes;
  fournisseurs: Fournisseur[];
  /** Adresse publique du jeu (GLOUBI_URL). Sans elle : celle de la requête, et seul cet hôte est accepté comme retour. */
  urlPublique?: string;
  /**
   * Un compte invité va être absorbé par `vers` (le joueur s'est connecté à un compte qui existait
   * déjà). Appelé avant la suppression de l'invité : c'est le moment de fusionner les progressions.
   */
  fusion(de: string, vers: string): void | Promise<void>;
  /** Pour les tests : remplace l'horloge. */
  maintenant?: () => number;
}

/** Ce que le client reçoit de /auth/session. */
export interface EtatSession {
  /** Jeton à garder (nouveau, ou celui envoyé s'il est toujours valable). */
  jeton: string;
  /** Pseudo retenu pour ce compte ("" : au client d'en proposer un). */
  nom: string;
  /** Ids des fournisseurs liés au compte ([] : invité). */
  connecte: string[];
  /** Fournisseurs proposés pour se connecter. */
  fournisseurs: Array<{ id: string; nom: string }>;
}

export class Authentification {
  private readonly demandes = new Map<string, Demande>();
  private readonly configs = new Map<string, Promise<oidc.Configuration>>();
  private readonly comptes: Comptes;
  private readonly maintenant: () => number;

  constructor(private readonly opts: AuthOptions) {
    this.comptes = opts.comptes;
    this.maintenant = opts.maintenant ?? Date.now;
  }

  get actif(): boolean {
    return this.opts.fournisseurs.length > 0;
  }

  /** État de la session d'un navigateur ; en crée une (invité) si le jeton est absent ou périmé. */
  session(jeton: unknown, nouveauNom = ""): EtatSession {
    let compte = this.comptes.session(jeton, this.maintenant());
    let vrai = typeof jeton === "string" ? jeton : "";
    if (!compte) ({ compte, jeton: vrai } = this.comptes.creerInvite(nouveauNom, this.maintenant()));
    const infos = this.comptes.infos(compte)!;
    return {
      jeton: vrai,
      nom: infos.nom,
      connecte: infos.fournisseurs,
      fournisseurs: this.opts.fournisseurs.map((f) => ({ id: f.id, nom: f.nom })),
    };
  }

  router(): Router {
    const r = express.Router();
    // Appelés en fetch par la page (en dev, depuis le port de Vite) : réponses lisibles d'ailleurs.
    // Aucun cookie n'y est lu : un autre site ne peut rien en tirer sans le jeton.
    const cors = (_req: Request, res: Response, next: () => void) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "content-type");
      res.setHeader("Cache-Control", "no-store");
      next();
    };
    r.options(["/auth/session", "/auth/fin"], cors, (_req, res) => void res.sendStatus(204));
    r.post("/auth/session", cors, express.json({ limit: "2kb" }), (req, res) => {
      const body = (req.body ?? {}) as { jeton?: unknown; nom?: unknown; neuf?: unknown };
      const nom = typeof body.nom === "string" ? body.nom.trim().slice(0, 24) : "";
      // `neuf` : un autre onglet joue déjà avec ce compte invité, celui-ci en veut un à lui.
      res.json(this.session(body.neuf === true ? undefined : body.jeton, nom));
    });
    r.post("/auth/fin", cors, express.json({ limit: "2kb" }), (req, res) => {
      this.comptes.fermerSession((req.body as { jeton?: unknown } | undefined)?.jeton);
      res.json({ ok: true });
    });
    r.post("/auth/debut", express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => {
      void this.debut(req, res).catch((err) => this.echec(res, this.retourValide(req, req.body?.retour), err));
    });
    r.get("/auth/retour", (req, res) => {
      void this.retour(req, res).catch((err) => this.echec(res, undefined, err));
    });
    return r;
  }

  // ---------- Déroulé ----------

  private async debut(req: Request, res: Response) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const retour = this.retourValide(req, body.retour);
    if (!retour) return void res.status(400).type("text").send("Adresse de retour refusée.");
    const f = this.opts.fournisseurs.find((x) => x.id === body.fournisseur);
    if (!f) return this.echec(res, retour, "fournisseur inconnu");
    const config = await this.config(f);
    this.purger();
    if (this.demandes.size >= MAX_DEMANDES) return this.echec(res, retour, "trop de connexions en cours, réessaie dans une minute");
    const state = oidc.randomState();
    const verifier = oidc.randomPKCECodeVerifier();
    const nonce = oidc.randomNonce();
    const redirectUri = `${this.base(req)}/auth/retour`;
    this.demandes.set(state, {
      fournisseur: f.id,
      verifier,
      nonce,
      redirectUri,
      retour,
      compte: this.comptes.session(body.jeton, this.maintenant()),
      expire: this.maintenant() + DUREE_DEMANDE_MS,
    });
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: f.scopes,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state,
      nonce,
    });
    res.setHeader("Set-Cookie", this.cookie(state, DUREE_DEMANDE_MS / 1000));
    res.setHeader("Cache-Control", "no-store");
    res.redirect(303, url.href);
  }

  private async retour(req: Request, res: Response) {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const d = this.demandes.get(state);
    this.demandes.delete(state); // à usage unique, réussite ou non
    res.setHeader("Set-Cookie", this.cookie("", 0));
    res.setHeader("Cache-Control", "no-store");
    if (!d || d.expire < this.maintenant()) return this.echec(res, d?.retour, "connexion expirée ou inconnue, recommence");
    // Le navigateur qui revient doit être celui qui est parti (cookie posé par /auth/debut).
    if (lireCookie(req.headers.cookie, COOKIE) !== state) return this.echec(res, d.retour, "connexion commencée dans un autre navigateur");
    if (typeof req.query.error === "string") {
      const refus = req.query.error === "access_denied" ? "connexion annulée" : `le fournisseur a refusé : ${req.query.error}`;
      return this.echec(res, d.retour, refus);
    }
    try {
      await this.terminer(req, res, state, d);
    } catch (err) {
      this.echec(res, d.retour, err);
    }
  }

  private async terminer(req: Request, res: Response, state: string, d: Demande) {
    const f = this.opts.fournisseurs.find((x) => x.id === d.fournisseur);
    if (!f) return this.echec(res, d.retour, "ce fournisseur n'est plus proposé");
    const config = await this.config(f);
    const ici = new URL(d.redirectUri);
    ici.search = new URL(req.originalUrl, "http://x").search;
    const tokens = await oidc.authorizationCodeGrant(config, ici, {
      pkceCodeVerifier: d.verifier,
      expectedState: state,
      expectedNonce: d.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub) return this.echec(res, d.retour, "le fournisseur n'a pas donné d'identité");
    const jeton = await this.lierIdentite(f, claims.iss, claims.sub, d.compte);
    res.redirect(303, `${d.retour.split("#")[0]}#gloubi-session=${encodeURIComponent(jeton)}`);
  }

  /** Relie l'identité à un compte et ouvre une nouvelle session dessus. Renvoie son jeton. */
  async lierIdentite(f: Pick<Fournisseur, "id">, issuer: string, sujet: string, compteNavigateur?: string): Promise<string> {
    const maintenant = this.maintenant();
    let compte = this.comptes.identite(issuer, sujet);
    if (!compte) {
      // Première connexion avec cette identité : elle reprend le compte du navigateur s'il est
      // invité (on garde sa progression), sinon un compte neuf (on n'ajoute pas une deuxième
      // identité à un compte déjà connecté par erreur de manipulation).
      compte = compteNavigateur && !this.comptes.estConnecte(compteNavigateur) ? compteNavigateur : this.comptes.creerInvite("", maintenant).compte;
      this.comptes.lier(issuer, sujet, f.id, compte, maintenant);
    } else if (compteNavigateur && compteNavigateur !== compte && !this.comptes.estConnecte(compteNavigateur)) {
      // Ce navigateur jouait en invité : sa progression rejoint le compte retrouvé.
      try {
        await this.opts.fusion(compteNavigateur, compte);
      } finally {
        this.comptes.supprimerInvite(compteNavigateur);
      }
    }
    return this.comptes.ouvrirSession(compte, maintenant);
  }

  // ---------- Outils ----------

  private config(f: Fournisseur): Promise<oidc.Configuration> {
    let p = this.configs.get(f.id);
    if (!p) {
      const options = f.issuer.protocol === "http:" ? { execute: [oidc.allowInsecureRequests] } : undefined;
      p = (
        f.clientSecret
          ? oidc.discovery(f.issuer, f.clientId, f.clientSecret, undefined, options)
          : oidc.discovery(f.issuer, f.clientId, undefined, oidc.None(), options)
      ).then((c) => {
        // Vérifie aussi la signature de l'ID token (clés JWKS du fournisseur), en plus de TLS.
        oidc.enableNonRepudiationChecks(c);
        return c;
      });
      // Fournisseur injoignable : on réessaiera à la prochaine connexion.
      p.catch(() => this.configs.delete(f.id));
      this.configs.set(f.id, p);
    }
    return p;
  }

  /** https://hôte public, ou en l'absence de GLOUBI_URL, l'adresse par laquelle on nous joint. */
  private base(req: Request): string {
    if (this.opts.urlPublique) return new URL(this.opts.urlPublique).origin;
    return `${req.protocol}://${req.get("host")}`;
  }

  /**
   * L'adresse de retour reçoit le jeton de session : n'accepter que le jeu lui-même
   * (sinon, n'importe quel site pourrait se faire envoyer la session d'un joueur).
   */
  private retourValide(req: Request, retour: unknown): string | undefined {
    if (typeof retour !== "string" || retour.length > 2000) return undefined;
    let url: URL;
    try {
      url = new URL(retour);
    } catch {
      return undefined;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (this.opts.urlPublique) return url.origin === new URL(this.opts.urlPublique).origin ? url.href : undefined;
    // Développement : même machine que le serveur, n'importe quel port (Vite sur 5173, serveur sur 2567).
    return url.hostname === req.hostname ? url.href : undefined;
  }

  private cookie(valeur: string, maxAge: number): string {
    const secure = this.opts.urlPublique?.startsWith("https:") ? "; Secure" : "";
    return `${COOKIE}=${valeur}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge)}${secure}`;
  }

  private purger() {
    const t = this.maintenant();
    for (const [k, d] of this.demandes) if (d.expire < t) this.demandes.delete(k);
  }

  private echec(res: Response, retour: string | undefined, err: unknown) {
    const message = typeof err === "string" ? err : "la connexion a échoué";
    if (typeof err !== "string") console.error("[gloubi] connexion OIDC :", detailler(err));
    if (res.headersSent) return;
    if (!retour) return void res.status(400).type("text").send(`Connexion impossible : ${message}.`);
    res.redirect(303, `${retour.split("#")[0]}#gloubi-erreur=${encodeURIComponent(message)}`);
  }
}

/** L'erreur et sa cause (openid-client y met le détail : claim fautive, code…), pour le journal. */
function detailler(err: unknown): string {
  const e = err as { code?: unknown; cause?: unknown; error?: unknown; error_description?: unknown };
  const extra: string[] = [];
  if (typeof e?.code === "string") extra.push(e.code);
  if (typeof e?.error === "string") extra.push(`${e.error}${typeof e.error_description === "string" ? ` (${e.error_description})` : ""}`);
  if (e?.cause instanceof Error) extra.push(describeError(e.cause));
  else if (e?.cause && typeof e.cause === "object") {
    const c = e.cause as Record<string, unknown>;
    extra.push(JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k]) => ["claim", "expected", "code", "reason"].includes(k)))));
  }
  return [describeError(err), ...extra].join(" | ");
}

export function lireCookie(entete: string | undefined, nom: string): string | undefined {
  for (const morceau of (entete ?? "").split(";")) {
    const i = morceau.indexOf("=");
    if (i > 0 && morceau.slice(0, i).trim() === nom) return morceau.slice(i + 1).trim();
  }
  return undefined;
}
