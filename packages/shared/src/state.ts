import { MapSchema, Schema, type } from "@colyseus/schema";
import { durable, ephemeral } from "./fields.js";

/** Un joueur connecté. Créé par le cœur à l'arrivée, supprimé au départ. */
export class Player extends Schema {
  @durable("string") name = "";
  @durable("number") hp = 100;
  @ephemeral("number") x = 0;
  @ephemeral("number") y = 0;
  @ephemeral("number") z = 0;
}

/** État racine de la room "game". Les plugins ne peuvent pas (encore) y ajouter de champs. */
export class GameState extends Schema {
  @type({ map: Player }) players = new MapSchema<Player>();
}
