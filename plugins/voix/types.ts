declare module "@gloubi/shared" {
  interface Components {
    /**
     * L'état vocal d'un joueur (plugin `voix`), envoyé à ceux qui sont à portée de vue.
     * `micro` : 0 = pas de micro, 1 = micro ouvert, 2 = micro coupé. `sourd` : il a coupé les voix
     * des autres. `parle` : il est en train de parler.
     */
    voix: { micro: number; sourd: boolean; parle: boolean };
  }
  interface GameEvents {
    /** Un joueur commence ou cesse de parler au micro (serveur). */
    "voix:parle": { id: string; oui: boolean };
  }
}

/** Ce que le client annonce au serveur (message `etat`). */
export interface Etat {
  /** Il veut entendre les autres (faux : aucune liaison vocale avec lui). */
  ecoute: boolean;
  /** 0 = pas de micro, 1 = ouvert, 2 = coupé. */
  micro: number;
}

/** Serveurs de mise en relation donnés à chaque joueur (message `config`), au format de RTCPeerConnection. */
export interface ServeurIce {
  urls: string | string[];
  username?: string;
  credential?: string;
}
export interface Config {
  iceServers: ServeurIce[];
  /** Vrai : tout passe par le relais TURN (les joueurs ne voient pas l'adresse IP des autres). */
  relaisSeul: boolean;
}

/** « Relie-toi à ce joueur » (message `lien`). `appelle` : c'est à toi de faire l'offre. */
export interface Lien {
  avec: string;
  appelle: boolean;
}

/** Un morceau de négociation WebRTC relayé par le serveur (message `signal`). */
export interface Signal {
  /** Pour qui (client → serveur) ou de qui (serveur → client). */
  a: string;
  /** Numéro du message chez l'expéditeur, puis morceau `i` sur `n`. */
  m: number;
  i: number;
  n: number;
  d: string;
}
