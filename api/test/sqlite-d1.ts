/** A tiny D1 stand-in over Node's built-in SQLite, enough to run the real SQL in unit tests. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | null;

class Statement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly params: Value[] = [],
  ) {}
  bind(...params: Value[]) {
    return new Statement(this.db, this.sql, params);
  }
  async all<T>() {
    return this.allSync<T>();
  }
  allSync<T>() {
    const results = this.db.prepare(this.sql).all(...this.params) as T[];
    const changes = (this.db.prepare("SELECT changes() AS n").get() as { n: number }).n;
    return { results, success: true, meta: { changes } };
  }
  async first<T>() {
    return (this.allSync<T>().results[0] ?? null) as T | null;
  }
  async run() {
    return this.allSync();
  }
}

export function createTestD1() {
  const db = new DatabaseSync(":memory:");
  const dir = path.resolve(__dirname, "../migrations");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    db.exec(readFileSync(path.join(dir, file), "utf8"));
  }
  const d1 = {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec("BEGIN");
      try {
        const out = statements.map((statement) => statement.allSync());
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { d1: d1 as unknown as D1Database, raw: db };
}
