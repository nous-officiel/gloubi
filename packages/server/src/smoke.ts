/**
 * Charge tous les plugins (sans démarrer le serveur) et échoue si au moins
 * un plugin est désactivé (sauf ceux éteints dans plugins.config.json). Utilisé par la CI : `pnpm smoke`.
 */
import { CONFIG_DISABLED_REASON } from "@gloubi/shared";
import { loadPlugins, printReport } from "./loader.js";

const { report } = await loadPlugins();
printReport(report);
// Les plugins éteints volontairement (et leurs dépendants) ne comptent pas.
const broken = report.disabled.filter((d) => !d.reason.includes(CONFIG_DISABLED_REASON));
if (broken.length > 0) {
  console.error(`[smoke] ÉCHEC : ${broken.length} plugin(s) désactivé(s) : ${broken.map((d) => d.name).join(", ")}`);
  process.exit(1);
}
console.log("[smoke] OK");
process.exit(0);
