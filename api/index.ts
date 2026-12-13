import type { IncomingMessage, ServerResponse } from "node:http";
import handler from "../apps/api/dist/vercel.js";

export default async function apiHandler(req: IncomingMessage, res: ServerResponse) {
  return handler(req, res);
}
