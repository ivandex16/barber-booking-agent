// Arranca el servidor MCP por stdio: el cliente (Claude Desktop, MCP Inspector...) lanza este
// proceso y le habla por stdin/stdout con mensajes JSON-RPC.
// OJO: nunca uses console.log aquí ni en lo que se llama desde aquí. stdout es el canal del
// protocolo y un print lo rompe. Para logs usa console.error (sale por stderr).

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeDb } from "../api/db";
import { createMcpServer } from "./server";

const server = createMcpServer();
await server.connect(new StdioServerTransport());
console.error("[mcp] barber-booking listo por stdio");

// Cuando el cliente cierra el proceso, cerramos Postgres.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().then(closeDb).then(() => process.exit(0));
  });
}
