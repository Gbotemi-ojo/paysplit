import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";
import { env } from "../config/env.js";

export type Database = NodePgDatabase<typeof schema>;

export interface DbConnection {
  pool: Pool;
  db: Database;
}

let defaultConnection: DbConnection | null = null;

export function createDbConnection(connectionUri?: string): DbConnection {
  const uri =
    connectionUri ?? (env.NODE_ENV === "test" ? env.TEST_DATABASE_URL : env.DATABASE_URL);
  const needsSsl =
    uri.includes("sslmode=require") ||
    uri.includes("ssl=true") ||
    uri.includes(".neon.tech") ||
    uri.includes(".supabase.co") ||
    uri.includes(".supabase.com");

  const pool = new Pool({
    connectionString: uri,
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 30_000,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}

export function getDb(): Database {
  if (!defaultConnection) {
    defaultConnection = createDbConnection();
  }
  return defaultConnection.db;
}

export function getPool(): Pool {
  if (!defaultConnection) {
    defaultConnection = createDbConnection();
  }
  return defaultConnection.pool;
}

export async function closeDb(): Promise<void> {
  if (defaultConnection) {
    await defaultConnection.pool.end();
    defaultConnection = null;
  }
}
