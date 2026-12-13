import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "./app.js";
import { getPool } from "./db/client.js";
import { ensureSchemaOnce } from "./db/migrate.js";

const app = createApp();

export default async function vercelHandler(req: IncomingMessage, res: ServerResponse) {
  await ensureSchemaOnce(getPool());
  return app(req as never, res as never);
}
