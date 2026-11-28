// One tiny query function: query(sql, params) -> rows.
// Production (Vercel): Neon Postgres over HTTP, via DATABASE_URL.
// Local dev/tests: PGlite (real Postgres in-process), no setup needed.
let queryFn;

export async function getQuery() {
  if (queryFn) return queryFn;
  const url = process.env.DATABASE_URL;
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    queryFn = (text, params = []) => sql.query(text, params);
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    // LOCAL_DB_DIR=memory:// for throwaway in-memory DB (tests).
    const db = new PGlite(process.env.LOCAL_DB_DIR || './.local-db');
    queryFn = async (text, params = []) => (await db.query(text, params)).rows;
  }
  return queryFn;
}

// For tests: use a fresh in-memory database.
export async function useMemoryDb() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  queryFn = async (text, params = []) => (await db.query(text, params)).rows;
}
