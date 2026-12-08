/**
 * Décorateurs d'aide pour déclarer les champs de l'état partagé.
 *
 * - `durable(type)`   : ce qui a une conséquence durable (pv, score, mort, début de partie).
 *                       Doit arriver, toujours, dans l'ordre.
 * - `ephemeral(type)` : ce qui change à chaque tick (positions, rotations, vitesses).
 *                       Valeur complète à chaque fois, jamais un delta : on peut en perdre une.
 *
 * Aujourd'hui (transport WebSocket) les deux se comportent comme `@type` classique.
 * Le jour où l'on passe à WebTransport, une seule ligne change dans `ephemeral`
 * (voir le TODO). NE PAS utiliser `@unreliable` de Colyseus avant : sur WebSocket,
 * ces champs restent figés après la synchro initiale.
 */
import { type, type DefinitionType } from "@colyseus/schema";

export function durable(fieldType: DefinitionType): PropertyDecorator {
  return type(fieldType);
}

export function ephemeral(fieldType: DefinitionType): PropertyDecorator {
  // TODO(WebTransport): remplacer par
  //   return (target, key) => { type(fieldType)(target, key); unreliable(target, key as string); };
  return type(fieldType);
}
