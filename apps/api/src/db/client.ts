import mysql from "mysql2/promise";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "./schema.js";
import { env } from "../config/env.js";

export type Database = MySql2Database<typeof schema>;

export interface DbConnection {
  pool: mysql.Pool;
  db: Database;
}

let defaultConnection: DbConnection | null = null;

export function createDbConnection(connectionUri?: string): DbConnection {
  const uri =
    connectionUri ?? (env.NODE_ENV === "test" ? env.TEST_DATABASE_URL : env.DATABASE_URL);
  const parsed = new URL(uri);
  const pool = mysql.createPool({
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ""),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: true,
    // Required for MySQL 8.4 caching_sha2_password over local non-TLS connections
    allowPublicKeyRetrieval: true,
    ...(parsed.searchParams.get("ssl") === "true" ? { ssl: {} } : {}),
  } as mysql.PoolOptions & { allowPublicKeyRetrieval?: boolean });
  const db = drizzle(pool, { schema, mode: "default" });
  return { pool, db };
}

export function getDb(): Database {
  if (!defaultConnection) {
    defaultConnection = createDbConnection();
  }
  return defaultConnection.db;
}

export function getPool(): mysql.Pool {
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
