import handler from "../apps/api/dist/vercel.js";

export default async function apiHandler(req, res) {
  return handler(req, res);
}
