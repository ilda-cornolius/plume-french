import { mkdir, readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

let pool: pg.Pool | undefined;
let local: Promise<PGlite> | undefined;

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

/** Vercel functions do not keep in-memory PGlite across invocations. */
function requiresHostedPostgres(): boolean {
  return Boolean(process.env.VERCEL?.trim());
}

export function databaseUnavailableMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Conversation database is unavailable.";
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const url = databaseUrl();
  if (url !== "") {
    pool ??= new pg.Pool({ connectionString: url, max: 5 });
    return (await pool.query(text, params)).rows as T[];
  }
  if (requiresHostedPostgres()) {
    throw new Error(
      "DATABASE_URL is required on Vercel so conversations persist."
    );
  }
  local ??= startLocal().catch((error: unknown) => {
    local = undefined;
    throw error;
  });
  return (await (await local).query<T>(text, params)).rows;
}

async function startLocal(): Promise<PGlite> {
  // File-backed so a later visit on this machine still sees saved history.
  // Hosted Vercel still requires DATABASE_URL; this path is local/dev only.
  const dir = ".data/lune-pglite";
  await mkdir(dir, { recursive: true });
  const db = new PGlite(dir);
  const files = (await readdir("migrations").catch(() => []))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}

export type Query = <T>(text: string, params?: unknown[]) => Promise<T[]>;

/** Keep the snapshot, import and read-back on one PostgreSQL connection. */
export async function transaction<T>(run: (query: Query) => Promise<T>): Promise<T> {
  const url = databaseUrl();
  if (!url) {
    if (requiresHostedPostgres()) throw new Error("Database unavailable");
    local ??= startLocal();
    return (await local).transaction(tx =>
      run(async <R>(text: string, params?: unknown[]) => (await tx.query<R>(text, params)).rows)
    );
  }
  pool ??= new pg.Pool({ connectionString: url, max: 5 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    const value = await run(async (text, params) => (await client.query(text, params)).rows);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
