import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { GameRoom } from "./GameRoom.js";
import { loadPlugins, printReport } from "./loader.js";

// Un plugin peut lancer du code hors des hooks protégés (setTimeout...).
// On journalise au lieu de laisser le processus mourir : le jeu continue.
process.on("uncaughtException", (err) => console.error("[gloubi] exception non rattrapée :", err));
process.on("unhandledRejection", (err) => console.error("[gloubi] promesse rejetée non gérée :", err));

const port = Number(process.env.PORT ?? 2567);

const { report, rooms } = await loadPlugins();
printReport(report);

const server = new Server({ transport: new WebSocketTransport() });
server.define("game", GameRoom);
for (const { name, room, plugin } of rooms) {
  console.log(`[gloubi] room "${name}" définie par le plugin "${plugin}"`);
  server.define(name, room);
}

await server.listen(port);
console.log(`[gloubi] serveur prêt sur ws://localhost:${port}`);
