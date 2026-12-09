import type { ClientContext } from "@gloubi/client/context";
import type {} from "../render/types.js";

// Les meubles du pack Cozy Interiors, chargés seulement quand une maison les montre.
const modeles = import.meta.glob("./assets/*.glb", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

export default function setup(ctx: ClientContext) {
  for (const [chemin, url] of Object.entries(modeles)) {
    ctx.emit("render:modele", { nom: `cozy/${chemin.slice("./assets/".length, -".glb".length)}`, url });
  }
}
