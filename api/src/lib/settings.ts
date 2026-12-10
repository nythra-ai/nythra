export async function isPaused(db: D1Database): Promise<{ paused: boolean; since: number | null }> {
  const row = await db
    .prepare("SELECT value, updated_at FROM settings WHERE key = 'paused'")
    .first<{ value: string; updated_at: number }>();
  return row?.value === "1" ? { paused: true, since: row.updated_at } : { paused: false, since: null };
}

export function setPausedStatement(db: D1Database, paused: boolean) {
  return db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('paused', ?1, ?2)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(paused ? "1" : "0", Date.now());
}
