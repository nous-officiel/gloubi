/**
 * Crée le squelette d'un plugin : pnpm new-plugin <nom> ["description"]
 * Le nom est en kebab-case (ex. "pluie-de-grenouilles").
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [name, description = "TODO : une phrase qui dit ce que fait ce plugin."] = process.argv.slice(2);
if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) {
  console.error('Usage : pnpm new-plugin <nom-en-kebab-case> ["description"]');
  process.exit(1);
}
const dir = join(import.meta.dirname, "..", "plugins", name);
if (existsSync(dir)) {
  console.error(`plugins/${name} existe déjà.`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name, description, dependsOn: [], priority: 0 }, null, 2) + "\n");

writeFileSync(
  join(dir, "server.ts"),
  `import type { ServerContext } from "@gloubi/server/context";
import { z } from "zod";

// Recettes : docs/recettes.md. API : docs/plugins.md. Exemple commenté : plugins/example-hello/.
export default function setup(ctx: ServerContext) {
  ctx.on("player:join", ({ id, name }) => {
    ctx.log(\`\${name} est arrivé·e\`);
    ctx.sendTo(id, "hello", { text: "salut depuis ${name}" });
  });

  ctx.onMessage("ping", z.object({}), (from) => {
    ctx.log("ping reçu de", from);
  });
}
`,
);

writeFileSync(
  join(dir, "client.ts"),
  `import type { ClientContext } from "@gloubi/client/context";

// Tout se passe dans setup() : pas de code au niveau du module.
export default function setup(ctx: ClientContext) {
  ctx.onMessage<{ text: string }>("hello", ({ text }) => ctx.log(text));
  ctx.send("ping", {});
}
`,
);

console.log(`Créé : plugins/${name}/ (plugin.json, server.ts, client.ts).
Ensuite : pnpm dev, explique ton idée aux joueurs dans plugins/guide/sujets.ts (les guides de
Gloubinette : pnpm check échoue tant qu'elle ne connaît pas ton plugin), puis pnpm check avant de proposer.`);
