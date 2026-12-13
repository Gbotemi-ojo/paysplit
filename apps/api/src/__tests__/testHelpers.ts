import request from "supertest";
import type { Express } from "express";
import { createDbConnection, type DbConnection } from "../db/client.js";
import { ensureSchema, truncateAllTables } from "../db/migrate.js";
import { env } from "../config/env.js";

export async function initTestDb(): Promise<DbConnection> {
  const conn = createDbConnection(env.TEST_DATABASE_URL);
  await ensureSchema(conn.pool);
  return conn;
}

export async function resetTestDb(conn: DbConnection): Promise<void> {
  await truncateAllTables(conn.pool);
}

export async function createAuthenticatedAgent(
  app: Express,
  overrides: Partial<{
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone: string;
  }> = {},
) {
  const agent = request.agent(app);
  const payload = {
    email: overrides.email ?? `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@paysplit.ng`,
    password: overrides.password ?? "SecurePass123",
    firstName: overrides.firstName ?? "Chidi",
    lastName: overrides.lastName ?? "Okafor",
    phone: overrides.phone ?? "08012345678",
  };
  const res = await agent.post("/api/v1/auth/signup").send(payload);
  return { agent, res, payload };
}
