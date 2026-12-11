import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Une session sans activité pendant ce temps est oubliée (il faudra se reconnecter). */
export const SESSION_MAX_INACTIVITE_MS = 365 * 24 * 3600 * 1000;

/** Ce que le cœur sait d'un compte. */
export interface InfosCompte {
  id: string;
  /** Dernier pseudo porté avec ce compte ("" si jamais joué). */
  nom: string;
  /** Fournisseurs OIDC liés (ids de la configuration, ex. "google"). Vide = compte invité. */
  fournisseurs: string[];
}

const hacher = (jeton: string) => createHash("sha256").update(jeton).digest("base64url");
const aleatoire = (octets: number) => randomBytes(octets).toString("base64url");

/**
 * Comptes des joueurs : un identifiant stable (« c_… »), distinct du pseudo, qui porte la
 * progression des plugins. Chaque navigateur a un jeton de session (secret, gardé en
 * localStorage) qui désigne un compte. Sans connexion, c'est un compte invité, propre à ce
 * navigateur ; se connecter via un fournisseur OIDC lie ce compte à une identité (issuer, sub),
 * et un autre navigateur qui se connecte avec la même identité retrouve le même compte.
 *
 * Écrit tout de suite en base (c'est rare : arrivée, connexion, départ). On ne garde des
 * jetons que leur empreinte SHA-256 : une fuite de la base ne donne accès à aucune session.
 * Du fournisseur, on ne garde que l'issuer et le `sub` (pas d'email, pas de nom réel).
 */
export class Comptes {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS comptes (id TEXT PRIMARY KEY, nom TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL, vu INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS identites (
        issuer TEXT NOT NULL, sujet TEXT NOT NULL, fournisseur TEXT NOT NULL, compte TEXT NOT NULL, cree INTEGER NOT NULL,
        PRIMARY KEY (issuer, sujet)
      );
      CREATE INDEX IF NOT EXISTS identites_compte ON identites (compte);
      CREATE TABLE IF NOT EXISTS sessions (empreinte TEXT PRIMARY KEY, compte TEXT NOT NULL, cree INTEGER NOT NULL, vu INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_compte ON sessions (compte);
    `);
  }

  /** Nouveau compte invité, avec sa première session. */
  creerInvite(nom = "", maintenant = Date.now()): { compte: string; jeton: string } {
    const compte = `c_${aleatoire(12)}`;
    this.db.prepare("INSERT INTO comptes (id, nom, cree, vu) VALUES (?, ?, ?, ?)").run(compte, nom.slice(0, 24), maintenant, maintenant);
    return { compte, jeton: this.ouvrirSession(compte, maintenant) };
  }

  /** Nouvelle session (jeton secret, 256 bits) pour un compte existant. */
  ouvrirSession(compte: string, maintenant = Date.now()): string {
    const jeton = aleatoire(32);
    this.db.prepare("INSERT INTO sessions (empreinte, compte, cree, vu) VALUES (?, ?, ?, ?)").run(hacher(jeton), compte, maintenant, maintenant);
    return jeton;
  }

  /** Compte désigné par un jeton, ou undefined (inconnu, fermé, expiré). Note l'activité. */
  session(jeton: unknown, maintenant = Date.now()): string | undefined {
    if (typeof jeton !== "string" || jeton.length < 20 || jeton.length > 100) return undefined;
    const empreinte = hacher(jeton);
    const row = this.db.prepare("SELECT compte, vu FROM sessions WHERE empreinte = ?").get(empreinte) as { compte: string; vu: number } | undefined;
    if (!row) return undefined;
    if (maintenant - row.vu > SESSION_MAX_INACTIVITE_MS) {
      this.db.prepare("DELETE FROM sessions WHERE empreinte = ?").run(empreinte);
      return undefined;
    }
    this.db.prepare("UPDATE sessions SET vu = ? WHERE empreinte = ?").run(maintenant, empreinte);
    this.db.prepare("UPDATE comptes SET vu = ? WHERE id = ?").run(maintenant, row.compte);
    return row.compte;
  }

  fermerSession(jeton: unknown): void {
    if (typeof jeton === "string") this.db.prepare("DELETE FROM sessions WHERE empreinte = ?").run(hacher(jeton));
  }

  infos(compte: string): InfosCompte | undefined {
    const row = this.db.prepare("SELECT id, nom FROM comptes WHERE id = ?").get(compte) as { id: string; nom: string } | undefined;
    if (!row) return undefined;
    const f = this.db.prepare("SELECT DISTINCT fournisseur FROM identites WHERE compte = ? ORDER BY fournisseur").all(compte) as Array<{ fournisseur: string }>;
    return { id: row.id, nom: row.nom, fournisseurs: f.map((r) => r.fournisseur) };
  }

  /** Vrai si le compte est lié à au moins une identité (il n'est plus invité). */
  estConnecte(compte: string): boolean {
    return this.db.prepare("SELECT 1 FROM identites WHERE compte = ? LIMIT 1").get(compte) !== undefined;
  }

  renommer(compte: string, nom: string): void {
    this.db.prepare("UPDATE comptes SET nom = ? WHERE id = ?").run(nom.slice(0, 24), compte);
  }

  /** Compte lié à une identité OIDC. */
  identite(issuer: string, sujet: string): string | undefined {
    const row = this.db.prepare("SELECT compte FROM identites WHERE issuer = ? AND sujet = ?").get(issuer, sujet) as { compte: string } | undefined;
    return row?.compte;
  }

  lier(issuer: string, sujet: string, fournisseur: string, compte: string, maintenant = Date.now()): void {
    this.db.prepare("INSERT INTO identites (issuer, sujet, fournisseur, compte, cree) VALUES (?, ?, ?, ?, ?)").run(issuer, sujet, fournisseur, compte, maintenant);
  }

  /** Un compte invité absorbé par un autre : on ferme ses sessions et on le retire. */
  supprimerInvite(compte: string): void {
    if (this.estConnecte(compte)) throw new Error("supprimerInvite : ce compte est lié à une identité");
    this.db.prepare("DELETE FROM sessions WHERE compte = ?").run(compte);
    this.db.prepare("DELETE FROM comptes WHERE id = ?").run(compte);
  }
}
