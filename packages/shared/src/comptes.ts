/**
 * Comptes des joueurs (voir packages/server/src/comptes.ts et auth.ts) : chaque joueur a un
 * identifiant de compte stable, distinct de son pseudo et de son id de session, qui porte sa
 * progression. Invité tant qu'il ne s'est pas connecté (le compte vit alors dans son navigateur),
 * il le retrouve sur n'importe quelle machine une fois connecté via un fournisseur OIDC.
 */

/** Refus d'entrer : un autre onglet joue déjà avec ce compte invité (le client en demande un autre). */
export const CODE_COMPTE_DOUBLON = 4409;
/** Déconnexion : le même compte (connecté) vient d'entrer ailleurs, il ne joue qu'à un endroit à la fois. */
export const CODE_COMPTE_AILLEURS = 4410;
/** Déconnexion : le compte a été fusionné dans un autre (connexion depuis un autre onglet). */
export const CODE_COMPTE_FUSIONNE = 4411;
