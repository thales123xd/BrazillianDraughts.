// Entrada do Netlify Server: o mesmo server.js de "npm start", com as contas no
// Netlify Database. A página em si é servida como arquivo estático pela CDN.
import { onShutdown } from "@netlify/server";
import game from "../../server.js";
import { dbStore } from "../../lib/db-store.mjs";

game.useStore(dbStore);

onShutdown(() => game.suspend());

export default game.server;

/** @type {import("@netlify/server").Config} */
export const config = {
  path: ["/ws", "/api/*", "/health"],
  // As salas ficam na memória da instância, então os dois jogadores precisam cair na mesma.
  scale: { max: 1 },
};
