/**
 * Un faux fournisseur OpenID Connect sur ce poste, pour essayer la connexion sans compte Google :
 *
 *   pnpm oidc:local          (dans un terminal)
 *   GLOUBI_OIDC=local GLOUBI_OIDC_LOCAL_ISSUER=http://127.0.0.1:9090 GLOUBI_OIDC_LOCAL_CLIENT_ID=gloubi-dev pnpm dev
 *
 * « se connecter avec Local » dans le HUD demande juste un identifiant (alice, bob…) : le même
 * identifiant depuis un autre navigateur retrouve le même compte. Aucune vraie authentification.
 */
import { demarrerFauxOidc } from "../packages/server/src/faux-oidc.js";

const port = Number(process.env.OIDC_PORT ?? 9090);
const f = await demarrerFauxOidc({ port, clientId: "gloubi-dev", auto: false });
console.log(`[oidc-local] faux fournisseur prêt : ${f.issuer}`);
console.log(`[oidc-local] lance le jeu avec :\n  GLOUBI_OIDC=local GLOUBI_OIDC_LOCAL_ISSUER=${f.issuer} GLOUBI_OIDC_LOCAL_CLIENT_ID=gloubi-dev pnpm dev`);
