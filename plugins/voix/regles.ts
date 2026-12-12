/**
 * Les règles du chat vocal, sans navigateur ni serveur : distances, volume, qui est relié à qui,
 * découpage des messages. Partagées par server.ts et client.ts, et testées dans voix.test.ts.
 */

/** En deçà (m), on entend à plein volume. */
export const PRES = 4;
/** Au-delà (m), on n'entend plus rien. */
export const PORTEE = 40;
/** Deux joueurs sont reliés quand ils passent sous cette distance (m)… */
export const LIEN_ENTRE = 48;
/** …et le restent jusqu'à celle-ci : la liaison est prête avant qu'on s'entende, et ne clignote pas au bord. */
export const LIEN_SORT = 58;
/** Liaisons par joueur, au plus (les plus proches d'abord) : chaque liaison est un flux audio de plus à envoyer. */
export const LIENS_MAX = 10;
/** Portée d'envoi du composant `voix` (qui parle, qui a coupé son micro). */
export const PORTEE_ETAT = 60;

/**
 * Volume d'une voix à `d` mètres : 1 de près, puis une pente douce qui arrive à 0 à PORTEE.
 * (Une pente en 1/d, « physique », coupe net au bord ; celle-ci s'éteint sans à-coup.)
 */
export function volume(d: number): number {
  if (!(d > PRES)) return 1;
  if (d >= PORTEE) return 0;
  const t = (d - PRES) / (PORTEE - PRES);
  return (1 - t) ** 1.8;
}

/** Coupure des aigus (Hz) à `d` mètres : une voix lointaine est plus sourde, comme en vrai. */
export function aigus(d: number): number {
  const t = d > PRES ? Math.min(1, (d - PRES) / (PORTEE - PRES)) : 0;
  return 16000 * (1 - t) ** 2 + 1800;
}

export interface Voisin {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Il a un micro (ouvert ou coupé) : sans micro des deux côtés, pas besoin de liaison. */
  micro: boolean;
}

export const clePaire = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Les paires à relier maintenant. `actuelles` (clés `a|b`) : celles déjà reliées, qui tiennent
 * jusqu'à LIEN_SORT. Les plus proches passent d'abord quand un joueur atteint LIENS_MAX.
 */
export function calculerLiens(joueurs: readonly Voisin[], actuelles: ReadonlySet<string>, max = LIENS_MAX): Set<string> {
  const candidates: Array<{ cle: string; a: string; b: string; d: number }> = [];
  for (let i = 0; i < joueurs.length; i++) {
    const a = joueurs[i]!;
    for (let j = i + 1; j < joueurs.length; j++) {
      const b = joueurs[j]!;
      if (!a.micro && !b.micro) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const cle = clePaire(a.id, b.id);
      if (d < (actuelles.has(cle) ? LIEN_SORT : LIEN_ENTRE)) candidates.push({ cle, a: a.id, b: b.id, d });
    }
  }
  candidates.sort((p, q) => p.d - q.d);
  const compte = new Map<string, number>();
  const liens = new Set<string>();
  for (const c of candidates) {
    const na = compte.get(c.a) ?? 0;
    const nb = compte.get(c.b) ?? 0;
    if (na >= max || nb >= max) continue;
    compte.set(c.a, na + 1);
    compte.set(c.b, nb + 1);
    liens.add(c.cle);
  }
  return liens;
}

/** Taille d'un morceau de signal : Colyseus coupe la connexion d'un client qui envoie plus de ~4 Ko. */
export const MORCEAU = 2400;
/** Morceaux par message, au plus (une offre audio fait 1 à 3 Ko). */
export const MORCEAUX_MAX = 8;

export function decouper(texte: string, taille = MORCEAU): string[] {
  const morceaux: string[] = [];
  for (let i = 0; i < texte.length; i += taille) morceaux.push(texte.slice(i, i + taille));
  return morceaux.length ? morceaux : [""];
}

/** Recolle les morceaux reçus d'un expéditeur ; rend le texte entier au dernier morceau. */
export function recolleur() {
  const enCours = new Map<number, { n: number; recus: number; parts: string[] }>();
  return (m: number, i: number, n: number, d: string): string | undefined => {
    if (!(n >= 1 && n <= MORCEAUX_MAX && i >= 0 && i < n)) return undefined;
    if (n === 1) return d;
    let e = enCours.get(m);
    if (!e || e.n !== n) {
      e = { n, recus: 0, parts: [] };
      enCours.set(m, e);
      // Un message jamais terminé ne reste pas pour toujours.
      if (enCours.size > 16) enCours.delete(enCours.keys().next().value!);
    }
    if (e.parts[i] === undefined) e.recus++;
    e.parts[i] = d;
    if (e.recus < n) return undefined;
    enCours.delete(m);
    return e.parts.join("");
  };
}

/**
 * À appliquer à la description REÇUE de l'autre joueur : c'est elle qui règle notre encodeur.
 * Presque rien n'est envoyé pendant les silences (DTX), les pertes sont corrigées (FEC), 32 kbit/s au plus.
 */
export function reglerOpus(sdp: string): string {
  const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1];
  if (!pt) return sdp;
  const options = "usedtx=1;useinbandfec=1;stereo=0;maxaveragebitrate=32000";
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  if (fmtp.test(sdp)) {
    return sdp.replace(fmtp, (_l, params: string) => {
      const gardes = params.split(";").filter((p) => p && !/^(usedtx|useinbandfec|stereo|maxaveragebitrate)=/.test(p.trim()));
      return `a=fmtp:${pt} ${[...gardes, options].join(";")}`;
    });
  }
  return sdp.replace(new RegExp(`(a=rtpmap:${pt} opus\\/48000[^\\r\\n]*)`, "i"), `$1\r\na=fmtp:${pt} ${options}`);
}

/** Par où passe une voix : en direct entre les deux navigateurs, ou par le relais TURN. `""` : pas encore su. */
export type Chemin = "" | "direct" | "relais";

/**
 * Lit, dans les statistiques d'une connexion WebRTC (`pc.getStats()`), la paire d'adresses retenue :
 * « relais » si l'un des deux bouts passe par un relais TURN, « direct » sinon. `""` tant qu'aucune
 * paire n'est retenue. Les navigateurs ne la désignent pas tous pareil : d'abord celle que nomme le
 * transport (Chrome, Safari), sinon celle marquée `selected` (Firefox), sinon une paire nominée qui a réussi.
 */
export function cheminRetenu(rapports: Iterable<Record<string, unknown>>): Chemin {
  const types = new Map<unknown, unknown>();
  const paires: Array<Record<string, unknown>> = [];
  let designee: unknown;
  for (const r of rapports) {
    if (r.type === "local-candidate" || r.type === "remote-candidate") types.set(r.id, r.candidateType);
    else if (r.type === "candidate-pair") paires.push(r);
    else if (r.type === "transport" && r.selectedCandidatePairId) designee = r.selectedCandidatePairId;
  }
  const paire =
    paires.find((x) => designee !== undefined && x.id === designee) ??
    paires.find((x) => x.selected === true) ??
    paires.find((x) => x.nominated === true && x.state === "succeeded");
  if (!paire) return "";
  const ici = types.get(paire.localCandidateId);
  const labas = types.get(paire.remoteCandidateId);
  if (ici === undefined && labas === undefined) return "";
  return ici === "relay" || labas === "relay" ? "relais" : "direct";
}
