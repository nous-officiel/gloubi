/**
 * Compte du joueur, côté navigateur : le jeton de session (secret) qui désigne son compte sur le
 * serveur, et la connexion OIDC (voir packages/server/src/auth.ts).
 *
 * Le jeton vit en localStorage : c'est le compte de ce navigateur. Un deuxième onglet ne peut pas
 * jouer avec le même compte invité ; il en reçoit un à lui, gardé en sessionStorage (propre à
 * l'onglet, conservé quand on recharge).
 */

const CLE = "gloubi:session";

export interface EtatSession {
  jeton: string;
  nom: string;
  /** Fournisseurs liés au compte ([] : invité). */
  connecte: string[];
  fournisseurs: Array<{ id: string; nom: string }>;
}

function lire(store: Storage): string | undefined {
  try {
    return store.getItem(CLE) ?? undefined;
  } catch {
    return undefined;
  }
}
function ecrire(store: Storage, jeton: string | undefined) {
  try {
    if (jeton) store.setItem(CLE, jeton);
    else store.removeItem(CLE);
  } catch {
    // stockage refusé (navigation privée stricte) : on jouera en invité jetable
  }
}

/**
 * Au retour d'une connexion, le serveur met le nouveau jeton (ou l'erreur) dans le fragment de
 * l'adresse. On le range et on l'efface de la barre d'adresse (historique, partage d'écran…).
 */
export function lireRetourConnexion(): { erreur?: string; connecte: boolean } {
  const hash = new URLSearchParams(location.hash.slice(1));
  const jeton = hash.get("gloubi-session");
  const erreur = hash.get("gloubi-erreur") ?? undefined;
  if (!jeton && !erreur) return { connecte: false };
  history.replaceState(null, "", location.pathname + location.search);
  if (jeton) {
    // Le compte connecté devient celui du navigateur, et de cet onglet.
    ecrire(localStorage, jeton);
    ecrire(sessionStorage, undefined);
  }
  return { erreur, connecte: !!jeton };
}

export class Compte {
  etat: EtatSession | undefined;
  /** Vrai si cet onglet a son propre compte invité (un autre onglet joue avec celui du navigateur). */
  private onglet = lire(sessionStorage) !== undefined;

  constructor(private readonly serveur: string) {}

  get jeton(): string | undefined {
    return this.etat?.jeton ?? lire(sessionStorage) ?? lire(localStorage);
  }

  /** Valide le jeton auprès du serveur (ou obtient un compte invité). `neuf` : un compte pour cet onglet seul. */
  async ouvrir(nom: string, neuf = false): Promise<EtatSession> {
    const r = await fetch(`${this.serveur}/auth/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jeton: neuf ? undefined : this.jeton, nom, neuf }),
      cache: "no-store",
    });
    if (!r.ok) throw new Error(`session refusée (${r.status})`);
    const etat = (await r.json()) as EtatSession;
    if (neuf) this.onglet = true;
    ecrire(this.onglet ? sessionStorage : localStorage, etat.jeton);
    this.etat = etat;
    return etat;
  }

  /** Part chez le fournisseur (navigation de toute la page : le serveur pose un cookie et redirige). */
  connecter(fournisseur: string): void {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = `${this.serveur}/auth/debut`;
    const champs = { jeton: this.jeton ?? "", fournisseur, retour: location.origin + location.pathname + location.search };
    for (const [name, value] of Object.entries(champs)) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.append(input);
    }
    document.body.append(form);
    form.submit();
  }

  /** Ferme la session sur le serveur et oublie le jeton : on repart en invité. */
  async deconnecter(): Promise<void> {
    const jeton = this.jeton;
    ecrire(localStorage, undefined);
    ecrire(sessionStorage, undefined);
    await fetch(`${this.serveur}/auth/fin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jeton }),
    }).catch(() => {});
  }
}
