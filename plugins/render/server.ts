import type { ServerContext } from "@gloubi/server/context";
import "./types.js";

export default function setup(ctx: ServerContext) {
  ctx.defineComponent("shape", {
    kind: { type: "string", default: "box" },
    sx: { type: "float32", default: 1 },
    sy: { type: "float32", default: 1 },
    sz: { type: "float32", default: 1 },
    color: { type: "string", default: "#cccccc" },
    glow: { type: "float32", default: 0 },
  });
  ctx.defineComponent("modele", {
    nom: "string",
    echelle: { type: "float32", default: 1 },
    dy: "float32",
    tourne: "float32",
  });
  ctx.defineComponent("lumiere", {
    couleur: { type: "string", default: "#ffd59a" },
    portee: { type: "float32", default: 10 },
    intensite: { type: "float32", default: 1 },
    dy: "float32",
    nuit: { type: "boolean", default: true },
    vacille: "boolean",
  });
}
